// The live session (S5-06): Forja in one app of a device, with the user's scripts in it. Nothing is
// loaded that the user has not read, or written, here (ADR-0008): it is looked at again each time.
import {
  GADGET,
  type AttachHow,
  type ConsoleBatch,
  type EndReason,
  type FridaAnswer,
  type FridaApp,
  type FridaEvent,
  type FridaLive,
  type LiveState,
  type LoadedScript,
  type ScriptFunctions,
  type Talk,
  type TalkAnswer,
} from '@shared/frida';
import type { ScriptState } from '@shared/scripts';
import { messageOf } from '../child';
import { ConsoleLog, saidBy, type ConsoleLimits } from './console-log';
import { type FridaBridge, FridaError, OWN_SCRIPT } from './frida-bridge';
import { argumentsOf, declaredIn, jsonOf, wantedName } from '@shared/terminal';

type Bridge = Pick<
  FridaBridge,
  | 'onStatus' | 'onEvent' | 'newSession' | 'attach' | 'spawn' | 'catch' | 'resume' | 'detach' | 'load' | 'unload'
  | 'run' | 'call' | 'functions' | 'names' | 'post'
>;

export interface LiveSessionDeps {
  readonly bridge: Bridge;
  /** The apps of a device that can be attached to, now. */
  readonly apps: (device: string) => Promise<readonly FridaApp[]>;
  /** The scripts of an open project, read now; null if it is not open any more. */
  readonly scripts: (project: number) => Promise<readonly ScriptState[] | null>;
  /** One of them: all may be 500 MB. */
  readonly script: (project: number, id: string) => Promise<ScriptState | null>;
  /** Whether a device goes away now, or in a moment. */
  readonly leaves: (device: string) => Promise<boolean>;
  /** Whether there is a server in a device: then Frida tells an app that ends from a device that goes. */
  readonly hasServer: (device: string) => boolean;
  /** The user of Linux of an app, with the pid of its main process or 0; and of a process. */
  readonly uidOf: (device: string, app: string, pid: number) => Promise<number | null>;
  readonly uidAt: (device: string, pid: number) => Promise<number | null>;
  readonly now?: () => number;
  readonly limits?: ConsoleLimits;
}

/** One time in an app. */
interface Run {
  /** Another one if what it joined was not what it waited for. */
  number: number;
  /** While it is looked at whose what it joined is: whether it ended meanwhile. */
  looked?: { ended: boolean } | undefined;
  readonly device: string;
  readonly app: string;
  readonly given: AbortController;
  /** The number the bridge knows each script by, and what it was called. */
  readonly numbers: Map<string, number>;
  readonly files: Map<number, { readonly id: string; readonly file: string }>;
  /** Not in the project any more: they are not to be in the app. */
  readonly removed: Set<string>;
  /** Put in or taken out by the user: what they want is known, and nobody else does it. */
  readonly touched: Set<string>;
  /** It went in through a server, whatever there is in the device later. */
  readonly server: boolean;
  /** Asked for again while they were busy, and the project they are of. */
  readonly wanted: Map<string, number>;
  /** What was asked from the terminal and is not answered yet. */
  asking: AbortController | undefined;
  /** What each script declares, and what the terminal has in it: Frida does not list them all. */
  readonly declared: Map<number, Set<string>>;
  readonly texts: Map<number, string>;
  /** Frida is not in the app any more, and it is being seen why. */
  over: boolean;
}

/** How long to look for names, or functions: nobody waits longer with a key pressed. */
const LOOK_MS = 2_000;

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
      touched: new Set(),
      server: this.#deps.hasServer(device),
      wanted: new Map(),
      asking: undefined,
      declared: new Map(),
      texts: new Map(),
      over: false,
    };
    this.#run = run;
    this.#become({ state: 'joining', device, app });
    let opened = false;
    // The one before may be still taking its scripts out of the same app.
    await this.#leaving;
    if (!this.#is(run)) return;
    try {
      const apps = await this.#deps.apps(device);
      const found = apps.find((a) => a.id === app);
      if (this.#run !== run) return;
      if (!found) throw new Error(`${app} is not there, or Frida cannot go into it now.`);
      opened = how === 'open' || (how === 'any' && found.pid === 0);
      if (found.pid === 0 && (!opened || app === GADGET)) {
        throw new Error(`${app === GADGET ? 'The app with the gadget' : app} is not running.`);
      }
      let { pid } = found;
      if (opened && found.of !== undefined) {
        // Nobody can open a process by itself: it begins when the app needs it.
        this.#become({ state: 'joining', device, app, waiting: true });
        const main = apps.find((a) => a.id === found.of)?.pid ?? 0;
        const uid = await this.#deps.uidOf(device, found.of, main);
        if (!this.#is(run)) return;
        if (uid === null) throw new Error(`Android does not say which processes are of ${found.of}.`);
        this.#note(`Waiting for ${app} to begin: open on the device what runs in it.`);
        pid = await this.#catch(run, found.of, uid, pid > 0 ? pid : null);
      } else if (opened) pid = await bridge.spawn(run.number, device, app, run.given.signal);
      else await bridge.attach(run.number, device, pid, run.given.signal);
      if (!this.#is(run)) return;
      this.#note(`${opened && found.of === undefined ? 'Opened' : 'Attached to'} ${app} (${String(pid)})`);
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

  /**
   * Waits for the process, and goes into it. Any app may call one of its own the same, and so does
   * the app itself for another user of the device: those go on as they were, with nothing in them.
   */
  async #catch(run: Run, of: string, uid: number, close: number | null): Promise<number> {
    const { bridge, uidAt } = this.#deps;
    let said = false;
    for (let first = true; ; first = false) {
      const looked: { ended: boolean } = { ended: false };
      run.looked = looked;
      const pid = await bridge.catch(run.number, run.device, run.app, first ? close : null, run.given.signal);
      const theirs = await uidAt(run.device, pid).catch(() => null);
      if (!this.#is(run) || (theirs === uid && !looked.ended)) {
        run.looked = undefined;
        return pid;
      }
      // There is nothing to leave if it ended.
      await bridge.detach(run.number).catch(() => undefined);
      if (!this.#is(run)) throw new FridaError('cancelled', 'Cancelled.');
      if (theirs !== null && theirs !== uid && !said) {
        said = true;
        this.#note(`One called ${run.app} began that is not of ${of}: nothing was put in it. Still waiting.`);
      }
      run.number = bridge.newSession();
    }
  }

  /** Also gives up one that is not there yet. */
  async detach(): Promise<void> {
    const run = this.#run;
    if (!run) return;
    const joining = this.#state.state === 'joining';
    const waiting = this.#state.state === 'joining' && this.#state.waiting === true;
    this.#run = undefined;
    this.#loaded = [];
    run.asking?.abort();
    this.#become({ state: 'none' });
    if (joining) {
      run.given.abort();
      // Until nothing in the device is stopped for it.
      if (waiting) await this.#deps.bridge.detach(run.number).catch(() => undefined);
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
    run?.asking?.abort();
    this.#log.clear();
    this.#become({ state: 'none' });
  }

  /** Puts a script in the app, or what it says now in the place of what it said. */
  async load(project: number, id: string): Promise<void> {
    const run = this.#attached();
    if (!run) return;
    run.removed.delete(id);
    run.touched.add(id);
    if (this.#loaded.find((s) => s.id === id)?.busy) {
      run.wanted.set(id, project);
      return;
    }
    const script = await this.#deps.script(project, id);
    if (script && this.#is(run)) await this.#load(run, project, script);
  }

  /** It is not in the project any more, and nothing on screen could take it out of the app. */
  async remove(id: string): Promise<void> {
    this.#run?.removed.add(id);
    this.#run?.wanted.delete(id);
    await this.unload(id);
  }

  async unload(id: string): Promise<void> {
    const run = this.#attached();
    run?.touched.add(id);
    const script = this.#loaded.find((s) => s.id === id);
    const number = run?.numbers.get(id);
    if (!run || !script || script.busy || number === undefined) return;
    this.#put({ ...script, busy: true });
    const file = run.files.get(number)?.file ?? '';
    try {
      const again = await this.#deps.bridge.unload(run.number, number);
      for (const n of again) this.#began(run, n);
      if (this.#is(run)) this.#note(`Unloaded ${file}${andAgain(run, again)}`);
    } catch (e) {
      if (this.#is(run)) this.#problem(`${file} did not go well out of the app: ${messageOf(e)}`);
    }
    if (!this.#is(run)) return;
    this.#drop(id);
    await this.#asked(run, id);
  }

  /** What the user writes in the terminal and confirms (S5-10): nothing else is ever run. */
  async talk(asked: Talk): Promise<TalkAnswer> {
    if (this.#run?.over) return { refused: 'The session has ended.' };
    const run = this.#attached();
    if (!run || run.asking) return null;
    const number = this.#place(run, asked.script);
    if (number === null) return { refused: 'That script is not in the app now.' };
    const script = run.files.get(number) ?? null;
    let ask: (signal: AbortSignal) => Promise<FridaAnswer | null>;
    let text: string;
    const { bridge } = this.#deps;
    switch (asked.kind) {
      case 'run': {
        const { source } = asked;
        text = source;
        ask = (signal) => bridge.run(run.number, number, source, signal);
        break;
      }
      case 'call': {
        const { name } = asked;
        const args = argumentsOf(asked.args);
        if ('refused' in args) return args;
        text = `${name}(${asked.args.trim()})`;
        ask = (signal) => bridge.call(run.number, number, name, args.value, signal);
        break;
      }
      case 'post': {
        const message = jsonOf(asked.message);
        if ('refused' in message) return message;
        text = `post(${asked.message.trim()})`;
        ask = () => bridge.post(run.number, number, message.value).then(() => null);
      }
    }
    const asking = new AbortController();
    run.asking = asking;
    this.#log.add({ level: 'input', script, text, line: null, column: null });
    try {
      const answer = await ask(asking.signal);
      if (!this.#is(run)) return null;
      if (asked.kind === 'run') this.#declare(run, number, asked.source);
      if (answer) {
        const level = answer.kind === 'error' ? 'error' : 'value';
        this.#log.add({ level, script, text: answer.text + (answer.cut ? '…' : ''), line: null, column: null });
      }
    } catch (e) {
      if (!this.#is(run)) return null;
      if (asking.signal.aborted) this.#note('Stopped waiting for the answer.');
      else this.#log.add({ level: 'error', script, text: messageOf(e), line: null, column: null });
    }
    run.asking = undefined;
    return null;
  }

  /** The user does not wait for the answer any more. */
  giveUp(): void {
    this.#run?.asking?.abort();
  }

  /** What each script lets call, now. */
  async functions(): Promise<readonly ScriptFunctions[]> {
    const run = this.#attached();
    if (!run) return [];
    const signal = AbortSignal.timeout(LOOK_MS);
    return Promise.all(
      this.#loaded.map(async ({ id }) => {
        const number = this.#place(run, id);
        const names =
          number === null ? null : await this.#deps.bridge.functions(run.number, number, signal).catch(() => null);
        return { script: id, names };
      }),
    );
  }

  /** The names that go on with what is written up to the caret. Only looks: it calls nothing. */
  async names(script: string | null, before: string): Promise<readonly string[]> {
    const run = this.#attached();
    const number = run ? this.#place(run, script) : null;
    const wanted = wantedName(before);
    if (!run || number === null || !wanted) return [];
    const { path, start } = wanted;
    const own = path.length === 0 ? [...(run.declared.get(number) ?? [])] : [];
    const theirs = await this.#deps.bridge
      .names(run.number, number, path, start, AbortSignal.timeout(LOOK_MS))
      .catch(() => []);
    return [...new Set([...own.filter((n) => n.startsWith(start)), ...theirs])].sort();
  }

  /** The number of a script that is in the app, and not going in or out. */
  #place(run: Run, script: string | null): number | null {
    if (script === null) return OWN_SCRIPT;
    const loaded = this.#loaded.find((s) => s.id === script);
    return loaded && !loaded.busy ? (run.numbers.get(script) ?? null) : null;
  }

  /** From the start: what the terminal had declared in it is gone. */
  #began(run: Run, number: number, text = run.texts.get(number) ?? ''): void {
    run.texts.set(number, text);
    run.declared.delete(number);
    this.#declare(run, number, text);
  }

  #declare(run: Run, number: number, text: string): void {
    const known = run.declared.get(number) ?? new Set();
    for (const name of declaredIn(text)) known.add(name);
    run.declared.set(number, known);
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
    for (const { id } of wanted ?? []) {
      // As it is now: the user may have changed it, or put it in, while those before went in.
      const script = await this.#deps.script(project, id).catch(() => null);
      if (!this.#is(run)) return;
      if (script?.enabled && !run.touched.has(id) && !run.removed.has(id)) await this.#load(run, project, script);
    }
  }

  async #load(run: Run, project: number, script: ScriptState): Promise<void> {
    const { id, file } = script;
    const before = this.#loaded.find((s) => s.id === id);
    if (before?.busy) {
      run.wanted.set(id, project);
      return;
    }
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
      this.#began(run, number, text);
      for (const n of again) this.#began(run, n);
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
        const file = event.script === OWN_SCRIPT ? 'The terminal' : (run.files.get(event.script)?.file ?? 'A script');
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
        if (run.looked) {
          // Not known to be of the app: the wait goes on, and fails by itself if the device went.
          run.looked.ended = true;
          return;
        }
        if (event.crash !== null) {
          this.#end(run, 'crashed');
          // It is of the app: without this it would read as if Forja said it.
          this.#problem(`The device says:\n${event.crash}`);
        } else if (event.reason === 'process-terminated' && !run.server) void this.#endOnceKnown(run);
        else this.#end(run, reasonOf(event.reason));
    }
  }

  /** Without a server, Frida says that the app was closed also when the device goes away (#232). */
  async #endOnceKnown(run: Run): Promise<void> {
    this.#stop(run);
    const gone = await this.#deps.leaves(run.device);
    if (this.#run === run) this.#end(run, gone ? 'unplugged' : 'closed');
  }

  #stop(run: Run): void {
    run.over = true;
    run.given.abort();
    run.asking?.abort();
  }

  #end(run: Run, why: EndReason): void {
    this.#stop(run);
    this.#run = undefined;
    this.#loaded = [];
    this.#problem(`${endText(run.app, why)} The session has ended.`, 'warning');
    this.#become({ state: 'ended', device: run.device, app: run.app, why });
  }

  #is(run: Run): boolean {
    return this.#run === run && !run.over;
  }

  #attached(): Run | undefined {
    return this.#state.state === 'attached' && !this.#run?.over ? this.#run : undefined;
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
    case 'flooded':
      return 'flooded';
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
    case 'flooded':
      return `${app} said more than this computer can take in, so Forja left it.`;
    case 'unknown':
      return `Frida left ${app} and did not say why.`;
  }
}
