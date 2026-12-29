// The live session as the window has it (S5-06), outside React: which app, how it goes, what is in
// it and what it says.
import {
  type AttachHow,
  type ConsoleBatch,
  type FridaApp,
  type FridaApps,
  type FridaLive,
  type SavedOutput,
  type ScriptFunctions,
  type Talk,
  type TalkAnswer,
} from '@shared/frida';
import { ConsoleStore } from './console-store';
import type { ScriptsStore } from './scripts-store';
import { TerminalStore } from './terminal-store';

export interface LiveApi {
  apps(device: string): Promise<FridaApps>;
  live(): Promise<FridaLive>;
  attach(project: number, device: string, app: string, how: AttachHow): Promise<void>;
  detach(): Promise<void>;
  load(project: number, script: string): Promise<void>;
  unload(script: string): Promise<void>;
  onLive(listener: (live: FridaLive) => void): () => void;
  output(): Promise<ConsoleBatch>;
  onOutput(listener: () => void): () => void;
  clear(): Promise<void>;
  save(project: number): Promise<SavedOutput>;
  showSaved(): Promise<void>;
  talk(asked: Talk): Promise<TalkAnswer>;
  giveUp(): Promise<void>;
  functions(): Promise<readonly ScriptFunctions[]>;
  names(script: string | null, before: string): Promise<readonly string[]>;
}

export interface LiveSnapshot {
  readonly live: FridaLive;
  /** Of `appsOf`, a device; empty until they are known. */
  readonly apps: readonly FridaApp[];
  readonly appsOf: string | null;
  /** The package of the open APK. */
  readonly own: string | null;
  /** The app the user chose. */
  readonly chosen: string | null;
  /** There has been a session: there is a console to see. */
  readonly begun: boolean;
  readonly saved: SavedOutput | null;
  readonly height: number;
  /** The console takes the place of the script. */
  readonly full: boolean;
}

const NOTHING: FridaLive = { session: { state: 'none' }, loaded: [] };

/** Between one batch and the next: what comes meanwhile is drawn at once. */
export const OUTPUT_EVERY_MS = 50;

export const CONSOLE_HEIGHT = { min: 150, initial: 270, max: 700 };

export class LiveStore {
  readonly #api: LiveApi;
  readonly #listeners = new Set<() => void>();
  readonly console: ConsoleStore;
  readonly terminal: TerminalStore;
  #stops: (() => void)[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Goes up with each "Clear": what was on its way then is of before. */
  #cleared = 0;
  #asked = 0;
  /** How Frida was in the device whose apps they are. */
  #frida = '';
  #state: LiveSnapshot = {
    live: NOTHING,
    apps: [],
    appsOf: null,
    own: null,
    chosen: null,
    begun: false,
    saved: null,
    height: CONSOLE_HEIGHT.initial,
    full: false,
  };

  constructor(api: LiveApi, console = new ConsoleStore()) {
    this.#api = api;
    this.console = console;
    this.terminal = new TerminalStore(api);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): LiveSnapshot => this.#state;

  #set(change: Partial<LiveSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  run(): void {
    if (this.#stops.length > 0) return;
    this.#stops = [
      this.#api.onLive((live) => {
        const before = this.#state.live.session.state;
        const { state } = live.session;
        this.#set({ live, begun: this.#state.begun || state !== 'none' });
        // What is running has changed with it.
        if (state !== before && state !== 'joining') void this.refreshApps();
        this.terminal.follow(live.loaded);
      }),
      this.#api.onOutput(() => {
        this.#takeSoon();
      }),
    ];
  }

  close(): void {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#cleared++;
    this.console.clear();
    this.terminal.forget();
    this.#set({ live: NOTHING, apps: [], appsOf: null, begun: false, saved: null, full: false });
  }

  #takeSoon(): void {
    this.#timer ??= setTimeout(() => void this.#take(), OUTPUT_EVERY_MS);
  }

  async #take(): Promise<void> {
    const cleared = this.#cleared;
    // Before asking: what is said to be ready from here on may not be in this batch.
    this.#timer = undefined;
    const batch = await this.#api.output().catch(() => null);
    if (!batch || this.#stops.length === 0) return;
    if (cleared === this.#cleared) this.console.add(batch);
    if (batch.more) this.#takeSoon();
  }

  /** The apps of the device on screen; null: of none, or it cannot be asked. */
  appsFor(device: string | null, frida = '', again = false): void {
    const same = device === this.#state.appsOf;
    if (same && frida === this.#frida && !again) return;
    this.#frida = frida;
    if (!same) this.#set({ apps: [], appsOf: device });
    void this.refreshApps();
  }

  async refreshApps(): Promise<void> {
    const { appsOf } = this.#state;
    if (appsOf === null) return;
    const asked = ++this.#asked;
    const answer = await this.#api.apps(appsOf).catch(() => null);
    if (answer && asked === this.#asked && this.#state.appsOf === appsOf) this.#set(answer);
  }

  chooseApp(app: string): void {
    this.#set({ chosen: app });
  }

  /** What is typed in the scripts goes with them. */
  async attach(scripts: ScriptsStore, device: string, app: string, how: AttachHow): Promise<void> {
    this.#set({ chosen: app, saved: null });
    await scripts.writeAll();
    await this.#api.attach(scripts.session, device, app, how);
  }

  detach(): void {
    void this.#api.detach();
  }

  /** Puts it in the app as it is on screen now. */
  async load(scripts: ScriptsStore, id: string): Promise<void> {
    if (this.#state.live.session.state !== 'attached') return;
    await scripts.write(id);
    const item = scripts.item(id);
    // What could not be written is not what the file says.
    if (item?.draft !== null || item.conflict) return;
    await this.#api.load(scripts.session, id);
  }

  unload(id: string): void {
    void this.#api.unload(id);
  }

  clear(): void {
    this.#cleared++;
    this.console.clear();
    this.#set({ saved: null });
    void this.#api.clear();
  }

  async save(scripts: ScriptsStore): Promise<void> {
    const saved = await this.#api
      .save(scripts.session)
      .catch((e: unknown) => ({ failed: e instanceof Error ? e.message : String(e) }));
    this.#set({ saved });
  }

  showSaved(): void {
    void this.#api.showSaved();
  }

  forgetSaved(): void {
    this.#set({ saved: null });
  }

  layout(change: Partial<Pick<LiveSnapshot, 'height' | 'full'>>): void {
    this.#set(change);
  }
}
