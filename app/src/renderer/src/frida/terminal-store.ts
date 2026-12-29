// The terminal of a live session (S5-10), outside React: what is being written, what was run before
// and where. Its history is only of this window, and going through it runs nothing.
import { MAX_TALK, type LoadedScript, type ScriptFunctions, type Talk, type TalkAnswer } from '@shared/frida';
import { argumentsOf, jsonOf } from '@shared/terminal';
import { strings } from '../strings';

const s = strings.frida.terminal;

export interface TerminalApi {
  talk(asked: Talk): Promise<TalkAnswer>;
  giveUp(): Promise<void>;
  functions(): Promise<readonly ScriptFunctions[]>;
  names(script: string | null, before: string): Promise<readonly string[]>;
}

export type Mode = Talk['kind'];
export const MODES: readonly Mode[] = ['run', 'call', 'post'];

export interface ChosenFunction {
  readonly script: string;
  readonly name: string;
}

export interface TerminalSnapshot {
  readonly mode: Mode;
  /** The script it runs in; null: in none of the user's. */
  readonly place: string | null;
  readonly functions: readonly ScriptFunctions[];
  readonly chosen: ChosenFunction | null;
  /** The app has not answered yet. */
  readonly waiting: boolean;
  /** Why it was not asked. */
  readonly refused: string | null;
  /** What was refused after it was asked, to be written again. */
  readonly back: { readonly text: string } | null;
}

/** How many of those before are kept, for each thing it does. */
const MAX_HISTORY = 200;

interface Written {
  /** What is being written now. */
  draft: string;
  readonly before: string[];
  /** Which of `before` is on screen; its length: the draft. */
  at: number;
}

const nothing = (): Record<Mode, Written> => ({
  run: { draft: '', before: [], at: 0 },
  call: { draft: '', before: [], at: 0 },
  post: { draft: '', before: [], at: 0 },
});

export class TerminalStore {
  readonly #api: TerminalApi;
  readonly #listeners = new Set<() => void>();
  #written = nothing();
  #loaded = '';
  #asked = 0;
  /** Goes up with each thing asked, and when nobody waits for it any more. */
  #talks = 0;
  #snapshot: TerminalSnapshot = {
    mode: 'run',
    place: null,
    functions: [],
    chosen: null,
    waiting: false,
    refused: null,
    back: null,
  };

  constructor(api: TerminalApi) {
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): TerminalSnapshot => this.#snapshot;

  #set(change: Partial<TerminalSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** The project is another, or its tab is closed: nothing of it stays. */
  forget(): void {
    this.#written = nothing();
    this.#asked++;
    this.#talks++;
    this.#set({ mode: 'run', place: null, functions: [], chosen: null, waiting: false, refused: null, back: null });
  }

  /** The scripts that are in the app now. */
  follow(loaded: readonly LoadedScript[]): void {
    const { place, mode } = this.#snapshot;
    if (place !== null && !loaded.some((l) => l.id === place)) this.#set({ place: null });
    const now = loaded.map((l) => `${l.id} ${String(l.busy)}`).join('\n');
    if (now === this.#loaded) return;
    this.#loaded = now;
    if (mode === 'call') void this.look();
  }

  setMode(mode: Mode): void {
    this.#set({ mode, refused: null, back: null });
    if (mode === 'call') void this.look(true);
  }

  setPlace(place: string | null): void {
    this.#set({ place });
  }

  choose(chosen: ChosenFunction): void {
    this.#set({ chosen, refused: null });
  }

  /**
   * What the scripts export may change at any time. `first`: chooses one if there is none. Never in
   * the place of one that is gone: the next Enter would call what nobody chose.
   */
  async look(first = false): Promise<void> {
    const asked = ++this.#asked;
    const functions = await this.#api.functions().catch(() => []);
    if (asked !== this.#asked) return;
    const { chosen } = this.#snapshot;
    if (chosen) {
      const there = functions.some(
        ({ script, names }) => script === chosen.script && (names?.includes(chosen.name) ?? true),
      );
      this.#set({ functions, chosen: there ? chosen : null });
      return;
    }
    const [one = null] = functions.flatMap(({ script, names }) => (names ?? []).map((name) => ({ script, name })));
    this.#set({ functions, chosen: first ? one : null });
  }

  /** What was left written. */
  get text(): string {
    const { draft, before, at } = this.#written[this.#snapshot.mode];
    return before[at] ?? draft;
  }

  /** What is on screen is being changed: it is the draft from now on. */
  type(text: string): void {
    const written = this.#written[this.#snapshot.mode];
    if (text === this.text) return;
    written.draft = text;
    written.at = written.before.length;
    if (this.#snapshot.refused !== null) this.#set({ refused: null });
  }

  /** The one before what is on screen, or after it; null if there is no other. */
  move(by: -1 | 1): string | null {
    const written = this.#written[this.#snapshot.mode];
    const at = written.at + by;
    if (at < 0 || at > written.before.length) return null;
    written.at = at;
    return this.text;
  }

  /** What the user has confirmed. False: it was not asked, and stays to be put right. */
  submit(text: string): boolean {
    const { waiting, mode } = this.#snapshot;
    if (waiting) return false;
    const asked = this.#toAsk(mode, text);
    if (asked === null) return false;
    if ('refused' in asked) {
      this.#set(asked);
      return false;
    }
    const written = this.#written[mode];
    if (text.trim() !== '' && written.before.at(-1) !== text) written.before.push(text);
    if (written.before.length > MAX_HISTORY) written.before.shift();
    written.draft = '';
    written.at = written.before.length;
    this.#set({ waiting: true, refused: null, back: null });
    const talk = ++this.#talks;
    void this.#api
      .talk(asked)
      .catch((e: unknown) => ({ refused: e instanceof Error ? e.message : String(e) }))
      .then((answer) => {
        if (talk !== this.#talks) return;
        if (!answer) this.#set({ waiting: false });
        else this.#set({ waiting: false, refused: answer.refused, back: { text } });
      });
    return true;
  }

  #toAsk(mode: Mode, text: string): Talk | { readonly refused: string } | null {
    const { place, chosen } = this.#snapshot;
    if (text.length > MAX_TALK) return { refused: s.tooLong };
    if (mode === 'call') {
      if (!chosen) return { refused: s.noFunction };
      const args = argumentsOf(text);
      return 'refused' in args ? args : { kind: 'call', ...chosen, args: text };
    }
    if (text.trim() === '') return null;
    if (mode === 'run') return { kind: 'run', script: place, source: text };
    const message = jsonOf(text);
    return 'refused' in message ? message : { kind: 'post', script: place, message: text };
  }

  giveUp(): void {
    void this.#api.giveUp();
  }

  names(before: string): Promise<readonly string[]> {
    return this.#api.names(this.#snapshot.place, before).catch(() => []);
  }
}

/** What all of them begin by. */
export function common(names: readonly string[]): string {
  let [start = ''] = names;
  for (const name of names) while (!name.startsWith(start)) start = start.slice(0, -1);
  return start;
}
