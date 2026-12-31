// The notes and bookmarks of the open project in the window (S3-05, S3-04): what the user does to
// them goes to the main process at once, and what the engine says they are on is kept here.
import {
  isMarkNode,
  MAX_BOOKMARKS,
  MAX_NOTES,
  type Bookmark,
  type MarkChange,
  type Note,
  type Rename,
} from '@shared/project-file';
import type { RenameAnswer } from '@shared/project';
import type { NodeDescription, NoteAnchor } from '@shared/protocol';
import {
  addBookmark,
  cleanName,
  deleteBookmarks,
  deleteNote,
  editsOf,
  markAt,
  nameBookmark,
  pushStep,
  redo,
  takeStep,
  undo,
  writeNote,
  type Done,
  type Edits,
  type RenameStep,
} from '../project/edits';
import { isIn } from '../code/code-model';
import { strings } from '../strings';

/** The text of the line a bookmark is on, as seen in the code of its class. */
export interface SeenLine {
  readonly text: string;
  /** Java's is kept over smali's. */
  readonly view: 'java' | 'smali';
}

export interface MarksSnapshot {
  readonly edits: Edits;
  /** By id; `null` for what the APK does not have. Not there: not asked yet. */
  readonly names: ReadonlyMap<string, NodeDescription | null>;
  /** By anchor, of the classes whose code was shown. */
  readonly lines: ReadonlyMap<string, SeenLine>;
  /** Some names could not be asked: `retry` does it again. */
  readonly failed: boolean;
  /** Entries of the file that are not notes, and that are not bookmarks. */
  readonly unread: number;
  readonly unreadBookmarks: number;
  /** The nodes the project has a name for, with the name (S3-01). */
  readonly renamed: ReadonlyMap<string, string>;
  /** The undo or redo of a rename under way: it may wait for a class being decompiled (#210). */
  readonly waiting: Waiting | null;
}

export interface Waiting {
  readonly way: 'undo' | 'redo';
  /** What is renamed, as it is called now. */
  readonly name: string;
}

/** A rename that was done, as the window has to show it. */
export interface Renamed {
  readonly node: string;
  /** What it was called, and what it is called now, as the code writes it. */
  readonly was: string;
  readonly now: string;
  readonly changed: readonly string[];
  readonly family: readonly string[];
}

export interface MarksApi {
  /** Renames (S3-01); absent where nothing is renamed. */
  readonly rename?: (node: string, name: string | null) => Promise<RenameAnswer | null>;
  /** Cancels the one asked, if it still waits: it answers null. */
  readonly cancelRename?: () => void;
  readonly onRenamed?: (renamed: Renamed) => void;
  /** An undo or a redo of a rename that was refused, or that could not be asked. */
  readonly onRenameFailed?: (step: RenameStep, why: RenameAnswer | { readonly error: unknown }) => void;
  readonly send: (change: MarkChange) => void;
  readonly describe: (
    ids: readonly string[],
  ) => Promise<readonly (NodeDescription | null)[] | null>;
}

export interface MarksWork {
  readonly notes: readonly Note[];
  readonly bookmarks: readonly Bookmark[];
  readonly unread: number;
  readonly unreadBookmarks: number;
  readonly renames?: readonly Rename[] | undefined;
}

/** What a box writes: the note it was opened on, or a new one on what its line is. */
export interface NoteTarget {
  readonly id?: string | undefined;
  readonly node: string;
  readonly offset?: number | null | undefined;
}

/** The most ids the engine takes in one request. */
export const PER_REQUEST = 10_000;

/** A UUID; `randomUUID` is only there in a secure context. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (b, i) =>
    (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b).toString(16).padStart(2, '0'),
  ).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

const now = () => new Date().toISOString();

export class MarksStore {
  #snapshot: MarksSnapshot;
  readonly #api: MarksApi;
  readonly #listeners = new Set<() => void>();
  readonly #asking = new Map<string, Promise<void>>();
  readonly #failed = new Set<string>();
  /** Renames, and the undos behind one: one at a time, as the engine takes them. */
  #queue: Promise<unknown> = Promise.resolve();
  #queued = 0;
  /** Of the undos and redos asked and not done. */
  #travels = new AbortController();
  /** Named before a rename and not read again since: asked when the engine is back. */
  readonly #old = new Set<string>();

  constructor({ notes, bookmarks, unread, unreadBookmarks, renames }: MarksWork, api: MarksApi) {
    this.#snapshot = {
      edits: editsOf(notes, bookmarks),
      names: new Map(),
      lines: new Map(),
      failed: false,
      unread,
      unreadBookmarks,
      renamed: new Map(renames?.map((r) => [r.node, r.name])),
      waiting: null,
    };
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly snapshot = (): MarksSnapshot => this.#snapshot;

  /**
   * Writes `text` in a note, or in a new one. The file may have been read again since its box
   * opened: a note that is gone is written anew, and one that is new there keeps its text too.
   * False if there is no room for another one, or the name of what it is on is too long.
   */
  write({ id, node, offset = null }: NoteTarget, text: string): boolean {
    const { edits } = this.#snapshot;
    const mine = edits.notes.find((n) => n.id === id);
    if (mine) {
      this.#apply(writeNote(edits, mine, text, now()));
      return true;
    }
    if (text.trim() === '') return true;
    const there = markAt(edits.notes, { node, offset });
    if (there) {
      this.#apply(writeNote(edits, there, `${there.text}\n${text}`, now()));
      return true;
    }
    if (edits.notes.length >= MAX_NOTES || !isMarkNode(node)) return false;
    this.#apply(writeNote(edits, { anchor: { node, offset }, newId: newId() }, text, now()));
    return true;
  }

  delete(id: string): void {
    this.#apply(deleteNote(this.#snapshot.edits, id));
  }

  /**
   * Puts a bookmark on `anchor`, or takes off the one there. `full` if there is no room for
   * another one, `tooLong` if what it is on has too long a name.
   */
  toggleBookmark(anchor: NoteAnchor): 'added' | 'removed' | 'full' | 'tooLong' {
    const { edits } = this.#snapshot;
    const there = markAt(edits.bookmarks, anchor);
    if (there) {
      this.removeBookmark(there.id);
      return 'removed';
    }
    if (!isMarkNode(anchor.node)) return 'tooLong';
    return this.#apply(addBookmark(edits, anchor, newId(), now())) ? 'added' : 'full';
  }

  /** Several at once are one step to undo. */
  removeBookmark(...ids: readonly string[]): void {
    this.#apply(deleteBookmarks(this.#snapshot.edits, ids));
  }

  /**
   * Names a bookmark. As a note, one that is gone since its box opened is put anew, with the
   * name. False if there is no room for it.
   */
  nameBookmark(bookmark: Bookmark, name: string): boolean {
    const { edits } = this.#snapshot;
    const anchor = { node: bookmark.node, offset: bookmark.offset ?? null };
    const there =
      edits.bookmarks.find((b) => b.id === bookmark.id) ?? markAt(edits.bookmarks, anchor);
    if (there) {
      this.#apply(nameBookmark(edits, there.id, name));
      return true;
    }
    if (cleanName(name) === '') return true;
    if (edits.bookmarks.length >= MAX_BOOKMARKS) return false;
    this.#apply(addBookmark(edits, anchor, newId(), now(), name));
    return true;
  }

  /**
   * Renames `node`, shown as `label`, or takes its name back (null). Undone with the rest. Rejects
   * if it could not be asked; `null` if the project is not the open one any more, or `signal` was
   * aborted before the engine began it.
   */
  rename(
    node: string,
    label: string,
    name: string | null,
    signal?: AbortSignal,
  ): Promise<RenameAnswer | null> {
    if (!isMarkNode(node)) return Promise.reject(new Error(strings.notes.tooLong));
    return this.#enqueue(async () => {
      if (signal?.aborted) return null;
      const cancel = () => this.#api.cancelRename?.();
      signal?.addEventListener('abort', cancel);
      const answer = await this.#api
        .rename?.(node, name)
        .finally(() => signal?.removeEventListener('abort', cancel));
      if (!answer || 'refused' in answer) return answer ?? null;
      if (answer.before !== name) {
        const step: RenameStep = {
          kind: 'rename',
          node,
          label,
          name: answer.name,
          from: answer.before,
          to: name,
        };
        this.#set({ ...this.#snapshot, edits: pushStep(this.#snapshot.edits, step) });
      }
      this.#renamedNow(node, label, name, answer);
      return answer;
    });
  }

  /** Whether there was something to undo. */
  undo(): boolean {
    return this.#travel('undo');
  }

  redo(): boolean {
    return this.#travel('redo');
  }

  /**
   * At once for a note or a bookmark with nothing before it; else at its turn, when the step on
   * top is known: a rename asked just before is the one to undo.
   */
  #travel(way: 'undo' | 'redo'): boolean {
    const top = this.#snapshot.edits[way].at(-1);
    if (this.#queued === 0 && top?.kind !== 'rename') return this.#step(way);
    const { signal } = this.#travels;
    void this.#enqueue(async () => {
      if (signal.aborted) return;
      const step = this.#snapshot.edits[way].at(-1);
      if (step?.kind === 'rename') await this.#takeRename(step, way, signal);
      else this.#step(way);
    });
    return true;
  }

  /** Cancels the undos and redos that wait: what they were of stays as it is (#210). */
  cancelWaiting(): void {
    this.#travels.abort();
    this.#travels = new AbortController();
  }

  #step(way: 'undo' | 'redo'): boolean {
    return this.#apply((way === 'undo' ? undo : redo)(this.#snapshot.edits));
  }

  async #takeRename(step: RenameStep, way: 'undo' | 'redo', signal: AbortSignal): Promise<void> {
    const before = this.#snapshot.edits;
    const name = way === 'undo' ? step.from : step.to;
    const cancel = () => this.#api.cancelRename?.();
    signal.addEventListener('abort', cancel);
    this.#set({
      ...this.#snapshot,
      waiting: { way, name: way === 'undo' ? step.name : step.label },
    });
    let answer;
    try {
      answer = await this.#api.rename?.(step.node, name);
    } catch (error) {
      // It stays, to be tried again.
      this.#api.onRenameFailed?.(step, { error });
      return;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.#set({ ...this.#snapshot, waiting: null });
    }
    if (!answer) return;
    const { edits } = this.#snapshot;
    if ('refused' in answer) {
      // Dropped, so it does not block the ones before it.
      this.#set({ ...this.#snapshot, edits: takeStep(edits, step, way, false) });
      this.#api.onRenameFailed?.(step, answer);
      return;
    }
    const idle = edits.undo === before.undo && edits.redo === before.redo;
    this.#set({ ...this.#snapshot, edits: takeStep(edits, step, way, idle) });
    this.#renamedNow(step.node, way === 'undo' ? step.name : step.label, name, answer);
  }

  #enqueue<T>(job: () => Promise<T>): Promise<T> {
    this.#queued++;
    const done = this.#queue.then(job).finally(() => this.#queued--);
    this.#queue = done.catch(() => undefined);
    return done;
  }

  /** What is known of the code is of its old names. */
  #renamedNow(
    node: string,
    was: string,
    name: string | null,
    { name: now, changed, family }: Extract<RenameAnswer, { name: string }>,
  ): void {
    const renamed = new Map(this.#snapshot.renamed);
    for (const id of [node, ...family]) renamed.delete(id);
    if (name !== null) renamed.set(node, name);
    const tops = new Set(changed);
    const lines = new Map(
      [...this.#snapshot.lines].filter(([key]) => !isIn(key.slice(0, key.lastIndexOf('@')), tops)),
    );
    this.#set({ ...this.#snapshot, renamed, lines });
    this.#api.onRenamed?.({ node, was, now, changed, family });
    void this.#askAgain();
  }

  /** The names asked before, again: the old ones stay on screen until the new ones are here. */
  async #askAgain(ids: readonly string[] = [...this.#snapshot.names.keys()]): Promise<void> {
    for (let at = 0; at < ids.length; at += PER_REQUEST) {
      const some = ids.slice(at, at + PER_REQUEST);
      const found = await this.#api.describe(some).catch(() => null);
      if (!found) {
        for (const id of ids.slice(at)) this.#old.add(id);
        return;
      }
      for (const id of some) this.#old.delete(id);
      const names = new Map(this.#snapshot.names);
      some.forEach((id, i) => names.set(id, found[i] ?? null));
      this.#set({ ...this.#snapshot, names });
    }
  }

  /** Lines of the code on screen, by anchor. */
  see(seen: ReadonlyMap<string, SeenLine>): void {
    let lines: Map<string, SeenLine> | null = null;
    for (const [key, line] of seen) {
      const was = this.#snapshot.lines.get(key);
      if (was?.text === line.text && was.view === line.view) continue;
      if (was?.view === 'java' && line.view === 'smali') continue;
      lines ??= new Map(this.#snapshot.lines);
      lines.set(key, line);
    }
    if (lines) this.#set({ ...this.#snapshot, lines });
  }

  /** Asks again for the names that failed. */
  retry(): void {
    const ids = [...this.#failed];
    this.#failed.clear();
    this.#set({ ...this.#snapshot, failed: false });
    void this.describe(ids);
    if (this.#old.size > 0) void this.#askAgain([...this.#old]);
  }

  /** Asks for the names not known yet; settles once none of these is being asked. */
  async describe(ids: readonly string[]): Promise<void> {
    const unknown = [...new Set(ids)].filter(
      (id) => !this.#snapshot.names.has(id) && !this.#failed.has(id),
    );
    const wanted = unknown.filter((id) => !this.#asking.has(id));
    for (let at = 0; at < wanted.length; at += PER_REQUEST) {
      const some = wanted.slice(at, at + PER_REQUEST);
      const asked = this.#ask(some);
      for (const id of some) this.#asking.set(id, asked);
    }
    await Promise.all(new Set(unknown.flatMap((id) => this.#asking.get(id) ?? [])));
  }

  async #ask(wanted: readonly string[]): Promise<void> {
    const found = await this.#api.describe(wanted).catch(() => null);
    for (const id of wanted) this.#asking.delete(id);
    if (!found) {
      for (const id of wanted) this.#failed.add(id);
      this.#set({ ...this.#snapshot, failed: true });
      return;
    }
    const names = new Map(this.#snapshot.names);
    wanted.forEach((id, i) => names.set(id, found[i] ?? null));
    this.#set({ ...this.#snapshot, names });
  }

  #apply(done: Done | null): boolean {
    if (!done) return false;
    this.#api.send(done.change);
    this.#set({ ...this.#snapshot, edits: done.edits });
    return true;
  }

  #set(snapshot: MarksSnapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }
}
