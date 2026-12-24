import { AROUND_MAX, AROUND_MORE, type CallsAnswer } from '@shared/calls';
import type { ProjectState } from '@shared/project';
import {
  Methods,
  type MethodCallsParams,
} from '@shared/protocol';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** The most the ids of one graph have, together: names of any length, but not without end. */
const MAX_SHOWN_CHARS = 4_000_000;

/** `calls:get` takes the request's number and a class. */
export function parseCallsArgs(args: readonly unknown[]): [number, string] {
  const [request, classId] = args;
  if (args.length !== 2 || !isNumber(request)) {
    throw new Error('Expected a request number and a class id');
  }
  return [request, parseNodeIdArgs([classId])[0]];
}

/** `calls:around` takes the request's number and the params of `method/calls`. */
export function parseAroundArgs(args: readonly unknown[]): [number, MethodCallsParams] {
  const [request, shown, open, way, more] = args;
  if (args.length !== 5 || !isNumber(request)) {
    throw new Error('Expected a request number and what to show');
  }
  if (!Array.isArray(shown) || shown.length < 1 || shown.length > AROUND_MAX) {
    throw new Error(`Expected 1 to ${String(AROUND_MAX)} function ids`);
  }
  // The engine named them, so they go back as they came: an APK's names may be of any length.
  if (!shown.every((id): id is string => typeof id === 'string' && id !== '')) {
    throw new Error('Invalid function id');
  }
  if (shown.reduce((sum, id) => sum + id.length, 0) > MAX_SHOWN_CHARS) {
    throw new Error('The names of these functions are too long.');
  }
  const ids: readonly string[] = shown;
  if (open === null && way === null && more === 0) {
    return [request, { shown: ids, open, way, more }];
  }
  if (typeof open !== 'string' || !ids.includes(open)) throw new Error('Expected a shown function');
  if (way !== 'callers' && way !== 'callees') throw new Error('Expected callers or callees');
  if (!isNumber(more) || more < 1 || more > AROUND_MORE) throw new Error('Expected how many more');
  return [request, { shown: ids, open, way, more }];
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

  get(request: number, classId: string): Promise<CallsAnswer | null> {
    return this.#ask(request, Methods.classCalls, { classId });
  }

  /** The calls around the functions of a graph (S2-19). */
  around(request: number, params: MethodCallsParams): Promise<CallsAnswer | null> {
    return this.#ask(request, Methods.methodCalls, params);
  }

  async #ask(request: number, method: string, params: object): Promise<CallsAnswer | null> {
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
      const result = await this.#engine.request(method, params, abort.signal);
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
