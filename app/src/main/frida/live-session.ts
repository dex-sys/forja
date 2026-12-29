// The live session (S5-06): Forja in one app of a device, with the user's scripts in it. Nothing is
// loaded that the user has not read, or written, here (ADR-0008): it is looked at again each time.
import {
  GADGET,
  type AttachHow,
  type ConsoleBatch,
  type EndReason,
  type FridaApp,
  type FridaEvent,
  type FridaLive,
  type LiveState,
  type LoadedScript,
} from '@shared/frida';
import type { ScriptState } from '@shared/scripts';
import { messageOf } from '../child';
import { ConsoleLog, saidBy, type ConsoleLimits } from './console-log';
import { type FridaBridge, FridaError } from './frida-bridge';

type Bridge = Pick<
  FridaBridge,
  'onStatus' | 'onEvent' | 'newSession' | 'attach' | 'spawn' | 'resume' | 'detach' | 'load' | 'unload'
>;

export interface LiveSessionDeps {
  readonly bridge: Bridge;
  /** The apps of a device that can be attached to, now. */
  readonly apps: (device: string) => Promise<readonly FridaApp[]>;
  /** The scripts of an open project, read now; null if it is not open any more. */
  readonly scripts: (project: number) => Promise<readonly ScriptState[] | null>;
  readonly now?: () => number;
  readonly limits?: ConsoleLimits;
}

/** One time in an app. */
interface Run {
  readonly number: number;
  readonly device: string;
  readonly app: string;
  readonly given: AbortController;
  /** The number the bridge knows each script by, and what it was called. */
  readonly numbers: Map<string, number>;
  readonly files: Map<number, { readonly id: string; readonly file: string }>;
  /** Not in the project any more: they are not to be in the app. */
  readonly removed: Set<string>;
  /** Asked for again while they were busy, and the project they are of. */
  readonly wanted: Map<string, number>;
}

type Usable = Extract<ScriptState, { text: string }>;

export class LiveSession {
  readonly #deps: LiveSessionDeps;
  readonly #log: ConsoleLog;
  readonly #stateListeners = new Set<(live: FridaLive) => void>();
  readonly #outputListeners = new Set<() => void>();
  #state: LiveState = { state: 'none' };
  #loaded: readonly LoadedScript[] = [];
  /** What is under way, or on: what comes from any other is left out. */
  #run: Run | undefined;
  #leaving: Promise<void> = Promise.resolve();

  constructor(deps: LiveSessionDeps) {
    this.#deps = deps;
    this.#log = new ConsoleLog(
      () => {
        for (const listener of this.#outputListeners) listener();
      },
      deps.now,
      deps.limits,
    );
    deps.bridge.onEvent((event) => {
      this.#onEvent(event);
    });
    deps.bridge.onStatus((status) => {
      if (this.#run && status.state !== 'ready') this.#end(this.#run, 'frida');
    });
  }

  get live(): FridaLive {
    return { session: this.#state, loaded: this.#loaded };
  }

  onLive(listener: (live: FridaLive) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  /** There is something to `take`. */
  onOutput(listener: () => void): () => void {
    this.#outputListeners.add(listener);
    return () => this.#outputListeners.delete(listener);
  }

  take(): ConsoleBatch {
    return this.#log.take();
  }

  clear(): void {
    this.#log.clear();
  }

  /** What it said, to be saved; null if it said nothing. */
  saved(): Iterable<string> | null {
    return this.#log.empty ? null : this.#log.saved();
  }

  /** Goes into an app, and puts in it the scripts of `project` that are to be there from the start. */
  async attach(project: number, device: string, app: string, how: AttachHow): Promise<void> {
    if (this.#run) return;
    const { bridge } = this.#deps;
    const run: Run = {
      number: bridge.newSession(),
      device,
      app,
      given: new AbortController(),
      numbers: new Map(),
      files: new Map(),
      removed: new Set(),
      wanted: new Map(),
    };
    this.#run = run;
    this.#become({ state: 'joining', device, app });
    let opened = false;
    // The one before may be still taking its scripts out of the same app.
    await this.#leaving;
    if (!this.#is(run)) return;
    try {
      const found = (await this.#deps.apps(device)).find((a) => a.id === app);
      if (this.#run !== run) return;
      if (!found) throw new Error(`${app} is not there, or Frida cannot go into it now.`);
      opened = how === 'open' || (how === 'any' && found.pid === 0);
      if (found.pid === 0 && (!opened || app === GADGET)) {
        throw new Error(`${app === GADGET ? 'The app with the gadget' : app} is not running.`);
      }
      let { pid } = found;
      if (opened) pid = await bridge.spawn(run.number, device, app, run.given.signal);
      else await bridge.attach(run.number, device, pid, run.given.signal);
      if (!this.#is(run)) return;
      this.#note(`${opened ? 'Opened' : 'Attached to'} ${app} (${String(pid)})`);
      this.#become({ state: 'attached', device, app, pid });
    } catch (e) {
      if (!this.#is(run)) return;
      this.#run = undefined;
      // Without a server, Frida opens an app some times and others never ends (seen in S5-06).
      const late = opened && e instanceof FridaError && e.code === 'timed-out';
      const message = late
        ? 'Frida did not open it in time. Open it on the device, and attach to it.'
        : messageOf(e);
      this.#become({ state: 'failed', device, app, message });
      this.#problem(`Not attached to ${app}: ${message}`);
      return;
    }
    await this.#loadAll(run, project);
    // Stopped until now: the scripts are there before the app does anything.
    if (!opened || !this.#is(run)) return;
    try {
      const late = await bridge.resume(run.number);
      if (late && this.#is(run)) {
        this.#problem(
          'Without frida-server the scripts went in just after the app began: its first steps may be missing.',
          'warning',
        );
      }
    } catch (e) {
      if (this.#is(run)) this.#problem(`${app} does not go on: ${messageOf(e)}`);
    }
  }

  /** Also gives up one that is not there yet. */
  async detach(): Promise<void> {
    const run = this.#run;
    if (!run) return;
    const joining = this.#state.state === 'joining';
    this.#run = undefined;
    this.#loaded = [];
    this.#become({ state: 'none' });
    if (joining) {
      run.given.abort();
      return;
    }
    this.#note(`Detached from ${run.app}`);
    this.#leaving = this.#deps.bridge.detach(run.number).catch(() => undefined);
    await this.#leaving;
  }

  /** There is nobody to see it any more. The bridge, which ends too, leaves the app in order. */
  close(): void {
    const run = this.#run;
    this.#run = undefined;
    this.#loaded = [];
    run?.given.abort();
    this.#log.clear();
    this.#become({ state: 'none' });
  }

  /** Puts a script in the app, or what it says now in the place of what it said. */
  async load(project: number, id: string): Promise<void> {
    const run = this.#attached();
    if (!run) return;
    run.removed.delete(id);
    if (this.#loaded.find((s) => s.id === id)?.busy) {
      run.wanted.set(id, project);
      return;
    }
    const script = (await this.#deps.scripts(project))?.find((s) => s.id === id);
    if (script && this.#is(run)) await this.#load(run, script);
  }

  /** It is not in the project any more, and nothing on screen could take it out of the app. */
  async remove(id: string): Promise<void> {
    this.#run?.removed.add(id);
    this.#run?.wanted.delete(id);
    await this.unload(id);
  }

  async unload(id: string): Promise<void> {
    const run = this.#attached();
    const script = this.#loaded.find((s) => s.id === id);
    const number = run?.numbers.get(id);
    if (!run || !script || script.busy || number === undefined) return;
    this.#put({ ...script, busy: true });
    const file = run.files.get(number)?.file ?? '';
    try {
      const again = await this.#deps.bridge.unload(run.number, number);
      if (this.#is(run)) this.#note(`Unloaded ${file}${andAgain(run, again)}`);
    } catch (e) {
      if (this.#is(run)) this.#problem(`${file} did not go well out of the app: ${messageOf(e)}`);
    }
    if (!this.#is(run)) return;
    this.#drop(id);
    await this.#asked(run, id);
  }

  /** What was asked of a script while it was busy. */
  async #asked(run: Run, id: string): Promise<void> {
    if (!this.#is(run)) return;
    const project = run.wanted.get(id);
    run.wanted.delete(id);
    if (run.removed.has(id)) await this.unload(id);
    else if (project !== undefined) await this.load(project, id);
  }

  async #loadAll(run: Run, project: number): Promise<void> {
    const wanted = (await this.#deps.scripts(project).catch(() => null))?.filter((s) => s.enabled);
    for (const script of wanted ?? []) {
      if (!this.#is(run)) return;
      if (!run.removed.has(script.id)) await this.#load(run, script);
    }
  }

  async #load(run: Run, script: ScriptState): Promise<void> {
    const { id, file } = script;
    const before = this.#loaded.find((s) => s.id === id);
    if (before?.busy) return;
    if (!('text' in script)) {
      this.#problem(`${file} was not loaded: its file cannot be read.`);
      return;
    }
    if (!script.approved) {
      this.#problem(`${file} was not loaded: read it first.`, 'warning');
      return;
    }
    await this.#send(run, script, before);
    await this.#asked(run, id);
  }

  async #send(run: Run, { id, file, text, stamp }: Usable, before: LoadedScript | undefined) {
    const number = run.numbers.get(id) ?? run.numbers.size + 1;
    run.numbers.set(id, number);
    const known = { id, file };
    run.files.set(number, known);
    this.#put({ id, stamp, busy: true });
    try {
      const again = await this.#deps.bridge.load(run.number, number, file, text);
      if (!this.#is(run)) return;
      this.#put({ id, stamp, busy: false });
      this.#note(`${before ? 'Reloaded' : 'Loaded'} ${file}${andAgain(run, again)}`);
    } catch (e) {
      if (!this.#is(run)) return;
      // It could not even be read: the version that was there goes on.
      const wrong = e instanceof FridaError && e.code === 'script';
      if (wrong && before) this.#put(before);
      else this.#drop(id);
      const line = e instanceof FridaError ? e.line : null;
      const stays = wrong && before ? ' (the one before is still loaded)' : '';
      this.#log.add({
        level: 'error',
        script: known,
        text: `Not loaded: ${messageOf(e)}${stays}`,
        line,
        column: null,
      });
    }
  }

  #onEvent(event: FridaEvent): void {
    const run = this.#run;
    if (!run) return;
    switch (event.kind) {
      case 'dropped':
        this.#problem(
          event.count === 1
            ? '1 message was dropped here: they came too fast.'
            : `${event.count.toLocaleString('en-US')} messages were dropped here: they came too fast.`,
          'warning',
        );
        return;
      case 'message':
        if (event.message.session !== run.number) return;
        this.#log.add(saidBy(event.message, run.files.get(event.message.script) ?? null));
        return;
      case 'interrupted': {
        if (event.session !== run.number) return;
        const file = run.files.get(event.script)?.file ?? 'A script';
        this.#problem(`${file} did not answer, and was interrupted.`, 'warning');
        return;
      }
      case 'lost': {
        if (event.session !== run.number) return;
        const known = run.files.get(event.script);
        if (!known) return;
        this.#drop(known.id);
        this.#problem(`${known.file} did not go in again: ${event.why}`);
        return;
      }
      case 'detached':
        if (event.session !== run.number) return;
        this.#end(run, event.crash === null ? reasonOf(event.reason) : 'crashed');
        if (event.crash !== null) this.#problem(event.crash);
    }
  }

  #end(run: Run, why: EndReason): void {
    this.#run = undefined;
    this.#loaded = [];
    run.given.abort();
    this.#problem(`${endText(run.app, why)} The session has ended.`, 'warning');
    this.#become({ state: 'ended', device: run.device, app: run.app, why });
  }

  #is(run: Run): boolean {
    return this.#run === run;
  }

  #attached(): Run | undefined {
    return this.#state.state === 'attached' ? this.#run : undefined;
  }

  #put(script: LoadedScript): void {
    const there = this.#loaded.some((s) => s.id === script.id);
    this.#loaded = there
      ? this.#loaded.map((s) => (s.id === script.id ? script : s))
      : [...this.#loaded, script];
    this.#changed();
  }

  #drop(id: string): void {
    this.#loaded = this.#loaded.filter((s) => s.id !== id);
    this.#changed();
  }

  #note(text: string): void {
    this.#log.add({ level: 'note', script: null, text, line: null, column: null });
  }

  #problem(text: string, level: 'warning' | 'error' = 'error'): void {
    this.#log.add({ level, script: null, text, line: null, column: null });
  }

  #become(state: LiveState): void {
    this.#state = state;
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#stateListeners) listener(this.live);
  }
}

/** They began again: what they had counted or kept is gone. */
function andAgain(run: Run, again: readonly number[]): string {
  const files = again.flatMap((number) => run.files.get(number)?.file ?? []);
  return files.length === 0 ? '' : `, and started again ${files.join(', ')}`;
}

function reasonOf(reason: string): EndReason {
  switch (reason) {
    case 'process-terminated':
      return 'closed';
    case 'process-replaced':
      return 'replaced';
    case 'device-lost':
      return 'unplugged';
    case 'connection-terminated':
    case 'server-terminated':
      return 'server';
    default:
      return 'unknown';
  }
}

export function endText(app: string, why: EndReason): string {
  switch (why) {
    case 'closed':
      return `${app} was closed.`;
    case 'crashed':
      return `${app} crashed.`;
    case 'replaced':
      return `${app} became another program.`;
    case 'unplugged':
      return 'The device is not connected any more.';
    case 'server':
      return 'Frida on the device stopped.';
    case 'frida':
      return 'Frida on this computer stopped.';
    case 'unknown':
      return `Frida left ${app} and did not say why.`;
  }
}
