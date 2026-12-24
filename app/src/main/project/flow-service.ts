import type { FlowAnswer, FlowView } from '@shared/flow';
import type { ProjectState } from '@shared/project';
import { ErrorCodes, Methods, type MethodCfgResult } from '@shared/protocol';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** `flow:get` takes the request's number, a method and the view its code is asked in. */
export function parseFlowArgs(args: readonly unknown[]): [number, string, FlowView] {
  const [request, methodId, view] = args;
  if (args.length !== 3 || !isNumber(request) || (view !== 'java' && view !== 'smali')) {
    throw new Error('Expected a request number, a method id and a view');
  }
  return [request, parseNodeIdArgs([methodId])[0], view];
}

/** `flow:cancel` takes the request's number. */
export function parseFlowCancelArgs(args: readonly unknown[]): [number] {
  const [request] = args;
  if (args.length !== 1 || !isNumber(request)) throw new Error('Expected a request number');
  return [request];
}

const noCode = (e: unknown): string | null =>
  e instanceof Error && 'code' in e && e.code === ErrorCodes.NoCode ? e.message : null;

/**
 * The flow graphs of methods (S2-17), for the renderer. Each request has the renderer's number, to
 * be cancelled by. An answer is for the project that was open when asked: if another one opens
 * meanwhile, it is `null`, as it is when cancelled.
 */
export class FlowService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  readonly #asked = new Map<number, AbortController>();

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  async get(request: number, methodId: string, view: FlowView): Promise<FlowAnswer | null> {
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
      const result = await this.#engine.request<MethodCfgResult>(
        Methods.methodCfg,
        { methodId, view },
        abort.signal,
      );
      return abort.signal.aborted || !same() ? null : { graph: JSON.stringify(result) };
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e) || !same()) return null;
      const reason = noCode(e);
      if (reason !== null) return { failed: 'noCode', reason };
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
