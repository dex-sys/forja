// The column of each node of a trace (S3-16): how many steps it is from the start, before it
// (negative) or after it (positive).
import type { Graph } from './direction';

/** Breadth first from `start`, over the steps `next` gives. */
function steps(start: number, next: ReadonlyMap<number, readonly number[]>): Map<number, number> {
  const found = new Map([[start, 0]]);
  const queue = [start];
  for (const at of queue) {
    for (const to of next.get(at) ?? []) {
      if (found.has(to)) continue;
      found.set(to, (found.get(at) ?? 0) + 1);
      queue.push(to);
    }
  }
  return found;
}

function add(map: Map<number, number[]>, key: number, value: number): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * Positive along the edges with `ahead`, negative against those with `behind`; a node reached both
 * ways takes the shorter, and the positive one on a tie. One reached neither way goes beside a
 * neighbour that has a column.
 */
export function columnsOf({ nodes, edges }: Graph): number[] {
  const start = Math.max(0, nodes.findIndex((n) => n.origin));
  const ahead = new Map<number, number[]>();
  const behind = new Map<number, number[]>();
  for (const e of edges) {
    if (e.ahead) add(ahead, e.from, e.to);
    if (e.behind) add(behind, e.to, e.from);
  }
  const after = steps(start, ahead);
  const before = steps(start, behind);
  const columns: (number | undefined)[] = nodes.map((_, i) => {
    const a = after.get(i);
    const b = before.get(i);
    if (a !== undefined && (b === undefined || a <= b)) return a;
    return b === undefined ? undefined : -b;
  });
  for (let placed = true; placed; ) {
    placed = false;
    for (const e of edges) {
      const from = columns[e.from];
      const to = columns[e.to];
      if (from !== undefined && to === undefined) columns[e.to] = from + 1;
      else if (to !== undefined && from === undefined) columns[e.from] = to - 1;
      else continue;
      placed = true;
    }
  }
  return columns.map((c) => c ?? 0);
}
