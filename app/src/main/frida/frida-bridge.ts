import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import {
  MIN_FRIDA,
  type FridaAnswer,
  type FridaApp,
  type FridaDevice,
  type FridaDeviceInfo,
  type FridaEvent,
  type FridaProcess,
  type FridaStatus,
} from '@shared/frida';
import { messageOf, printable, settlesWithin } from '../child';
import { lineSplitter } from './lines';
import { type FridaCommand, FridaUnavailableError } from './locate';
import {
  parseAgain,
  parseAnswer,
  parseApps,
  parseDeviceInfo,
  parseDevices,
  parseEvent,
  parseInfo,
  parseNames,
  parsePid,
  parseProcesses,
} from './messages';

/** The number of Forja's own script, where the terminal is when it is in none of the user's. */
export const OWN_SCRIPT = 0;

/** An error the bridge answers with; `line` is the script's, when it is wrong. */
export class FridaError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly line: number | null = null,
  ) {
    super(message);
  }
}

export interface FridaBridgeOptions {
  /** How long Python and Frida have to load. */
  readonly startTimeoutMs?: number;
  /** How long a request may take: Frida waits for some apps for ever. */
  readonly requestTimeoutMs?: number;
  /** How long it may take to leave the apps in order before it is killed. */
  readonly stopTimeoutMs?: number;
  readonly onLog?: (line: string) => void;
}

/**
 * The longest line taken. A message is up to 1 MB of text (MAX_TEXT in the bridge), an error has
 * two, and each character may take six bytes.
 */
const MAX_LINE = 16 * 1024 * 1024;
const STDERR_TAIL = 40;

interface Pending {
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
}

interface Run {
  readonly child: ChildProcessWithoutNullStreams;
  readonly pending: Map<number, Pending>;
  readonly stderrTail: string[];
  readonly exited: Promise<void>;
  /** What to say when it ends; `undefined` means it was not expected. */
  exitStatus: FridaStatus | undefined;
}

/**
 * Owns the process that talks to Frida (ADR-0008). It is not the engine: if it dies, the code and
 * the notes go on. Nothing starts it but `start`, which the Frida panel calls.
 */
export class FridaBridge {
  #status: FridaStatus = { state: 'stopped' };
  #run: Run | undefined;
  #starting: Promise<FridaStatus> | undefined;
  /** Goes up with each `stop`: a start that was waiting then does not go on. */
  #stops = 0;
  /** What `#stops` was when the start under way was asked for. */
  #startedAt = 0;
  #nextRequest = 1;
  #nextSession = 1;
  readonly #statusListeners = new Set<(status: FridaStatus) => void>();
  readonly #eventListeners = new Set<(event: FridaEvent) => void>();
  readonly #resolveCommand: () => FridaCommand;
  readonly #options: Required<Omit<FridaBridgeOptions, 'onLog'>> & Pick<FridaBridgeOptions, 'onLog'>;

  constructor(resolveCommand: () => FridaCommand, options: FridaBridgeOptions = {}) {
    this.#resolveCommand = resolveCommand;
    this.#options = {
      startTimeoutMs: 20_000,
      requestTimeoutMs: 30_000,
      stopTimeoutMs: 3_000,
      ...options,
    };
  }

  get status(): FridaStatus {
    return this.#status;
  }

  onStatus(listener: (status: FridaStatus) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  onEvent(listener: (event: FridaEvent) => void): () => void {
    this.#eventListeners.add(listener);
    return () => this.#eventListeners.delete(listener);
  }

  /** Starts it if it is not running, looking for Frida again; resolves with how it went. */
  start(): Promise<FridaStatus> {
    const before = this.#starting;
    // One that was stopped meanwhile does not count: it will not get there.
    if (before && this.#startedAt === this.#stops) return before;
    const run = this.#run;
    if (!before && run && !run.exitStatus) return Promise.resolve(this.#status);
    this.#startedAt = this.#stops;
    const starting = this.#startAfter(Promise.all([before, run?.exited])).finally(() => {
      if (this.#starting === starting) this.#starting = undefined;
    });
    this.#starting = starting;
    return starting;
  }

  /** Leaves the apps in order, and kills the process if that takes too long. */
  async stop(): Promise<void> {
    this.#stops++;
    // Not one asked for from now on.
    const starting = this.#starting;
    if (this.#run) await this.#end(this.#run, { state: 'stopped' });
    await starting;
  }

  async restart(): Promise<FridaStatus> {
    await this.stop();
    return this.start();
  }

  /** Its memory is full: Frida goes on taking in what was said, and the next app would pay for it. */
  #renew(run: Run): void {
    if (run !== this.#run || run.exitStatus) return;
    const stopped = this.stop();
    const stops = this.#stops;
    void stopped.then(() => (stops === this.#stops ? this.start() : undefined));
  }

  async devices(): Promise<FridaDevice[]> {
    return parseDevices(await this.#request('devices', {}));
  }

  async device(device: string): Promise<FridaDeviceInfo> {
    return parseDeviceInfo(await this.#request('device', { device }));
  }

  /** Takes a file out of its `.xz`. */
  async unpack(from: string, to: string): Promise<void> {
    await this.#request('unpack', { from, to });
  }

  async apps(device: string): Promise<FridaApp[]> {
    return parseApps(await this.#request('apps', { device }));
  }

  async processes(device: string): Promise<FridaProcess[]> {
    return parseProcesses(await this.#request('processes', { device }));
  }

  /**
   * Numbers a session before asking for it: what happens in it can be said before the answer
   * comes. They are never used twice, not even after a restart.
   */
  newSession(): number {
    return this.#nextSession++;
  }

  /** Joins a running process as `session`. */
  async attach(session: number, device: string, pid: number, signal?: AbortSignal): Promise<void> {
    await this.#join('attach', session, { session, device, pid }, signal);
  }

  /** Opens an app and joins it before it does anything: it waits for `resume`. Gives its PID. */
  async spawn(session: number, device: string, app: string, signal?: AbortSignal): Promise<number> {
    return parsePid(await this.#join('spawn', session, { session, device, app }, signal));
  }

  /**
   * Waits for a process to begin, until `signal`, and joins it before it does anything: it waits for
   * `resume`. `close`: the PID of the one that is running, which is closed first. `isIt` says of each
   * one that is called so whether it is the one: the others go on, with nothing in them. If it
   * cannot, neither can this.
   */
  async catch(
    session: number,
    device: string,
    process: string,
    close: number | null,
    signal: AbortSignal,
    isIt: (pid: number) => Promise<boolean>,
  ): Promise<number> {
    const stop = new AbortController();
    const off = this.onEvent((event) => {
      if (event.kind !== 'began' || event.session !== session) return;
      const { pid } = event;
      isIt(pid)
        .then((ours) => this.#request('began', { session, pid, ours }))
        .catch((e: unknown) => {
          stop.abort(e);
        });
    });
    try {
      const both = AbortSignal.any([signal, stop.signal]);
      return parsePid(await this.#join('catch', session, { session, device, process, close }, both, null));
    } catch (e) {
      throw stop.signal.aborted && !signal.aborted ? stop.signal.reason : e;
    } finally {
      off();
    }
  }

  /** Says whether it had to go on before all its scripts were there: Frida cannot wait without a server. */
  async resume(session: number): Promise<boolean> {
    const said = await this.#request('resume', { session });
    return typeof said === 'object' && said !== null && 'late' in said && said.late === true;
  }

  async detach(session: number): Promise<void> {
    await this.#request('detach', { session });
  }

  /**
   * Loads a script, or a new version of it: the one with the same number is taken away first, and
   * only if the new one can be read. Rejects with the line when it cannot. Gives the numbers of the
   * others that had to be loaded again: those that use Java only come out in order.
   */
  async load(
    session: number,
    script: number,
    name: string,
    source: string,
    signal?: AbortSignal,
  ): Promise<number[]> {
    return parseAgain(await this.#request('load', { session, script, name, source }, signal));
  }

  /** Gives the numbers of the others that had to be loaded again. */
  async unload(session: number, script: number): Promise<number[]> {
    return parseAgain(await this.#request('unload', { session, script }));
  }

  /** Runs what the user writes, in a script or in Forja's own (`OWN_SCRIPT`), until `signal`. */
  async run(session: number, script: number, source: string, signal: AbortSignal): Promise<FridaAnswer> {
    return parseAnswer(await this.#wait('run', { session, script, source }, signal));
  }

  /** Calls one of the `functions` of a script, until `signal`. */
  async call(
    session: number,
    script: number,
    name: string,
    args: readonly unknown[],
    signal: AbortSignal,
  ): Promise<FridaAnswer> {
    return parseAnswer(await this.#wait('call', { session, script, name, args }, signal));
  }

  /** What a script has in `rpc.exports` now. */
  async functions(session: number, script: number, signal?: AbortSignal): Promise<string[]> {
    return parseNames(await this.#request('functions', { session, script }, signal));
  }

  /** The names that begin by `start` in what `path` leads to; all there are, if it is empty. */
  async names(
    session: number,
    script: number,
    path: readonly string[],
    start: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    return parseNames(await this.#request('names', { session, script, path, start }, signal));
  }

  /** Sends a message to the `recv()` of a script. */
  async post(session: number, script: number, message: unknown): Promise<void> {
    await this.#request('post', { session, script, message });
  }

  /** One given up may have joined the app all the same, just before: it is left. */
  async #join(
    method: string,
    session: number,
    params: object,
    signal?: AbortSignal,
    timeoutMs?: number | null,
  ): Promise<unknown> {
    try {
      return await this.#request(method, params, signal, timeoutMs);
    } catch (e) {
      void this.detach(session).catch(() => undefined);
      throw e;
    }
  }

  /** For as long as the app takes: it is the user who gives it up. */
  #wait(method: string, params: object, signal: AbortSignal): Promise<unknown> {
    return this.#request(method, params, signal, null);
  }

  #request(
    method: string,
    params: object,
    signal?: AbortSignal,
    timeoutMs: number | null = this.#options.requestTimeoutMs,
  ): Promise<unknown> {
    const run = this.#run;
    if (!run || this.#status.state !== 'ready') {
      return Promise.reject(new FridaError('not-ready', `Frida is not ready (${this.#status.state}).`));
    }
    return this.#send(run, method, params, timeoutMs, signal);
  }

  /** One that takes too long, or that nobody waits for any more, is also given up in the bridge. */
  #send(
    run: Run,
    method: string,
    params: object,
    timeoutMs: number | null,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (signal?.aborted) return Promise.reject(new FridaError('cancelled', 'Cancelled.'));
    const id = this.#nextRequest++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const giveUp = (error: FridaError) => {
      run.pending.delete(id);
      write(run, { id: this.#nextRequest++, method: 'cancel', params: { request: id } });
      reject(error);
    };
    const onAbort = () => {
      giveUp(new FridaError('cancelled', 'Cancelled.'));
    };
    const timer =
      timeoutMs === null
        ? undefined
        : setTimeout(() => {
            const seconds = Math.round(timeoutMs / 1000);
            giveUp(new FridaError('timed-out', `Frida did not answer in ${seconds} s.`));
          }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    run.pending.set(id, { resolve, reject });
    write(run, { id, method, params });
    return promise.finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
  }

  /** After what is ending: asked to start while it stops, it starts again. */
  async #startAfter(ended: Promise<unknown>): Promise<FridaStatus> {
    const stops = this.#stops;
    await ended;
    return stops === this.#stops ? this.#start() : this.#status;
  }

  async #start(): Promise<FridaStatus> {
    this.#publish({ state: 'starting' });
    let child: ChildProcessWithoutNullStreams;
    try {
      const command = this.#resolveCommand();
      // It throws for what is not even a command; one that cannot run is said by 'error'.
      child = spawn(command.command, [...command.args], { stdio: 'pipe', env: command.env });
    } catch (e) {
      const reason = e instanceof FridaUnavailableError ? e.reason : 'broken';
      return this.#publish({ state: 'unavailable', reason, message: messageOf(e) });
    }
    // Attached now, not once it has started: nothing it says is lost, and stopping can reach it.
    const run = this.#attachTo(child);
    try {
      const info = parseInfo(await this.#send(run, 'hello', {}, this.#options.startTimeoutMs));
      if (run.exitStatus) throw new Error('stopped');
      if (!(Number.parseInt(info.frida, 10) >= MIN_FRIDA)) {
        return await this.#end(run, {
          state: 'unavailable',
          reason: 'old',
          message: `Frida ${info.frida} is installed, and Forja needs ${MIN_FRIDA} or later.`,
        });
      }
      return this.#publish({ state: 'ready', info });
    } catch (e) {
      if (run.exitStatus) {
        await run.exited;
        return this.#status;
      }
      const last = run.stderrTail.findLast((line) => line.trim() !== '');
      const why = e instanceof FridaError && e.code === 'ended' && last ? last.trim() : messageOf(e);
      const missing = e instanceof FridaError && e.code === 'no-frida' && e.message.startsWith('ModuleNotFound');
      return this.#end(run, {
        state: 'unavailable',
        reason: missing ? 'missing' : 'broken',
        message: `Frida did not start: ${why}`,
      });
    }
  }

  /** Closing its stdin is what tells the bridge to end. Resolves once it has. */
  async #end(run: Run, status: FridaStatus): Promise<FridaStatus> {
    run.exitStatus = status;
    run.child.stdin.end();
    if (!(await settlesWithin(run.exited, this.#options.stopTimeoutMs))) {
      run.child.kill('SIGKILL');
      await run.exited;
    }
    // It was gone before it was asked to end: nobody has said it.
    if (this.#status !== status && !this.#run) this.#publish(status);
    return this.#status;
  }

  #attachTo(child: ChildProcessWithoutNullStreams): Run {
    const { promise: exited, resolve: markExited } = Promise.withResolvers<undefined>();
    const run: Run = { child, pending: new Map(), stderrTail: [], exited, exitStatus: undefined };
    this.#run = run;

    const log = (raw: string) => {
      const line = printable(raw);
      run.stderrTail.push(line);
      if (run.stderrTail.length > STDERR_TAIL) run.stderrTail.shift();
      this.#options.onLog?.(line);
    };
    // Without a listener Node would throw it, here and in any later kill().
    child.on('error', (e) => {
      log(e.message);
    });
    createInterface({ input: child.stderr }).on('line', log);
    child.stdin.on('error', () => undefined); // EPIPE when it is already gone
    child.stdout.on(
      'data',
      lineSplitter(
        MAX_LINE,
        (line) => {
          this.#read(run, line);
        },
        () => {
          this.#emit({ kind: 'dropped', count: 1 });
        },
      ),
    );

    // 'close', not 'exit': stderr has been read, and it also comes when it could not be launched.
    child.once('close', (exitCode, signal) => {
      if (this.#run === run) this.#run = undefined;
      const wasReady = this.#status.state === 'ready';
      for (const { reject } of run.pending.values()) {
        reject(new FridaError('ended', 'The Frida process has ended.'));
      }
      run.pending.clear();
      if (run.exitStatus) this.#publish(run.exitStatus);
      // While starting, `#start` says it: it has the reason.
      else if (wasReady) {
        this.#publish({ state: 'crashed', exitCode, signal, stderrTail: [...run.stderrTail] });
      }
      markExited(undefined);
    });
    return run;
  }

  /** An answer or an event. What is neither is left out: it never takes the rest down. */
  #read(run: Run, line: string): void {
    try {
      const said = JSON.parse(line) as Readonly<Record<string, unknown>> | null;
      if (typeof said !== 'object' || said === null) throw new Error('not an object');
      if ('event' in said) {
        if (said.event === 'full') this.#renew(run);
        else this.#emit(parseEvent(said.event, said.params));
        return;
      }
      const pending = typeof said.id === 'number' ? run.pending.get(said.id) : undefined;
      if (!pending) return; // nobody waits for it any more
      run.pending.delete(said.id as number);
      if ('error' in said) pending.reject(errorOf(said.error));
      else pending.resolve(said.result);
    } catch (e) {
      this.#options.onLog?.(`left out what the Frida bridge said: ${printable(messageOf(e))}`);
    }
  }

  #emit(event: FridaEvent): void {
    for (const listener of this.#eventListeners) listener(event);
  }

  #publish(status: FridaStatus): FridaStatus {
    this.#status = status;
    for (const listener of this.#statusListeners) listener(status);
    return status;
  }
}

function write(run: Run, message: object): void {
  if (run.child.stdin.writable) run.child.stdin.write(`${JSON.stringify(message)}\n`);
}

function errorOf(value: unknown): FridaError {
  const said = (typeof value === 'object' ? value : null) as Readonly<Record<string, unknown>> | null;
  return new FridaError(
    typeof said?.code === 'string' ? said.code : 'failed',
    typeof said?.message === 'string' ? said.message : 'Frida failed, and did not say why.',
    Number.isSafeInteger(said?.line) ? (said?.line as number) : null,
  );
}
