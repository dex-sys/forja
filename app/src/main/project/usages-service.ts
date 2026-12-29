import type { UsagesSearch } from '@shared/code';
import type { ProjectState } from '@shared/project';
import {
  Methods,
  type ProjectSummary,
  type UsagesInResult,
  type UsagesResult,
} from '@shared/protocol';
import { MAX_NODE_ID } from '@shared/tree';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

/** `code:usages` takes the symbol and whether to search every class. */
export function parseUsagesArgs(args: readonly unknown[]): [string, boolean] {
  const [nodeId, everywhere] = args;
  if (args.length !== 2 || typeof everywhere !== 'boolean') {
    throw new Error('Expected a node id and whether to search everywhere');
  }
  return [parseNodeIdArgs([nodeId])[0], everywhere];
}

/** `code:usages-in` takes the search's number, the symbol and a class. */
export function parseUsagesInArgs(args: readonly unknown[]): [number, string, string] {
  const [search, nodeId, classId] = args;
  if (args.length !== 3 || typeof search !== 'number' || !Number.isSafeInteger(search)) {
    throw new Error('Expected a search number, a node id and a class id');
  }
  const [node] = parseNodeIdArgs([nodeId]);
  const [cls] = parseNodeIdArgs([classId]);
  if (cls.length > MAX_NODE_ID) throw new Error('Expected a class id');
  return [search, node, cls];
}

/**
 * Find usages (S2-04). One search at a time: starting one, or stopping, cancels everything the
 * previous one still has in the engine, and its classes answer `null` from then on. Each class is
 * its own request, so the panel fills in as they come and stops whenever the user wants.
 */
export class UsagesService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  #search = 0;
  #abort: AbortController | undefined;
  #project: ProjectSummary | undefined;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  /**
   * Starts a search for `nodeId`: its number and the classes to search (all of them with
   * `everywhere`); `null` if replaced.
   */
  async find(nodeId: string, everywhere = false): Promise<UsagesSearch | null> {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    this.stop();
    const search = this.#search;
    const abort = new AbortController();
    this.#abort = abort;
    this.#project = state.project;
    const answer = await this.#ask<UsagesResult>(Methods.nodeUsages, { nodeId, everywhere }, abort);
    return answer && search === this.#search
      ? { search, classes: answer.classes, partial: answer.partial, used: answer.used }
      : null;
  }

  /** Where the search's symbol is used in one class; `null` once the search is over. */
  async usagesIn(search: number, nodeId: string, classId: string): Promise<UsagesInResult | null> {
    const abort = this.#abort;
    if (search !== this.#search || !abort) return null;
    return this.#ask<UsagesInResult>(Methods.nodeUsagesIn, { nodeId, classId }, abort);
  }

  /** Stops the search in progress, if any. */
  stop(): void {
    this.#abort?.abort();
    this.#abort = undefined;
    this.#search++;
  }

  async #ask<R>(method: string, params: object, abort: AbortController): Promise<R | null> {
    const project = this.#project;
    try {
      const result = await this.#engine.request<R>(method, params, abort.signal);
      const state = this.#state();
      const sameProject = state.kind === 'open' && state.project === project;
      return abort.signal.aborted || !sameProject ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      throw e;
    }
  }
}
