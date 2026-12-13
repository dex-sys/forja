import type { ProjectState } from '@shared/project';
import { Methods, type ClassCodeResult, type ProjectSummary } from '@shared/protocol';
import type { TreeEngine } from './tree-service';

/**
 * Decompiled code of the open project, for the renderer. Like the tree, it answers for the
 * project that was open when asked: `null` if another one opened meanwhile.
 *
 * A request is never cancelled: jadx cannot stop a class halfway, and the engine keeps what it
 * decompiled in its cache, so a class the user left is quick if they come back to it.
 */
export class CodeService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  /** The code of the top-level class that holds `classId`; `null` if the project changed. */
  async classCode(classId: string): Promise<ClassCodeResult | null> {
    const project = this.#openProject();
    const result = await this.#engine.request<ClassCodeResult>(Methods.classCode, { classId });
    return this.#stillOpen(project) ? result : null;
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
