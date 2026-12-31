import { basename } from 'node:path';
import type { EngineStatus } from '@shared/engine-status';
import { ENGINE_STOPPED, type EngineStop, type OpenFailure, type ProjectState } from '@shared/project';
import {
  ErrorCodes,
  type JadxOptions,
  Methods,
  OpenPhase,
  type OpenPhaseCode,
  type OpenProjectParams,
  type OpenProjectResult,
  type ProgressParams,
} from '@shared/protocol';
import type { FileCheck } from './open-file';
import type { RecentEntry } from './recents';

/** The parts of EngineProcess the controller uses. */
export interface ProjectEngine {
  start(): Promise<EngineStatus>;
  restart(): Promise<EngineStatus>;
  stop(): Promise<void>;
  request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R>;
  onProgress(listener: (p: ProgressParams) => void): () => void;
  onStatus(listener: (s: EngineStatus) => void): () => void;
}

export interface ProjectControllerDeps {
  readonly engine: ProjectEngine;
  readonly checkFile: (path: string) => Promise<FileCheck>;
  readonly remember: (entry: RecentEntry) => void;
  readonly now?: () => number;
  /** The heap the engine was started with, to say when it ran out of it. */
  readonly heapMb?: () => number | null;
  /** Whether the engine that is running was started with other settings than those of now (S3-07). */
  readonly engineOutdated?: () => boolean;
  /** What the user has chosen of jadx, for the next open (S3-07). */
  readonly jadxOptions?: () => JadxOptions;
  /** Where the engine keeps the code searched, now; undefined for nowhere (S3-08). */
  readonly cacheDir?: () => string | undefined;
}

/** A crash this soon after a restart counts with the one before it. */
export const CRASH_LOOP_MS = 60_000;

type OpenState = Extract<ProjectState, { kind: 'open' }>;

interface Attempt {
  readonly token: string;
  readonly abort: AbortController;
  cancelled: boolean;
}

const PHASES = new Set<string>(Object.values(OpenPhase));
/** Codes the engine itself answers with; any other failure means the engine went away. */
const ENGINE_CODES = new Set<number>(Object.values(ErrorCodes));

function errorCode(e: unknown): number | undefined {
  if (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'number') {
    return e.code;
  }
  return undefined;
}

/** What a failed `project/open` means for the user. */
export function describeOpenError(e: unknown, name: string): OpenFailure {
  const code = errorCode(e);
  if (code === undefined || !ENGINE_CODES.has(code)) {
    return { name, reason: 'engineStopped', message: `The engine stopped while opening ${name}.` };
  }
  const message = e instanceof Error && e.message ? e.message : `Forja cannot open ${name}.`;
  return { name, reason: code === ErrorCodes.InputUnreadable ? 'unreadable' : 'engine', message };
}

/**
 * Opens files in the engine and keeps the resulting state (one project at a time). The main
 * process owns it, so the dialog, a drop, a recent file and the command line all go the same
 * way, and the renderer only displays the state.
 */
export class ProjectController {
  #state: ProjectState = { kind: 'none' };
  #attempt: Attempt | undefined;
  /** The restart of a cancel, which a new open waits for. */
  #restarting: Promise<unknown> | undefined;
  #next = 1;
  #crashes = 0;
  #refusals = 0;
  /** The heap the engine had when it ran out of it, since the last open began. */
  #ranOutMb: number | undefined;
  /** The last restart of the open project: when it was asked for, or when it was back. */
  #restartedAt: number | undefined;
  readonly #listeners = new Set<(s: ProjectState) => void>();
  readonly #deps: ProjectControllerDeps;
  readonly #now: () => number;

  constructor(deps: ProjectControllerDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
    deps.engine.onProgress((p) => {
      this.#onProgress(p);
    });
    deps.engine.onStatus((s) => {
      this.#onEngineStatus(s);
    });
  }

  get state(): ProjectState {
    return this.#state;
  }

  /**
   * The engine as the open project's services use it: while it is stopped or reopening, every
   * request fails saying so, also those it had when it died.
   */
  readonly projectEngine = {
    request: async <R>(method: string, params?: object, signal?: AbortSignal): Promise<R> => {
      if (this.#down()) throw new Error(ENGINE_STOPPED);
      try {
        return await this.#deps.engine.request<R>(method, params, signal);
      } catch (e) {
        if (this.#down()) throw new Error(ENGINE_STOPPED, { cause: e });
        throw e;
      }
    },
    onProgress: (listener: (p: ProgressParams) => void) => this.#deps.engine.onProgress(listener),
  };

  onState(listener: (s: ProjectState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** A file that did not open: said where the user is, and an open project stays open. */
  refuse(name: string, message: string): void {
    const failure: OpenFailure = { name, reason: 'unreadable', message };
    const state = this.#state;
    if (state.kind === 'open') this.#set({ ...state, failure, refusal: ++this.#refusals });
    else if (state.kind === 'none') this.#set({ kind: 'none', failure });
    // While another file is opening, that open goes on and this one is dropped.
  }

  /**
   * Opens `path` (absolute), replacing the open project. Never rejects. `rememberAs`: the file the
   * user opened, if it was not `path` itself (a project, S3-02).
   */
  async open(path: string, rememberAs?: string): Promise<void> {
    const check = await this.#deps.checkFile(path);
    if (!check.ok) {
      // Refused before reaching the engine: an open project stays open.
      this.refuse(check.name, check.message);
      return;
    }

    // The engine cancels a pending open when a new one arrives; the old answer is ignored.
    this.#attempt?.abort.abort();
    const attempt: Attempt = {
      token: `open-${String(this.#next++)}`,
      abort: new AbortController(),
      cancelled: false,
    };
    this.#attempt = attempt;
    this.#crashes = 0;
    this.#ranOutMb = undefined;
    this.#restartedAt = undefined;
    this.#set({
      kind: 'opening',
      path,
      name: check.name,
      phase: null,
      whole: null,
      startedAt: this.#now(),
      cancelling: false,
    });

    await this.#openIn(attempt, path, check.name, rememberAs);
  }

  /** The open itself; in a new engine if the one there is does not let go of the APK before. */
  async #openIn(
    attempt: Attempt,
    path: string,
    name: string,
    rememberAs: string | undefined,
    again = false,
  ): Promise<void> {
    await this.#engineOfNow(attempt);
    if (this.#stale(attempt)) return;
    const status = await this.#deps.engine.start();
    // Cancelled while the engine was starting: cancel() restarts it and shows the welcome
    // screen, with no failure (the start it cut short reports 'stopped').
    if (this.#stale(attempt)) return;
    if (status.state !== 'ready') {
      this.#finish(attempt, {
        kind: 'none',
        failure: {
          name,
          reason: 'engineStopped',
          message: 'The engine is not running. Restart it and open the file again.',
        },
      });
      return;
    }

    let result: OpenProjectResult;
    const options = this.#deps.jadxOptions?.();
    const cacheDir = this.#deps.cacheDir?.();
    try {
      const params: OpenProjectParams = {
        path,
        progressToken: attempt.token,
        ...(options && { options }),
        ...(cacheDir !== undefined && { cacheDir }),
      };
      result = await this.#deps.engine.request<OpenProjectResult>(
        Methods.projectOpen,
        params,
        attempt.abort.signal,
      );
    } catch (e) {
      // A cancelled attempt ends in cancel(); a replaced one is no longer shown.
      if (this.#stale(attempt)) return;
      // A class of the APK before is still being decompiled, and jadx cannot stop it (#195).
      if (!again && errorCode(e) === ErrorCodes.ProjectBusy) {
        await this.#whileRestarting(this.#deps.engine.restart());
        if (!this.#stale(attempt)) await this.#openIn(attempt, path, name, rememberAs, true);
        return;
      }
      const failure = describeOpenError(e, name);
      this.#finish(attempt, { kind: 'none', failure: this.#withMemory(failure) });
      return;
    }
    // An answer that beat the cancel to the engine still dies with the restart cancel() makes.
    if (this.#stale(attempt)) return;
    this.#finish(attempt, {
      kind: 'open',
      path,
      project: result.project,
      roots: result.roots,
      ...(options && { options }),
      engine: 'ready',
      life: 0,
    });
    this.#deps.remember({
      path: rememberAs ?? path,
      name: rememberAs === undefined ? result.project.name : basename(rememberAs),
      sizeBytes: result.project.sizeBytes,
      classCount: result.project.classCount,
      openedAt: this.#now(),
    });
  }

  /**
   * Starts the engine again and opens the project on screen in it, keeping it on screen (S3-11).
   * Never rejects. `sameFile` is asked first: whether the APK is still the one that was opened.
   * False if it is not: the project stays stopped, for the caller to open what there is.
   * `beforeReady` gives the new engine what the old one had, before the window can ask it (S3-01).
   */
  async recover(
    sameFile: () => Promise<boolean> = () => Promise.resolve(true),
    beforeReady?: (request: ProjectEngine['request']) => Promise<void>,
  ): Promise<boolean> {
    const before = this.#state;
    if (before.kind !== 'open' || before.engine !== 'stopped') return true;
    const attempt: Attempt = {
      token: `open-${String(this.#next++)}`,
      abort: new AbortController(),
      cancelled: false,
    };
    this.#attempt = attempt;
    this.#restartedAt = this.#now();
    // Without why the last try failed.
    const { exit, crashes = 0, outOfMemoryMb } = before.stop ?? {};
    const stop: EngineStop = {
      crashes,
      ...(exit && { exit }),
      ...(outOfMemoryMb !== undefined && { outOfMemoryMb }),
    };
    this.#set({
      ...before,
      stop,
      engine: 'reopening',
      reopening: { phase: null, startedAt: this.#now() },
      failure: undefined,
    });
    if (!(await sameFile())) {
      if (this.#stale(attempt)) return true;
      this.#giveUp(attempt);
      return false;
    }
    // One that an earlier try left running may have the memory of then.
    await this.#engineOfNow(attempt);
    if (this.#stale(attempt)) return true;
    const status = await this.#deps.engine.start();
    if (this.#stale(attempt)) return true;
    if (status.state !== 'ready') {
      this.#giveUp(attempt, 'message' in status ? status.message : 'The engine did not start.');
      return true;
    }
    let result: OpenProjectResult;
    const cacheDir = this.#deps.cacheDir?.();
    try {
      // Not those of now: the code on screen stays, and its places are of that code.
      const params: OpenProjectParams = {
        path: before.path,
        progressToken: attempt.token,
        ...(before.options && { options: before.options }),
        ...(cacheDir !== undefined && { cacheDir }),
      };
      result = await this.#deps.engine.request<OpenProjectResult>(
        Methods.projectOpen,
        params,
        attempt.abort.signal,
      );
    } catch (e) {
      if (!this.#stale(attempt)) {
        this.#giveUp(attempt, describeOpenError(e, before.project.name).message);
      }
      return true;
    }
    if (this.#stale(attempt)) return true;
    // Written over since it was checked: the next restart finds out.
    if (result.project.sha256 !== before.project.sha256) {
      this.#giveUp(attempt, `${before.project.name} changed while it was being reopened.`);
      return true;
    }
    if (beforeReady) {
      await beforeReady((method, params) => this.#deps.engine.request(method, params));
      if (this.#stale(attempt)) return true;
    }
    this.#restartedAt = this.#now();
    const now = this.#state as OpenState;
    this.#finish(attempt, {
      kind: 'open',
      path: before.path,
      // A new object: what was asked of the engine before is not taken for an answer of this one.
      project: result.project,
      roots: result.roots,
      ...(before.options && { options: before.options }),
      engine: 'ready',
      life: before.life + 1,
      ...(now.failure && { failure: now.failure, refusal: now.refusal }),
    });
    return true;
  }

  /**
   * Waits for a restart, and stops an engine with the memory of before. Only as an APK opens: one
   * with an APK on screen is never stopped by a change in Settings (S3-07).
   */
  async #engineOfNow(attempt: Attempt): Promise<void> {
    await this.#restarting;
    if (!this.#stale(attempt) && this.#deps.engineOutdated?.()) {
      await this.#whileRestarting(this.#deps.engine.stop());
    }
  }

  /** An open that ended the engine for lack of memory says so: Settings can give it more. */
  #withMemory(failure: OpenFailure): OpenFailure {
    if (failure.reason !== 'engineStopped' || this.#ranOutMb === undefined) return failure;
    const message = `The engine ran out of memory (${String(this.#ranOutMb)} MB) while opening ${failure.name}. You can give it more in Settings.`;
    return { ...failure, message };
  }

  /** The reopening ended without the project: it stays on screen, stopped. */
  #giveUp(attempt: Attempt, problem?: string): void {
    const state = this.#state;
    if (state.kind !== 'open') return;
    const stop: EngineStop = {
      ...(state.stop ?? { crashes: this.#crashes }),
      ...(problem !== undefined && { problem }),
    };
    this.#finish(attempt, { ...state, engine: 'stopped', stop, reopening: undefined });
  }

  /**
   * Cancels the open in progress. jadx cannot interrupt its load, so the engine is restarted
   * (spike S1-03): that also closes any previous project, and the welcome screen comes back.
   * Once the answer has arrived there is nothing to cancel: the project is open.
   */
  async cancel(): Promise<void> {
    const attempt = this.#attempt;
    const state = this.#state;
    if (!attempt || attempt.cancelled) return;
    if (state.kind === 'open' && state.engine === 'reopening') {
      attempt.cancelled = true;
      attempt.abort.abort();
      this.#attempt = undefined;
      // By the user, not a crash: the project stays as it was before "Restart engine".
      this.#set({ ...state, engine: 'stopped', stop: { crashes: 0 }, reopening: undefined });
      await this.#whileRestarting(this.#deps.engine.stop());
      return;
    }
    if (state.kind !== 'opening') return;
    attempt.cancelled = true;
    attempt.abort.abort();
    this.#set({ ...state, cancelling: true });
    await this.#whileRestarting(this.#deps.engine.restart());
    if (this.#attempt === attempt) this.#finish(attempt, { kind: 'none' });
  }

  async #whileRestarting(restarting: Promise<unknown>): Promise<void> {
    this.#restarting = restarting;
    try {
      await restarting;
    } finally {
      if (this.#restarting === restarting) this.#restarting = undefined;
    }
  }

  #onProgress(p: ProgressParams): void {
    const state = this.#state;
    if (p.token !== this.#attempt?.token) return;
    if (p.value.kind !== 'report') return;
    const { percentage } = p.value;
    const phase = p.value.message;
    const known = phase !== undefined && PHASES.has(phase);
    if (state.kind === 'opening') {
      if (!known && percentage === undefined) return;
      this.#set({
        ...state,
        ...(known && { phase: phase as OpenPhaseCode }),
        ...(percentage !== undefined && { whole: percentage / 100 }),
      });
    } else if (known && state.kind === 'open' && state.reopening) {
      this.#set({ ...state, reopening: { ...state.reopening, phase: phase as OpenPhaseCode } });
    }
  }

  #onEngineStatus(s: EngineStatus): void {
    // The project stays on screen when its engine goes (S3-11). While reopening, the engine
    // starting is not it going: only a crash is.
    const state = this.#state;
    const ranOut =
      s.state === 'crashed' &&
      s.stderrTail.some((line) => line.includes('java.lang.OutOfMemoryError'));
    if (ranOut) this.#ranOutMb = this.#deps.heapMb?.() ?? undefined;
    // The request fails before the process has ended and said why.
    if (ranOut && state.kind === 'none' && state.failure && !this.#attempt) {
      this.#set({ kind: 'none', failure: this.#withMemory(state.failure) });
      return;
    }
    if (s.state === 'ready' || state.kind !== 'open' || state.engine === 'stopped') return;
    if (state.engine === 'reopening') {
      if (s.state !== 'crashed') return;
      if (this.#attempt) {
        this.#attempt.cancelled = true;
        this.#attempt = undefined;
      }
    }
    let exit: EngineStop['exit'];
    let outOfMemoryMb: number | undefined;
    if (s.state === 'crashed') {
      const soon =
        this.#restartedAt !== undefined && this.#now() - this.#restartedAt < CRASH_LOOP_MS;
      this.#crashes = soon ? this.#crashes + 1 : 1;
      exit = { exitCode: s.exitCode, signal: s.signal };
      if (ranOut) outOfMemoryMb = this.#ranOutMb;
    }
    this.#set({
      ...state,
      engine: 'stopped',
      reopening: undefined,
      stop: {
        crashes: this.#crashes,
        ...(exit && { exit }),
        ...(outOfMemoryMb !== undefined && { outOfMemoryMb }),
      },
    });
  }

  #down(): boolean {
    return this.#state.kind === 'open' && this.#state.engine !== 'ready';
  }

  /**
   * Replaced by a newer open, or cancelled. A method on purpose: cancel() changes the attempt
   * while open() awaits, which flow analysis would not see in an inline check.
   */
  #stale(attempt: Attempt): boolean {
    return this.#attempt !== attempt || attempt.cancelled;
  }

  #finish(attempt: Attempt, state: ProjectState): void {
    if (this.#attempt === attempt) this.#attempt = undefined;
    this.#set(state);
  }

  #set(state: ProjectState): void {
    this.#state = state;
    for (const l of this.#listeners) l(state);
  }
}
