import type { ProjectState } from '@shared/project';
import {
  ErrorCodes,
  Methods,
  type ProjectSummary,
  type TreeChildrenResult,
  type TreeFilterResult,
  type TreeNode,
} from '@shared/protocol';
import { MAX_FILTER_QUERY, MAX_NODE_ID } from '@shared/tree';

/** The engine answered that the request was cancelled. */
export function isCancelled(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'code' in e && e.code === ErrorCodes.RequestCancelled;
}

/** What the tree needs from the engine. */
export interface TreeEngine {
  request<R>(method: string, params?: object, signal?: AbortSignal): Promise<R>;
}

/** `tree:children` takes one node id. */
export function parseNodeIdArgs(args: readonly unknown[]): [string] {
  const [id] = args;
  if (args.length !== 1 || typeof id !== 'string') throw new Error('Expected one node id');
  if (id.length === 0 || id.length > MAX_NODE_ID || id.includes('\0')) {
    throw new Error('Invalid node id');
  }
  return [id];
}

/** `tree:filter` takes one query, trimmed, of 1 to MAX_FILTER_QUERY characters. */
export function parseFilterArgs(args: readonly unknown[]): [string] {
  const [query] = args;
  if (args.length !== 1 || typeof query !== 'string') throw new Error('Expected one query');
  const trimmed = query.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_FILTER_QUERY || trimmed.includes('\0')) {
    throw new Error('Invalid query');
  }
  return [trimmed];
}

/**
 * The class tree of the open project, for the renderer. Answers for the project that was open
 * when asked: if another one opens meanwhile, the answer is `null`, never the other project's
 * nodes under the same ids.
 */
export class TreeService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  #filter: AbortController | undefined;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  /** Children of a node; `null` if the project changed meanwhile. */
  async children(nodeId: string): Promise<readonly TreeNode[] | null> {
    const project = this.#openProject();
    const result = await this.#engine.request<TreeChildrenResult>(Methods.treeChildren, {
      nodeId,
    });
    return this.#stillOpen(project) ? result.children : null;
  }

  /**
   * The tree pruned to the classes whose name matches. A new filter cancels the one still
   * running, which answers `null`: only the latest query matters. So does a filter the engine
   * cancelled itself (it is shutting down): there is nothing the user can do about it.
   */
  async filter(query: string): Promise<TreeFilterResult | null> {
    this.#filter?.abort();
    const abort = new AbortController();
    this.#filter = abort;
    try {
      const project = this.#openProject();
      const result = await this.#engine.request<TreeFilterResult>(
        Methods.treeFilter,
        { query, limit: null },
        abort.signal,
      );
      return abort.signal.aborted || !this.#stillOpen(project) ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      throw e;
    } finally {
      if (this.#filter === abort) this.#filter = undefined;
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
