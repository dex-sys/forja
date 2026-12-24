// The trace's filters (S3-16, S3-17): one side of the start or both, and whether the possible
// paths and the libraries' functions are shown.
import type { TraceEdge, TraceNode, TraceResult } from '@shared/protocol';

export type Direction = 'both' | 'from' | 'to';

export interface Filter {
  readonly direction: Direction;
  readonly possible: boolean;
  readonly libraries: boolean;
}

export const ALL: Filter = { direction: 'both', possible: true, libraries: true };

export const sameFilter = (a: Filter, b: Filter): boolean =>
  a.direction === b.direction && a.possible === b.possible && a.libraries === b.libraries;

export interface Graph {
  readonly nodes: readonly TraceNode[];
  /** `from` and `to` index `nodes`. */
  readonly edges: readonly TraceEdge[];
}

/** How many places into a node and out of it a filter took away. */
export interface HiddenWays {
  readonly in: number;
  readonly out: number;
}

/** Of each node of `shown`, in its order. */
export function hiddenWays(all: Graph, shown: Graph): HiddenWays[] {
  const ways = new Map(shown.nodes.map((n) => [n.id, { in: 0, out: 0 }]));
  const add = (graph: Graph, by: number) => {
    for (const { from, to, places } of graph.edges) {
      const start = ways.get(graph.nodes[from]?.id ?? '');
      const end = ways.get(graph.nodes[to]?.id ?? '');
      if (start) start.out += by * places.length;
      if (end) end.in += by * places.length;
    }
  };
  add(all, 1);
  add(shown, -1);
  return [...ways.values()];
}

/** Direction first, then the two toggles. `hidden` counts the nodes the toggles took away. */
export function filterGraph(result: TraceResult, filter: Filter): Graph & { hidden: number } {
  const side = sideOf(result, filter.direction);
  if (filter.possible && filter.libraries) return { ...side, hidden: 0 };
  const edges = filter.possible ? side.edges : side.edges.filter((e) => e.certain);
  const graph = reached({ nodes: side.nodes, edges }, filter.libraries);
  return { ...graph, hidden: side.nodes.length - graph.nodes.length };
}

/**
 * 'from' keeps the edges found following where the value comes from, 'to' those following where
 * it goes, with the nodes they join. The start always stays.
 */
function sideOf(result: Graph, direction: Direction): Graph {
  if (direction === 'both') return { nodes: result.nodes, edges: result.edges };
  const edges = result.edges.filter((e) => (direction === 'from' ? e.behind : e.ahead));
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  return keep({ nodes: result.nodes, edges }, (node, i) => node.origin || used.has(i));
}

/**
 * What is still joined to the start, whichever way the edges point. Without the libraries, one
 * stays only where it is the way to a function of the app: the walk takes as few of them as it can.
 */
function reached(graph: Graph, libraries: boolean): Graph {
  const start = graph.nodes.findIndex((n) => n.origin);
  if (start < 0) return graph;
  const next: number[][] = graph.nodes.map(() => []);
  for (const { from, to } of graph.edges) {
    next[from]?.push(to);
    next[to]?.push(from);
  }
  const before = new Map<number, number>([[start, start]]);
  const order: number[] = [];
  // A 0-1 breadth-first walk. A step costs 1 onto a library's node, so the first way found to a
  // node is a cheapest one.
  let level = [start];
  while (level.length > 0) {
    const later: number[] = [];
    // `level` grows while it is walked.
    for (const i of level) {
      order.push(i);
      for (const j of next[i] ?? []) {
        if (before.has(j)) continue;
        before.set(j, i);
        (graph.nodes[j]?.library ? later : level).push(j);
      }
    }
    level = later;
  }
  if (libraries) return keep(graph, (_, i) => before.has(i));
  const wanted = new Set([start]);
  // Backwards, each node comes before the one it was reached from.
  for (const i of order.reverse()) {
    if (!graph.nodes[i]?.library) wanted.add(i);
    const from = before.get(i);
    if (from !== undefined && wanted.has(i)) wanted.add(from);
  }
  return keep(graph, (_, i) => wanted.has(i));
}

/** The nodes that pass, and the edges between two of them, renumbered. */
function keep(graph: Graph, passes: (node: TraceNode, i: number) => boolean): Graph {
  const kept = new Map<number, number>();
  const nodes: TraceNode[] = [];
  graph.nodes.forEach((node, i) => {
    if (!passes(node, i)) return;
    kept.set(i, nodes.length);
    nodes.push(node);
  });
  return {
    nodes,
    edges: graph.edges.flatMap((e) => {
      const from = kept.get(e.from);
      const to = kept.get(e.to);
      return from === undefined || to === undefined ? [] : [{ ...e, from, to }];
    }),
  };
}
