import type { FilterNode } from '@shared/protocol';

/** The filtered tree opens whole: every node that kept children is expanded. */
export function filterExpandedKeys(roots: readonly FilterNode[]): Set<string> {
  const keys = new Set<string>();
  const walk = (nodes: readonly FilterNode[]) => {
    for (const n of nodes) {
      if (n.children.length > 0) {
        keys.add(n.node.id);
        walk(n.children);
      }
    }
  };
  walk(roots);
  return keys;
}

/** Ids of the ancestors of `id` in the filtered tree, root first; `null` if it is not there. */
export function pathTo(roots: readonly FilterNode[], id: string): string[] | null {
  for (const n of roots) {
    if (n.node.id === id) return [];
    const below = pathTo(n.children, id);
    if (below) return [n.node.id, ...below];
  }
  return null;
}

/** The first class that matches, in tree order. */
export function firstMatch(roots: readonly FilterNode[]): FilterNode | null {
  for (const n of roots) {
    if (n.match != null) return n;
    const below = firstMatch(n.children);
    if (below) return below;
  }
  return null;
}

/** How many classes of a filtered tree carry a match (those beyond the limit are left out). */
export function countMarked(nodes: readonly FilterNode[]): number {
  let n = 0;
  for (const node of nodes) n += (node.match != null ? 1 : 0) + countMarked(node.children);
  return n;
}

/**
 * The first `room` nodes in tree order (S3-08): the filtered tree is shown a part at a time. A
 * branch that is not cut is the same object, and so is the whole list: React Aria keeps the rows
 * of an object it has seen.
 */
export function firstRows(roots: readonly FilterNode[], room: number): readonly FilterNode[] {
  let left = room;
  const take = (nodes: readonly FilterNode[]): readonly FilterNode[] => {
    const rows: FilterNode[] = [];
    for (const n of nodes) {
      if (left === 0) return rows;
      left--;
      const children = take(n.children);
      rows.push(children === n.children ? n : { ...n, children });
    }
    return rows.every((n, i) => n === nodes[i]) ? nodes : rows;
  };
  return take(roots);
}
