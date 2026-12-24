import { basename } from 'node:path';
import type { EngineStatus } from '@shared/engine-status';
import type { OpenFailure, ProjectState } from '@shared/project';
import {
  ErrorCodes,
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
  request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R>;
  onProgress(listener: (p: ProgressParams) => void): () => void;
  onStatus(listener: (s: EngineStatus) => void): () => void;
}

export interface ProjectControllerDeps {
  readonly engine: ProjectEngine;
  readonly checkFile: (path: string) => Promise<FileCheck>;
  readonly remember: (entry: RecentEntry) => void;
  readonly now?: () => number;
}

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

  onState(listener: (s: ProjectState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** A file that did not open: said where the user is, and an open project stays open. */
  refuse(name: string, message: string): void {
    const failure: OpenFailure = { name, reason: 'unreadable', message };
    const state = this.#state;
    if (state.kind === 'open') this.#set({ ...state, failure });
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
    this.#set({
      kind: 'opening',
      path,
      name: check.name,
      phase: null,
      startedAt: this.#now(),
      cancelling: false,
    });

    await this.#restarting;
    const status = await this.#deps.engine.start();
    // Cancelled while the engine was starting: cancel() restarts it and shows the welcome
    // screen, with no failure (the start it cut short reports 'stopped').
    if (this.#stale(attempt)) return;
    if (status.state !== 'ready') {
      this.#finish(attempt, {
        kind: 'none',
        failure: {
          name: check.name,
          reason: 'engineStopped',
          message: 'The engine is not running. Restart it and open the file again.',
        },
      });
      return;
    }

    let result: OpenProjectResult;
    try {
      const params: OpenProjectParams = { path, progressToken: attempt.token };
      result = await this.#deps.engine.request<OpenProjectResult>(
        Methods.projectOpen,
        params,
        attempt.abort.signal,
      );
    } catch (e) {
      // A cancelled attempt ends in cancel(); a replaced one is no longer shown.
      if (!this.#stale(attempt)) {
        this.#finish(attempt, { kind: 'none', failure: describeOpenError(e, check.name) });
      }
      return;
    }
    // An answer that beat the cancel to the engine still dies with the restart cancel() makes.
    if (this.#stale(attempt)) return;
    this.#finish(attempt, { kind: 'open', path, project: result.project, roots: result.roots });
    this.#deps.remember({
      path: rememberAs ?? path,
      name: rememberAs === undefined ? result.project.name : basename(rememberAs),
      sizeBytes: result.project.sizeBytes,
      classCount: result.project.classCount,
      openedAt: this.#now(),
    });
  }

  /**
   * Cancels the open in progress. jadx cannot interrupt its load, so the engine is restarted
   * (spike S1-03): that also closes any previous project, and the welcome screen comes back.
   * Once the answer has arrived there is nothing to cancel: the project is open.
   */
  async cancel(): Promise<void> {
    const attempt = this.#attempt;
    const state = this.#state;
    if (!attempt || state.kind !== 'opening' || attempt.cancelled) return;
    attempt.cancelled = true;
    attempt.abort.abort();
    this.#set({ ...state, cancelling: true });
    const restarting = this.#deps.engine.restart();
    this.#restarting = restarting;
    try {
      await restarting;
    } finally {
      if (this.#restarting === restarting) this.#restarting = undefined;
    }
    if (this.#attempt === attempt) this.#finish(attempt, { kind: 'none' });
  }

  #onProgress(p: ProgressParams): void {
    const state = this.#state;
    if (state.kind !== 'opening' || p.token !== this.#attempt?.token) return;
    const phase = p.value.message;
    if (p.value.kind === 'report' && phase !== undefined && PHASES.has(phase)) {
      this.#set({ ...state, phase: phase as OpenPhaseCode });
    }
  }

  #onEngineStatus(s: EngineStatus): void {
    // A project lives in the engine process: when the process goes, so does the project.
    const state = this.#state;
    if (s.state !== 'ready' && state.kind === 'open') {
      const name = state.project.name;
      this.#set({
        kind: 'none',
        failure: {
          name,
          reason: 'engineStopped',
          message: `The engine stopped and ${name} was closed. Open it again once the engine is back.`,
        },
      });
    }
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
