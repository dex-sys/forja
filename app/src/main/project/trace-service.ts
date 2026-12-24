import type { ProjectState } from '@shared/project';
import {
  ErrorCodes,
  Methods,
  TRACE_MAX,
  type ProjectSummary,
  type TracePlaceResult,
  type TracePoint,
  type TraceResult,
} from '@shared/protocol';
import type { TraceAnswer } from '@shared/trace';
import { MAX_NODE_ID } from '@shared/tree';
import { isCancelled, parseNodeIdArgs, type TreeEngine } from './tree-service';

function isInteger(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

/**
 * `trace:start` takes the class, what the annotation names (none for a call outside the APK) and
 * where it starts.
 */
export function parseTraceStartArgs(
  args: readonly unknown[],
): [string, string | undefined, number] {
  const [classId, nodeId, start] = args;
  if (args.length !== 3 || !isInteger(start, 0)) {
    throw new Error('Expected a class id, a node id and an offset');
  }
  const node = nodeId === undefined ? undefined : parseNodeIdArgs([nodeId])[0];
  return [parseNodeIdArgs([classId])[0], node, start];
}

/** `trace:more` and `trace:close` take the trace's number. */
export function parseTraceArgs(args: readonly unknown[]): [number] {
  const [trace] = args;
  if (args.length !== 1 || !isInteger(trace, 0)) throw new Error('Expected a trace number');
  return [trace];
}

/** `trace:expand` takes the trace's number, a node (none for all of them) and how many more. */
export function parseTraceExpandArgs(
  args: readonly unknown[],
): [number, string | undefined, number] {
  const [trace, nodeId, more] = args;
  if (args.length !== 3 || !isInteger(trace, 0) || !isInteger(more, 1) || more > TRACE_MAX) {
    throw new Error('Expected a trace number, a node id and how many more');
  }
  const node = nodeId === undefined ? undefined : parseNodeIdArgs([nodeId])[0];
  return [trace, node, more];
}

/** `trace:place` takes one place in the bytecode. */
export function parseTracePlaceArgs(args: readonly unknown[]): [TracePoint] {
  const [point] = args;
  if (args.length !== 1 || typeof point !== 'object' || point === null) {
    throw new Error('Expected a place');
  }
  const { methodId, offset } = point as Partial<Record<string, unknown>>;
  if (
    typeof methodId !== 'string' ||
    methodId.length === 0 ||
    methodId.length > MAX_NODE_ID ||
    methodId.includes('\0') ||
    !isInteger(offset, -0x80000000)
  ) {
    throw new Error('Invalid place');
  }
  return [{ methodId, offset }];
}

const isNotFound = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === ErrorCodes.TraceNotFound;

/**
 * Traces of a value (S3-16), for the renderer. Each answer is for the project that was open when
 * asked: if another one opens meanwhile, it is `null`.
 */
export class TraceService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  start(classId: string, nodeId: string | undefined, start: number): Promise<TraceAnswer | null> {
    const params = { classId, ...(nodeId !== undefined && { nodeId }), start };
    return this.#graph(Methods.traceStart, params, 'notFound');
  }

  more(trace: number): Promise<TraceAnswer | null> {
    return this.#graph(Methods.traceMore, { trace }, 'lost');
  }

  expand(trace: number, nodeId: string | undefined, more: number): Promise<TraceAnswer | null> {
    const params = { trace, ...(nodeId !== undefined && { nodeId }), more };
    return this.#graph(Methods.traceExpand, params, 'lost');
  }

  /** Lets the engine forget a trace. Nothing to tell if it cannot: it is gone either way. */
  async close(trace: number): Promise<void> {
    if (this.#state().kind !== 'open') return;
    try {
      await this.#engine.request(Methods.traceClose, { trace });
    } catch {
      // The engine stopped, or had forgotten it already.
    }
  }

  place(point: TracePoint): Promise<TracePlaceResult | null> {
    return this.#ask<TracePlaceResult>(Methods.tracePlace, point);
  }

  async #graph(
    method: string,
    params: object,
    notFound: 'notFound' | 'lost',
  ): Promise<TraceAnswer | null> {
    try {
      const result = await this.#ask<TraceResult>(method, params);
      return result && { trace: result.trace, done: result.done, graph: JSON.stringify(result) };
    } catch (e) {
      if (isNotFound(e)) return { failed: notFound };
      throw e;
    }
  }

  async #ask<R>(method: string, params: object): Promise<R | null> {
    const project = this.#openProject();
    try {
      const result = await this.#engine.request<R>(method, params);
      return this.#stillOpen(project) ? result : null;
    } catch (e) {
      if (isCancelled(e) || !this.#stillOpen(project)) return null;
      throw e;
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
