import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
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

interface Run {
  readonly child: ChildProcessWithoutNullStreams;
  readonly connection: MessageConnection;
  readonly stderrTail: string[];
  readonly exited: Promise<void>;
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
    this.#starting ??= this.#start().finally(() => {
      this.#starting = undefined;
    });
    return this.#starting;
  }

  /** Graceful `shutdown` + `exit`; kills the process if it does not leave in time. */
  async stop(): Promise<void> {
    await this.#starting?.catch(() => undefined);
    const run = this.#run;
    if (!run) return;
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

  async #start(): Promise<EngineStatus> {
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
      return this.#publish({
        state: 'unavailable',
        message: `Could not launch the engine with '${command.command}': ${spawnError.message}`,
      });
    }

    const run = this.#attach(child);
    const params: InitializeParams = {
      protocolVersion: formatProtocolVersion(PROTOCOL_VERSION),
      client: this.#options.client,
    };
    try {
      const result = await timeout(
        run.connection.sendRequest<InitializeResult>(Methods.initialize, params),
        this.#options.initializeTimeoutMs,
        'initialize',
      );
      if (!isCompatible(PROTOCOL_VERSION, parseProtocolVersion(result.protocolVersion))) {
        throw new ResponseError(
          ErrorCodes.ProtocolMismatch,
          `Incompatible protocol: the app speaks ${params.protocolVersion} and the engine speaks ${result.protocolVersion}.`,
        );
      }
      return this.#publish({ state: 'ready', engine: result.engine });
    } catch (e) {
      // If the process died while starting, its exit handler already published 'crashed'.
      if (await settlesWithin(run.exited, 500)) return this.#status;
      const status: EngineStatus =
        e instanceof ResponseError && e.code === ErrorCodes.ProtocolMismatch
          ? { state: 'incompatible', message: e.message }
          : { state: 'unavailable', message: `The engine did not start: ${messageOf(e)}` };
      run.exitStatus = null; // keep the status published below
      run.child.kill('SIGKILL');
      return this.#publish(status);
    }
  }

  #attach(child: ChildProcessWithoutNullStreams): Run {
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
      exitStatus: undefined,
    };
    this.#run = run;

    createInterface({ input: child.stderr }).on('line', (line) => {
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

    child.once('exit', (exitCode, signal) => {
      connection.dispose();
      if (this.#run === run) this.#run = undefined;
      if (run.exitStatus === undefined) {
        this.#publish({ state: 'crashed', exitCode, signal, stderrTail: [...run.stderrTail] });
      } else if (run.exitStatus !== null) {
        this.#publish(run.exitStatus);
      }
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
