// Small results of method/cfg for the tests.
import type { FlowView } from '@shared/flow';
import type { FlowBlock, FlowEdge, MethodCfgResult } from '@shared/protocol';

/** A block at `offset` with a line of code for each of `lines`, `start` positions 100 apart. */
export function block(offset: number, lines: readonly string[], more: Partial<FlowBlock> = {}): FlowBlock {
  return {
    offset,
    lines: lines.map((text, i) => ({ view: 'java' as const, start: offset * 100 + i * 50, text })),
    more: 0,
    exit: false,
    ...more,
  };
}

export function way(from: number, to: number, more: Partial<FlowEdge> = {}): FlowEdge {
  return { from, to, kind: 'next', labels: [], back: false, holds: null, ...more };
}

export function flowResult(
  blocks: readonly FlowBlock[],
  edges: readonly FlowEdge[],
  view: FlowView = 'java',
): MethodCfgResult {
  return { methodId: 'La;->m()V', view, classId: 'La;', blocks, edges, left: 0 };
}
