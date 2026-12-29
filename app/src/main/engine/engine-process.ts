import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { setPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  CancellationTokenSource,
  createMessageConnection,
  ResponseError,
  StreamMessageReader,
  StreamMessageWriter,
  type MessageConnection,
} from 'vscode-jsonrpc/node';
import type { EngineStatus } from '@shared/engine-status';
import {
  ErrorCodes,
  formatProtocolVersion,
  isCompatible,
  Methods,
  parseProtocolVersion,
  PROTOCOL_VERSION,
  type ClientInfo,
  type InitializeParams,
  type InitializeResult,
  type ProgressParams,
} from '@shared/protocol';

/** How to launch the engine process. */
export interface EngineCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
  /** Deleted, with all it has, once the process ends. */
  readonly tempDir?: string;
}

/**
 * A folder only this user can read, for what one run of the engine writes: jadx leaves its own
 * behind when it does not end by itself (#200). Undefined if there is no room for one: the engine
 * then uses the system's, and says what it cannot write.
 */
export function newTempDir(): string | undefined {
  try {
    return mkdtempSync(join(tmpdir(), 'forja-engine-'));
  } catch {
    return undefined;
  }
}

/** What cannot be deleted stays: the engine has ended all the same. */
async function discard(tempDir: string | undefined): Promise<void> {
  if (tempDir !== undefined) await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
}

export interface EngineProcessOptions {
  readonly client: ClientInfo;
  /** How long the engine has to answer `initialize`. */
  readonly initializeTimeoutMs?: number;
  /** How long a graceful `shutdown` + `exit` may take before the process is killed. */
  readonly shutdownTimeoutMs?: number;
  /** Lines of engine stderr kept to explain a crash. */
  readonly stderrTailLines?: number;
  /** Receives every engine stderr line (the engine logs there, ADR-0001). */
  readonly onLog?: (line: string) => void;
}

/** Thrown by a command resolver when the engine cannot be located. */
export class EngineUnavailableError extends Error {}

/** Oldest Java that runs the engine (it is compiled for release 25). */
export const MIN_JAVA = 25;

/**
 * How far the engine steps back (its `nice`): decompiling takes every core, and the window has to
 * draw meanwhile (RNF-01). With nobody else asking for the CPU, it runs as fast as ever.
 */
export const ENGINE_NICE = 10;

interface Run {
  readonly child: ChildProcessWithoutNullStreams;
  readonly connection: MessageConnection;
  readonly stderrTail: string[];
  /** The process ended; its folder may still be there (`#discarding`). */
  readonly exited: Promise<void>;
  /** `initialize` succeeded: an exit from now on is a crash, before it a failed start. */
  ready: boolean;
  /** Status to publish when the process exits; `undefined` means it crashed. */
  exitStatus: EngineStatus | null | undefined;
}

type Listener<T> = (value: T) => void;

/**
 * Owns the engine child process: starts it, negotiates the protocol, detects crashes and
 * restarts it. Lives in the Electron main process (ADR-0001).
 */
export class EngineProcess {
  #status: EngineStatus = { state: 'stopped' };
  #run: Run | undefined;
  #starting: Promise<EngineStatus> | undefined;
  #startAbort: AbortController | undefined;
  /** The folder of the last run being deleted, also once it has crashed: quitting waits for it. */
  #discarding: Promise<void> = Promise.resolve();
  readonly #statusListeners = new Set<Listener<EngineStatus>>();
  readonly #progressListeners = new Set<Listener<ProgressParams>>();
  readonly #resolveCommand: () => EngineCommand;
  readonly #options: Required<Omit<EngineProcessOptions, 'onLog'>> &
    Pick<EngineProcessOptions, 'onLog'>;

  constructor(resolveCommand: () => EngineCommand, options: EngineProcessOptions) {
    this.#resolveCommand = resolveCommand;
    this.#options = {
      initializeTimeoutMs: 20_000,
      shutdownTimeoutMs: 3_000,
      stderrTailLines: 40,
      ...options,
    };
  }

  get status(): EngineStatus {
    return this.#status;
  }

  onStatus(listener: Listener<EngineStatus>): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  onProgress(listener: Listener<ProgressParams>): () => void {
    this.#progressListeners.add(listener);
    return () => this.#progressListeners.delete(listener);
  }

  /** Starts the engine if needed; resolves with the resulting status. */
  start(): Promise<EngineStatus> {
    if (this.#run && !this.#starting) return Promise.resolve(this.#status);
    if (!this.#starting) {
      const abort = new AbortController();
      this.#startAbort = abort;
      this.#starting = this.#start(abort.signal).finally(() => {
        this.#starting = undefined;
      });
    }
    return this.#starting;
  }

  /**
   * Graceful `shutdown` + `exit`; kills the process if it does not leave in time. A start in
   * progress is cut short instead of waiting for `initialize` (quitting must stay fast).
   */
  async stop(): Promise<void> {
    this.#startAbort?.abort();
    await this.#starting?.catch(() => undefined);
    const run = this.#run;
    if (!run) return this.#discarding;
    run.exitStatus = { state: 'stopped' };
    try {
      await timeout(
        run.connection.sendRequest(Methods.shutdown),
        this.#options.shutdownTimeoutMs,
        'shutdown',
      );
      await run.connection.sendNotification(Methods.exit);
    } catch {
      // Unresponsive or not initialized: it gets killed below.
    }
    if (!(await settlesWithin(run.exited, this.#options.shutdownTimeoutMs))) {
      run.child.kill('SIGKILL');
      await run.exited;
    }
    await this.#discarding;
  }

  async restart(): Promise<EngineStatus> {
    await this.stop();
    return this.start();
  }

  /**
   * Sends a request to the ready engine. Aborting `signal` sends `$/cancelRequest`; the
   * engine then answers with `RequestCancelled`.
   */
  request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R> {
    const run = this.#run;
    if (!run || this.#status.state !== 'ready') {
      return Promise.reject(new Error(`The engine is not ready (${this.#status.state}).`));
    }
    if (signal?.aborted) {
      // An 'abort' listener would never fire for a signal aborted already: do not send at all.
      return Promise.reject(
        new ResponseError(ErrorCodes.RequestCancelled, 'Request cancelled before it was sent.'),
      );
    }
    if (!signal) return run.connection.sendRequest<R>(method, params);
    const cancel = new CancellationTokenSource();
    const onAbort = () => {
      cancel.cancel();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    return run.connection.sendRequest<R>(method, params, cancel.token).finally(() => {
      signal.removeEventListener('abort', onAbort);
      cancel.dispose();
    });
  }

  async #start(abort: AbortSignal): Promise<EngineStatus> {
    this.#publish({ state: 'starting' });
    let command: EngineCommand;
    try {
      command = this.#resolveCommand();
    } catch (e) {
      return this.#publish({ state: 'unavailable', message: messageOf(e) });
    }

    const child = spawn(command.command, [...command.args], {
      stdio: 'pipe',
      env: command.env ?? process.env,
    });
    const spawnError = await new Promise<Error | undefined>((resolve) => {
      child.once('spawn', () => {
        resolve(undefined);
      });
      child.once('error', resolve);
    });
    if (spawnError) {
      await discard(command.tempDir);
      return this.#publish({
        state: 'unavailable',
        message: `Could not launch the engine with '${command.command}': ${spawnError.message}`,
      });
    }

    const run = this.#attach(child, command.tempDir);
    if (abort.aborted) return this.#abandon(run, { state: 'stopped' });
    const params: InitializeParams = {
      protocolVersion: formatProtocolVersion(PROTOCOL_VERSION),
      client: this.#options.client,
    };
    try {
      const result = await timeout(
        Promise.race([
          run.connection.sendRequest<InitializeResult>(Methods.initialize, params),
          rejectOnAbort(abort),
        ]),
        this.#options.initializeTimeoutMs,
        'initialize',
      );
      if (!isCompatible(PROTOCOL_VERSION, parseProtocolVersion(result.protocolVersion))) {
        throw new ResponseError(
          ErrorCodes.ProtocolMismatch,
          `Incompatible protocol: the app speaks ${params.protocolVersion} and the engine speaks ${result.protocolVersion}.`,
        );
      }
      run.ready = true;
      // Not before: with the machine busy, a JVM that steps back takes six times longer to start.
      if (child.pid !== undefined) stepBack(child.pid);
      return this.#publish({ state: 'ready', engine: result.engine });
    } catch (e) {
      if (isAborted(abort)) return this.#abandon(run, { state: 'stopped' });
      // If the process died while starting, its exit handler already published why.
      if (await settlesWithin(run.exited, 500)) return this.#status;
      return this.#abandon(
        run,
        e instanceof ResponseError && e.code === ErrorCodes.ProtocolMismatch
          ? { state: 'incompatible', message: e.message }
          : { state: 'unavailable', message: `The engine did not start: ${messageOf(e)}` },
      );
    }
  }

  /** Kills a run that will not be used and publishes `status` once it is gone. */
  async #abandon(run: Run, status: EngineStatus): Promise<EngineStatus> {
    run.exitStatus = null; // the exit handler must not publish anything
    run.child.kill('SIGKILL');
    await settlesWithin(run.exited, this.#options.shutdownTimeoutMs);
    return this.#publish(status);
  }

  #attach(child: ChildProcessWithoutNullStreams, tempDir: string | undefined): Run {
    const connection = createMessageConnection(
      new StreamMessageReader(child.stdout),
      new StreamMessageWriter(child.stdin),
    );
    const { promise: exited, resolve: markExited } = Promise.withResolvers<undefined>();
    const run: Run = {
      child,
      connection,
      stderrTail: [],
      exited,
      ready: false,
      exitStatus: undefined,
    };
    this.#run = run;

    // After the spawn check, 'error' can still come (e.g. kill() failing). Without a
    // listener Node would throw it and take the whole main process down.
    child.on('error', (e) => this.#options.onLog?.(`engine process error: ${e.message}`));

    createInterface({ input: child.stderr }).on('line', (raw) => {
      const line = printable(raw);
      run.stderrTail.push(line);
      if (run.stderrTail.length > this.#options.stderrTailLines) run.stderrTail.shift();
      this.#options.onLog?.(line);
    });
    child.stdin.on('error', () => undefined); // EPIPE when the engine is already gone
    connection.onNotification(Methods.progress, (p: ProgressParams) => {
      for (const l of this.#progressListeners) l(p);
    });
    connection.onError(() => undefined); // surfaced through the exit handler
    connection.listen();

    // 'close', not 'exit': it comes after stderr is drained, so the tail has the last words
    // (an OutOfMemoryError trace, for instance).
    child.once('close', (exitCode, signal) => {
      connection.dispose();
      if (this.#run === run) this.#run = undefined;
      if (run.exitStatus === undefined) {
        const stderrTail = [...run.stderrTail];
        this.#publish(
          run.ready
            ? { state: 'crashed', exitCode, signal, stderrTail }
            : { state: 'unavailable', message: startupFailure(exitCode, signal, stderrTail) },
        );
      } else if (run.exitStatus !== null) {
        this.#publish(run.exitStatus);
      }
      // `stop` waits for this too.
      this.#discarding = discard(tempDir);
      markExited(undefined);
    });
    return run;
  }

  #publish(status: EngineStatus): EngineStatus {
    this.#status = status;
    for (const l of this.#statusListeners) l(status);
    return status;
  }
}

/**
 * Lowers the priority of a process. In Linux it is each thread's: all of them step back, and those
 * they start later inherit it. A second round finds the ones started during the first.
 */
function stepBack(pid: number): void {
  for (let round = 0; round < 2; round++) {
    for (const id of threadsOf(pid)) {
      try {
        setPriority(id, ENGINE_NICE);
      } catch {
        // The thread is gone, or the system does not allow it: it works all the same.
      }
    }
  }
}

function threadsOf(pid: number): number[] {
  try {
    return readdirSync(`/proc/${pid}/task`).map(Number);
  } catch {
    return [pid]; // not Linux: the process has one priority
  }
}

/** With its control characters written out: names of the APK are in it, and it goes to a terminal. */
const printable = (line: string): string =>
  line.replace(/[^\P{Cc}\t]|[\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);

/** Explains an engine that died before answering `initialize`; restarting will not help. */
export function startupFailure(
  exitCode: number | null,
  signal: string | null,
  stderrTail: readonly string[],
): string {
  if (stderrTail.some((l) => l.includes('UnsupportedClassVersionError'))) {
    return `The Java found is too old: the engine needs Java ${MIN_JAVA} or newer. Point FORJA_JAVA or JAVA_HOME to a newer Java.`;
  }
  const how = signal !== null ? `terminated by ${signal}` : `exit code ${exitCode ?? '?'}`;
  const last = stderrTail.findLast((l) => l.trim() !== '');
  return `The engine exited while starting (${how}).${last ? ` Last message: ${last.trim()}` : ''}`;
}

/** Reads `aborted` through a call: TypeScript narrows the property across awaits otherwise. */
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(new Error('start aborted'));
      },
      { once: true },
    );
  });
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function timeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer to '${what}' after ${ms} ms`));
    }, ms);
  });
  return Promise.race([promise, expired]).finally(() => {
    clearTimeout(timer);
  });
}

async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  try {
    await timeout(promise, ms, 'wait');
    return true;
  } catch {
    return false;
  }
}
