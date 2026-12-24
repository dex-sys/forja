import type { CallsAnswer } from '@shared/calls';
import type { ProjectState } from '@shared/project';
import { Methods, type ClassCallsResult } from '@shared/protocol';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** `calls:get` takes the request's number and a class. */
export function parseCallsArgs(args: readonly unknown[]): [number, string] {
  const [request, classId] = args;
  if (args.length !== 2 || !isNumber(request)) {
    throw new Error('Expected a request number and a class id');
  }
  return [request, parseNodeIdArgs([classId])[0]];
}

/** `calls:cancel` takes the request's number. */
export function parseCallsCancelArgs(args: readonly unknown[]): [number] {
  const [request] = args;
  if (args.length !== 1 || !isNumber(request)) throw new Error('Expected a request number');
  return [request];
}

/**
 * The calls of classes (S2-18), for the renderer: like the flow graphs, each request has the
 * renderer's number, to be cancelled by, and an answer for a project no longer open is `null`.
 */
export class CallsService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  readonly #asked = new Map<number, AbortController>();

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  async get(request: number, classId: string): Promise<CallsAnswer | null> {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    const same = () => {
      const now = this.#state();
      return now.kind === 'open' && now.project === state.project;
    };
    this.cancel(request);
    const abort = new AbortController();
    this.#asked.set(request, abort);
    try {
      const result = await this.#engine.request<ClassCallsResult>(
        Methods.classCalls,
        { classId },
        abort.signal,
      );
      return abort.signal.aborted || !same() ? null : { graph: JSON.stringify(result) };
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e) || !same()) return null;
      throw e;
    } finally {
      if (this.#asked.get(request) === abort) this.#asked.delete(request);
    }
  }

  cancel(request: number): void {
    this.#asked.get(request)?.abort();
    this.#asked.delete(request);
  }
}
