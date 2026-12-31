// The scripts of the open project as the window has them (S5-05): what their files say, what is
// typed and not written yet, and which is on screen. Outside React: closing the tab loses nothing.
import type { ScriptAnswer, ScriptRefusal, ScriptStamp, ScriptState } from '@shared/scripts';

export interface ScriptsApi {
  list(session: number): Promise<readonly ScriptState[] | null>;
  add(session: number, file: string, text: string): Promise<ScriptAnswer | null>;
  write(
    session: number,
    id: string,
    text: string,
    stamp: ScriptStamp | null,
  ): Promise<ScriptAnswer | null>;
  rename(session: number, id: string, file: string): Promise<ScriptAnswer | null>;
  enable(session: number, id: string, enabled: boolean): Promise<ScriptAnswer | null>;
  approve(session: number, id: string, text: string): Promise<ScriptAnswer | null>;
  remove(session: number, id: string): Promise<ScriptAnswer | null>;
  restore(session: number, id: string): Promise<ScriptAnswer | null>;
  show(session: number, id: string): Promise<void>;
  onChanged(listener: () => void): () => void;
}

/** Why something was not done. */
export interface Refused {
  readonly refused: ScriptRefusal;
  readonly detail?: string;
}

export interface ScriptItem {
  /** What its file says. */
  readonly state: ScriptState;
  /** What is typed over it and is not in the file; null if nothing is. */
  readonly draft: string | null;
  /** Another program changed the file, or took it away, under that draft: the user says which stays. */
  readonly conflict: boolean;
  /** The last write did not go. */
  readonly failed: Refused | null;
}

export interface ScriptsSnapshot {
  /** The list has been read once. */
  readonly loaded: boolean;
  readonly items: readonly ScriptItem[];
  /** The script on screen; null: the device. */
  readonly chosen: string | null;
  /** The last one deleted, to put back. */
  readonly deleted: { readonly id: string; readonly file: string } | null;
  /** Something that was asked for and was not done. */
  readonly refusal: (Refused & { readonly file: string }) | null;
  /** Where the caret is to go in the script on screen: another object each time. */
  readonly reveal: { readonly id: string; readonly at: number } | null;
}

/** After the last key. */
export const WRITE_DELAY_MS = 1000;

const FAILED: Refused = { refused: 'failed' };

/** What the editor shows of it: what is typed, or its file; null if that cannot be read. */
export const textOf = ({ draft, state }: ScriptItem): string | null =>
  draft ?? ('text' in state ? state.text : null);

/** A text with the line breaks of the editor, which has one kind. */
export const plain = (text: string): string => text.replace(/\r\n?/g, '\n');

/** What the editor says, `doc`, with the line breaks of its file: one of Windows stays so. */
const asIn = (file: string, doc: string): string => {
  if (plain(file) === doc) return file;
  return /^[^\n]*\r\n/.test(file) ? doc.replace(/\n/g, '\r\n') : doc;
};

export class ScriptsStore {
  readonly #api: ScriptsApi;
  readonly #session: number;
  readonly #listeners = new Set<() => void>();
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #writing = new Map<string, Promise<void>>();
  /** Those whose draft began over a text that was approved: "Keep mine" does not ask to read it. */
  readonly #own = new Set<string>();
  /** What was typed in the session before, until the list is read. */
  #inherited: ReadonlyMap<string, ScriptItem>;
  #stopListening: (() => void) | null = null;
  #state: ScriptsSnapshot = {
    loaded: false,
    items: [],
    chosen: null,
    deleted: null,
    refusal: null,
    reveal: null,
  };
  /** The editor of each, with its undo, for when it is on screen again. */
  readonly editors = new Map<string, unknown>();
  /** What a script said before a hook that its editor, not made yet, is to add as one more step. */
  readonly #starts = new Map<string, string>();

  /** `before`: that of the session before. The same project read again keeps what was typed. */
  constructor(session: number, api: ScriptsApi, before?: ScriptsStore) {
    this.#session = session;
    this.#api = api;
    const typed = [
      ...(before?.snapshot().items ?? []).filter((i) => i.draft !== null),
      ...(before ? before.#inherited.values() : []),
    ];
    this.#inherited = new Map(typed.map((i) => [i.state.id, i]));
    for (const id of before ? before.#own : []) this.#own.add(id);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ScriptsSnapshot => this.#state;

  #set(change: Partial<ScriptsSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  item(id: string): ScriptItem | undefined {
    return this.#state.items.find((i) => i.state.id === id);
  }

  #change(id: string, change: Partial<ScriptItem>): void {
    this.#set({
      items: this.#state.items.map((i) => (i.state.id === id ? { ...i, ...change } : i)),
    });
  }

  /** Follows the files from here on: another program may write them. */
  run(): void {
    if (this.#stopListening) return;
    this.#stopListening = this.#api.onChanged(() => void this.refresh());
    void this.refresh();
  }

  /** The session of the project it is of, which main knows it by. */
  get session(): number {
    return this.#session;
  }

  /** Something typed waits for the list to be read. */
  get inherits(): boolean {
    return this.#inherited.size > 0;
  }

  /** Its project is gone. */
  close(): void {
    this.#stopListening?.();
    this.#stopListening = null;
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
  }

  async refresh(): Promise<void> {
    const states = await this.#api.list(this.#session).catch(() => null);
    if (!states) return;
    const inherited = this.#inherited;
    this.#inherited = new Map();
    const before = new Map([...inherited, ...this.#state.items.map((i) => [i.state.id, i] as const)]);
    const items = states.map((state) => {
      const old = before.get(state.id);
      return old ? merged(old, state) : { state, draft: null, conflict: false, failed: null };
    });
    const { chosen } = this.#state;
    this.#set({
      loaded: true,
      items,
      chosen: items.some((i) => i.state.id === chosen) ? chosen : null,
    });
    for (const id of inherited.keys()) void this.write(id);
  }

  choose(id: string | null): void {
    const { chosen } = this.#state;
    if (chosen === id) return;
    if (chosen !== null) void this.write(chosen);
    this.#set({ chosen: id, refusal: null });
  }

  /** The editor of `id` says this now. */
  type(id: string, doc: string): void {
    const item = this.item(id);
    if (!item) return;
    const text = asIn('text' in item.state ? item.state.text : '', doc);
    if (item.draft === null) {
      if ('approved' in item.state && item.state.approved) this.#own.add(id);
      else this.#own.delete(id);
    }
    const same = !item.conflict && 'text' in item.state && item.state.text === text;
    // Also while a write is under way: what it wrote is not what the file is to say.
    const draft = same && !this.#writing.has(id) ? null : text;
    // What could not be written is not to be written any more.
    this.#change(id, draft === null ? { draft, failed: null } : { draft });
    clearTimeout(this.#timers.get(id));
    if (draft === null) return;
    this.#timers.set(
      id,
      setTimeout(() => void this.write(id), WRITE_DELAY_MS),
    );
  }

  /** What is typed goes to its file now. Never rejects. */
  async write(id: string): Promise<void> {
    clearTimeout(this.#timers.get(id));
    // One at a time: each needs the stamp the one before left.
    while (this.#writing.has(id)) await this.#writing.get(id);
    const item = this.item(id);
    if (!item) return;
    const { state, draft, conflict } = item;
    if (draft === null || conflict || !('stamp' in state)) return;
    await this.#send(id, draft, state.stamp);
  }

  async #put(id: string, text: string, stamp: ScriptStamp | null, again = true): Promise<void> {
    const answer = await this.#answered(this.#api.write(this.#session, id, text, stamp));
    if (!answer) return;
    if (!('refused' in answer)) {
      const now = this.item(id);
      const draft = now?.draft === text ? null : (now?.draft ?? null);
      this.#change(id, { state: answer.script, draft, conflict: false, failed: null });
      return;
    }
    if (answer.refused !== 'changed') {
      this.#change(id, { failed: answer });
      return;
    }
    await this.refresh();
    const now = this.item(id);
    // Written again with what it said already, by a sync say: there is nothing to ask.
    if (again && now?.draft === text && !now.conflict && 'stamp' in now.state) {
      await this.#put(id, text, now.state.stamp, false);
    }
  }

  #send(id: string, text: string, stamp: ScriptStamp | null): Promise<void> {
    const ended = this.#put(id, text, stamp).finally(() => {
      if (this.#writing.get(id) === ended) this.#writing.delete(id);
    });
    this.#writing.set(id, ended);
    return ended;
  }

  #answered(asked: Promise<ScriptAnswer | null>): Promise<ScriptAnswer | null> {
    return asked.catch(() => FAILED);
  }

  /**
   * All that is typed goes to its file, before the project is saved or goes. Main is told of what
   * has no file to go to now too, so that it does not go without asking: it refuses it.
   */
  async writeAll(): Promise<void> {
    await Promise.all(
      this.#state.items.map(async ({ state: { id } }) => {
        await this.write(id);
        const item = this.item(id);
        if (!item) return;
        const { draft, conflict, state } = item;
        if (draft === null || (!conflict && 'stamp' in state)) return;
        await this.#answered(this.#api.write(this.#session, id, draft, { mtimeMs: -1, size: -1 }));
      }),
    );
  }

  /** A conflict: what is typed stays, over what the other program wrote. */
  async keepMine(id: string): Promise<void> {
    while (this.#writing.has(id)) await this.#writing.get(id);
    const item = this.item(id);
    if (!item?.conflict || item.draft === null) return;
    const { state, draft } = item;
    // A link, or a file that is not a text: there is nothing of it to write over.
    if (!('stamp' in state) && state.problem !== 'missing') return;
    const own = this.#own.has(id);
    this.#change(id, { conflict: false });
    await this.#send(id, draft, 'stamp' in state ? state.stamp : null);
    const now = this.item(id);
    // It could not be made again: there is still a choice to make.
    if (!now) return;
    if (now.draft !== null && 'problem' in now.state) this.#change(id, { conflict: true });
    if (own && !now.conflict && 'approved' in now.state && now.state.text === draft) {
      await this.approve(id, draft);
    }
  }

  /** A conflict: what is typed goes. */
  loadTheirs(id: string): void {
    clearTimeout(this.#timers.get(id));
    this.#change(id, { draft: null, conflict: false, failed: null });
  }

  /** The user has read `text`, the one on screen. */
  async approve(id: string, text: string): Promise<void> {
    await this.write(id);
    const answer = await this.#answered(this.#api.approve(this.#session, id, text));
    // It changed while it was read: what it says now is shown, and asked again.
    if (answer && 'refused' in answer) await this.refresh();
    else this.#took(answer);
  }

  /** What main says of a script now; what is typed over it stays. */
  #took(answer: ScriptAnswer | null): void {
    if (!answer || 'refused' in answer) return;
    const { script } = answer;
    const old = this.item(script.id);
    if (old) this.#change(script.id, merged(old, script));
  }

  #refuse(file: string, answer: Refused): Refused {
    this.#set({ refusal: { ...answer, file } });
    return answer;
  }

  /** What the editor of `id` is made with; what it says now goes in after. */
  startOf(id: string): string {
    const item = this.item(id);
    const start = this.#starts.get(id) ?? (item && textOf(item)) ?? '';
    this.#starts.delete(id);
    return start;
  }

  /** To a place of a script, as the console gives it: a line, from 1, and a column. */
  goTo(id: string, line: number, column: number | null): void {
    const item = this.item(id);
    const text = item && textOf(item);
    if (text == null) return;
    this.choose(id);
    // It may have changed since it was loaded.
    const lines = plain(text).split('\n');
    const before = lines.slice(0, Math.max(1, Math.min(line, lines.length)) - 1);
    const at = before.reduce((sum, l) => sum + l.length + 1, 0);
    const wanted = lines[before.length] ?? '';
    this.#set({ reveal: { id, at: at + Math.max(0, Math.min((column ?? 1) - 1, wanted.length)) } });
  }

  /** The caret is there. */
  revealed(): void {
    this.#set({ reveal: null });
  }

  dismissRefusal(): void {
    this.#set({ refusal: null });
  }

  /** It is not offered back any more. */
  forgetDeleted(): void {
    this.#set({ deleted: null });
  }

  /** A new script, on screen from then on, with the caret at `at`; null if the project is gone. */
  async add(file: string, text: string, at = 0): Promise<{ id: string } | Refused | null> {
    const answer = await this.#answered(this.#api.add(this.#session, file, text));
    if (!answer) return null;
    if ('refused' in answer) return this.#refuse(file, answer);
    await this.refresh();
    const { id } = answer.script;
    this.choose(id);
    this.#set({ reveal: { id, at } });
    return { id };
  }

  /** Whether it has the name now, or why not. */
  async rename(id: string, file: string): Promise<Refused | null> {
    const answer = await this.#answered(this.#api.rename(this.#session, id, file));
    if (answer && 'refused' in answer) {
      if (answer.refused === 'changed') await this.refresh();
      return answer;
    }
    this.#took(answer);
    return null;
  }

  async enable(id: string, enabled: boolean): Promise<void> {
    this.#took(await this.#answered(this.#api.enable(this.#session, id, enabled)));
  }

  /** `text` at the end of a script, as if typed: Ctrl+Z in the editor takes it off. */
  async append(id: string, text: string): Promise<Refused | null> {
    const item = this.item(id);
    const before = item && !item.conflict ? textOf(item) : null;
    if (before === null) return this.#refuse(item?.state.file ?? '', { refused: 'changed' });
    const start = before.trim() === '' ? '' : `${plain(before).trimEnd()}\n\n`;
    if (!this.editors.has(id)) this.#starts.set(id, before);
    this.choose(id);
    this.type(id, start + text);
    this.#set({ reveal: { id, at: start.length } });
    await this.write(id);
    return null;
  }

  /** Its file, with what is typed in it, for another program. */
  async show(id: string): Promise<void> {
    await this.write(id);
    await this.#api.show(this.#session, id);
  }

  /** What it says goes with it, typed or not: `undoRemove` brings it back. */
  async remove(id: string): Promise<void> {
    await this.write(id);
    const item = this.item(id);
    if (!item) return;
    // What is typed could not be written: deleting it would lose it for good.
    const { file } = item.state;
    if (item.draft !== null) {
      this.#refuse(file, item.failed ?? { refused: 'changed' });
      return;
    }
    const at = this.#state.items.indexOf(item);
    const answer = await this.#answered(this.#api.remove(this.#session, id));
    if (!answer) return;
    if ('refused' in answer) {
      this.#refuse(file, answer);
      return;
    }
    const items = this.#state.items.filter((i) => i.state.id !== id);
    const { chosen } = this.#state;
    this.editors.delete(id);
    this.#set({
      items,
      chosen: chosen === id ? ((items[at] ?? items.at(-1))?.state.id ?? null) : chosen,
      deleted: { id, file },
      refusal: null,
    });
  }

  /** Whether there was one to put back. */
  undoRemove(): boolean {
    const { deleted } = this.#state;
    if (!deleted) return false;
    this.#set({ deleted: null });
    void this.#restore(deleted);
    return true;
  }

  async #restore({ id, file }: { readonly id: string; readonly file: string }): Promise<void> {
    const answer = await this.#answered(this.#api.restore(this.#session, id));
    if (!answer) return;
    if ('refused' in answer) {
      this.#set({ deleted: { id, file } });
      this.#refuse(file, answer);
      return;
    }
    await this.refresh();
    this.choose(id);
  }
}

/** What the window had of a script, with what its file says now. */
function merged(old: ScriptItem, state: ScriptState): ScriptItem {
  if (old.draft === null) return { state, draft: null, conflict: false, failed: null };
  const text = 'text' in state ? state.text : null;
  // Both say the same: there is nothing left to choose.
  if (text === old.draft) return { state, draft: null, conflict: false, failed: null };
  const before = 'text' in old.state ? old.state.text : null;
  return { ...old, state, conflict: old.conflict || text !== before };
}
