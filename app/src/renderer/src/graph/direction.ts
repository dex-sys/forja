// The direction filter (S3-16): the whole graph, or only one side of the start.
import type { TraceEdge, TraceNode, TraceResult } from '@shared/protocol';

export type Direction = 'both' | 'from' | 'to';

export interface Graph {
  readonly nodes: readonly TraceNode[];
  /** `from` and `to` index `nodes`. */
  readonly edges: readonly TraceEdge[];
}

/**
 * 'from' keeps the edges found following where the value comes from, 'to' those following where
 * it goes, with the nodes they join. The start always stays.
 */
export function filterDirection(result: TraceResult, direction: Direction): Graph {
  if (direction === 'both') return { nodes: result.nodes, edges: result.edges };
  const edges = result.edges.filter((e) => (direction === 'from' ? e.behind : e.ahead));
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  const kept = new Map<number, number>();
  const nodes: TraceNode[] = [];
  result.nodes.forEach((node, i) => {
    if (!node.origin && !used.has(i)) return;
    kept.set(i, nodes.length);
    nodes.push(node);
  });
  return {
    nodes,
    edges: edges.flatMap((e) => {
      const from = kept.get(e.from);
      const to = kept.get(e.to);
      return from === undefined || to === undefined ? [] : [{ ...e, from, to }];
    }),
  };
}
