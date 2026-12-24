// For the tests: a trace written by hand.
import type { TraceEdge, TraceNode, TraceResult } from '@shared/protocol';
import { layoutGraph } from './layout';
import type { LayoutRunner } from './model';

export const node = (name: string, more: Partial<TraceNode> = {}): TraceNode => ({
  id: `La/${name};->${name}()V`,
  kind: 'method',
  name,
  owner: name.toUpperCase(),
  packageName: 'a',
  library: false,
  origin: false,
  enter: { methodId: `La/${name};->${name}()V`, offset: 0 },
  cuts: [],
  ...more,
});

export const edge = (from: number, to: number, more: Partial<TraceEdge> = {}): TraceEdge => ({
  from,
  to,
  way: 'argument',
  arg: 1,
  certain: true,
  ahead: true,
  behind: false,
  places: [{ methodId: `place ${String(from)} ${String(to)}`, offset: 4 }],
  ...more,
});

export const result = (
  nodes: readonly TraceNode[],
  edges: readonly TraceEdge[],
  done = true,
  trace = 1,
  limit = 100,
): TraceResult => ({ trace, nodes, edges, done, limit });

/** The layout the worker runs, without the worker. */
export const layout: LayoutRunner = (nodes, edges, options) =>
  Promise.resolve(layoutGraph(nodes, edges, options));
