// For the tests: a trace written by hand.
import type { TraceEdge, TraceNode, TraceResult } from '@shared/protocol';
import type { TraceSlice } from '@shared/trace';
import { exportHtml } from './export';
import type { Filter } from './filter';
import { buildDrawing } from './model';
import type { Drawer } from './trace-store';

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

/** The same as the window gets it. */
export const slice = (of: TraceResult): TraceSlice => ({
  trace: of.trace,
  done: of.done,
  graph: JSON.stringify(of),
});

/** What the worker does, without the worker. */
export const drawer: Drawer = {
  draw: (graph, filter) => Promise.resolve(drawn(graph, filter)),
  document: (graph, filter, about) => Promise.resolve(exportHtml(drawn(graph, filter), about)),
};

const drawn = (graph: string, filter: Filter) =>
  buildDrawing(JSON.parse(graph) as TraceResult, filter);
