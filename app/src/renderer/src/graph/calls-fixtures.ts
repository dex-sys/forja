// Call graphs for the tests (S2-18): a class `La/Vault;` and the classes around it.
import type { CallEdge, CallNode, ClassCallsResult } from '@shared/protocol';

export const VAULT = 'La/Vault;';

/** `name` of the class `owner`, in package `a`. */
export function fn(name: string, more: Partial<CallNode> = {}): CallNode {
  const owner = more.owner ?? 'Vault';
  const classId = more.classId ?? `La/${owner};`;
  return {
    id: `${classId}->${name}()V`,
    kind: 'method',
    name,
    owner,
    packageName: 'a',
    params: '()',
    classId,
    library: false,
    inApp: true,
    implementations: 0,
    notes: [],
    callers: -1,
    callees: -1,
    ...more,
  };
}

export function call(from: number, to: number, more: Partial<CallEdge> = {}): CallEdge {
  return { from, to, kind: 'call', certain: true, places: [], ...more };
}

export function calls(
  nodes: readonly CallNode[],
  edges: readonly CallEdge[],
  more: Partial<ClassCallsResult> = {},
): ClassCallsResult {
  return { classId: VAULT, nodes, edges, left: 0, partial: false, ...more };
}
