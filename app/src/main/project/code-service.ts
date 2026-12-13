import type { ProjectState } from '@shared/project';
import { Methods, type ClassCodeResult, type ProjectSummary } from '@shared/protocol';
import { isCancelled, type TreeEngine } from './tree-service';

/**
 * Decompiled code of the open project, for the renderer. Like the tree, it answers for the
 * project that was open when asked: `null` if another one opened meanwhile.
 *
 * Only the class on screen matters, so a new request cancels the previous one, which answers
 * `null`. A cancelled decompile that has not started never runs; one already running finishes
 * (jadx cannot stop a class halfway) and stays in the engine's cache, so a class the user left is
 * quick if they come back to it.
 */
export class CodeService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  #current: AbortController | undefined;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  /** The code of the top-level class that holds `classId`; `null` if the project changed. */
  async classCode(classId: string): Promise<ClassCodeResult | null> {
    const project = this.#openProject();
    this.#current?.abort();
    const abort = new AbortController();
    this.#current = abort;
    try {
      const result = await this.#engine.request<ClassCodeResult>(
        Methods.classCode,
        { classId },
        abort.signal,
      );
      return abort.signal.aborted || !this.#stillOpen(project) ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      throw e;
    } finally {
      if (this.#current === abort) this.#current = undefined;
    }
  }

  #openProject(): ProjectSummary {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    return state.project;
  }

  #stillOpen(project: ProjectSummary): boolean {
    const state = this.#state();
    return state.kind === 'open' && state.project === project;
  }
}
