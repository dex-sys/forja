// Where each function of a graph goes (ADR-0006). Pure: it runs in a worker, away from the window.
//
// A graph starts in one node, and every other is some steps before it or after it: that is its
// column. Inside a column, the nodes follow the order of their neighbours, to cross few lines. An
// edge that skips columns goes through a gap kept for it in each one, so no line runs under a box.

export interface LayoutNode {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** Steps from the start: negative before it, positive after it. */
  readonly column: number;
}

export interface LayoutEdge {
  readonly from: string;
  readonly to: string;
}

export interface LayoutOptions {
  /** Between columns, where the labels go. */
  readonly columnGap: number;
  /** Between the boxes of a column. */
  readonly rowGap: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Layout {
  /** The top left corner of each node, in the order given. */
  readonly nodes: readonly Point[];
  /** The points each edge goes through, from side to side, in the order given. */
  readonly edges: readonly (readonly Point[])[];
  readonly width: number;
  readonly height: number;
}

/** A box of a column: a node, or the gap an edge goes through. */
export interface Slot {
  readonly node: number; // -1 for a gap
  readonly column: number;
  readonly width: number;
  readonly height: number;
  order: number;
  y: number; // its centre
  readonly before: Slot[];
  readonly after: Slot[];
}

/** The height a line needs to go between two boxes. */
const LANE = 12;
/** Gaps to order and place. With more, the edges of one node share theirs (#197). */
const MAX_GAPS = 20_000;
const SWEEPS = 12;

export function layoutGraph(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
  { columnGap, rowGap }: LayoutOptions,
  maxGaps = MAX_GAPS,
): Layout {
  if (nodes.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };
  const columns = new Map<number, Slot[]>();
  const add = (slot: Slot) => {
    const column = columns.get(slot.column);
    if (column) column.push(slot);
    else columns.set(slot.column, [slot]);
    return slot;
  };
  const slot = (node: number, column: number, width: number, height: number): Slot => ({
    node,
    column,
    width,
    height,
    order: 0,
    y: 0,
    before: [],
    after: [],
  });
  const slots = nodes.map((n, i) => add(slot(i, n.column, n.width, n.height)));
  const index = new Map(nodes.map((n, i) => [n.id, i]));

  // Each edge, as the slots it goes through from left to right. The two ways between a pair of
  // nodes, and the arguments of one call, share their gaps.
  const lanes = new Map<string, Slot[]>();
  const gapFor = sharedGaps(slots, edges, index, maxGaps, (c) => add(slot(-1, c, 0, LANE)));
  const linked = new Map<Slot, Set<Slot>>(); // edges that share gaps go the same way once
  const paths = edges.map((e) => {
    const a = slots[index.get(e.from) ?? -1];
    const b = slots[index.get(e.to) ?? -1];
    if (!a || !b || a === b) return { path: a && b ? [a, b] : [], back: false };
    const back = a.column > b.column;
    const [left, right] = back ? [b, a] : [a, b];
    if (left.column === right.column) return { path: [a, b], back: false };
    const key = `${left.node} ${right.node}`;
    let path = lanes.get(key);
    if (!path) {
      path = [left];
      for (let c = left.column + 1; c < right.column; c++) path.push(gapFor(left, right, c));
      path.push(right);
      for (let i = 1; i < path.length; i++) {
        const [one, next] = [path[i - 1], path[i]];
        if (!one || !next) continue;
        const to = linked.get(one) ?? new Set();
        if (to.has(next)) continue;
        linked.set(one, to.add(next));
        one.after.push(next);
        next.before.push(one);
      }
      lanes.set(key, path);
    }
    return { path, back };
  });

  const order = [...columns.keys()].sort((x, y) => x - y);
  const all = order.map((c) => columns.get(c) ?? []);
  sortColumns(all);
  placeRows(all, rowGap);

  // Columns, side by side: each as wide as its widest box.
  const lefts = new Map<number, number>();
  const widths = new Map<number, number>();
  let x = 0;
  for (const column of all) {
    const at = column[0]?.column ?? 0;
    const width = column.reduce((w, s) => Math.max(w, s.width), 0);
    lefts.set(at, x);
    widths.set(at, width);
    x += width + columnGap;
  }
  let top = Infinity;
  let bottom = -Infinity;
  for (const column of all) {
    for (const s of column) {
      top = Math.min(top, s.y - s.height / 2);
      bottom = Math.max(bottom, s.y + s.height / 2);
    }
  }
  const left = (s: Slot) => lefts.get(s.column) ?? 0;
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    nodes: slots.map((s) => ({ x: round(left(s)), y: round(s.y - s.height / 2 - top) })),
    edges: paths.map(({ path, back }) => {
      const points: Point[] = [];
      path.forEach((s, i) => {
        const y = round(s.y - top);
        if (s.node < 0) {
          // Straight through the column, as wide as it is.
          points.push({ x: left(s), y }, { x: left(s) + (widths.get(s.column) ?? 0), y });
        } else if (i === 0) points.push({ x: round(left(s) + s.width), y });
        else points.push({ x: round(left(s)), y });
      });
      return back ? points.reverse() : points;
    }),
    width: round(x - columnGap),
    height: round(bottom - top),
  };
}

/**
 * What gives the gap of a column to the edge from `left` to `right`: its own, or, if there would be
 * more than `most`, that of all the edges of whichever of the two has more of them.
 */
function sharedGaps(
  slots: readonly Slot[],
  edges: readonly LayoutEdge[],
  index: ReadonlyMap<string, number>,
  most: number,
  gap: (column: number) => Slot,
): (left: Slot, right: Slot, column: number) => Slot {
  const load = new Map<Slot, number>();
  const seen = new Set<string>();
  let total = 0;
  for (const e of edges) {
    const [a, b] = [index.get(e.from) ?? -1, index.get(e.to) ?? -1];
    const [one, other] = [slots[a], slots[b]];
    if (!one || !other) continue;
    const key = `${String(Math.min(a, b))} ${String(Math.max(a, b))}`;
    const gaps = Math.abs(one.column - other.column) - 1;
    if (gaps <= 0 || seen.has(key)) continue;
    seen.add(key);
    total += gaps;
    for (const s of [one, other]) load.set(s, (load.get(s) ?? 0) + gaps);
  }
  if (total <= most) return (_left, _right, column) => gap(column);
  const shared = new Map<string, Slot>();
  return (left, right, column) => {
    // Its own beside each of its ends: its label goes there, on no other edge's.
    if (column === left.column + 1 || column === right.column - 1) return gap(column);
    const byRight = (load.get(right) ?? 0) >= (load.get(left) ?? 0);
    const key = `${String((byRight ? right : left).node)} ${String(byRight)} ${String(column)}`;
    let made = shared.get(key);
    if (!made) shared.set(key, (made = gap(column)));
    return made;
  };
}

/** Orders each column by the middle of its neighbours, back and forth, and keeps the best. */
export function sortColumns(columns: readonly Slot[][]): void {
  const number = (column: Slot[]) => {
    column.forEach((s, i) => {
      s.order = i;
    });
  };
  columns.forEach(number);
  let best = columns.map((c) => [...c]);
  let least = crossings(columns);
  for (let sweep = 0; sweep < SWEEPS && least > 0; sweep++) {
    const right = sweep % 2 === 0;
    for (const column of right ? columns : [...columns].reverse()) {
      const at = new Map<Slot, number>();
      for (const s of column) {
        const near = right ? s.before : s.after;
        at.set(s, near.length === 0 ? s.order : median(near.map((n) => n.order)));
      }
      column.sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0) || a.order - b.order);
      number(column);
    }
    const now = crossings(columns);
    if (now < least) {
      least = now;
      best = columns.map((c) => [...c]);
    }
  }
  best.forEach((c, i) => {
    columns[i]?.splice(0, c.length, ...c);
    number(c);
  });
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  const at = values[mid] ?? 0;
  return values.length % 2 === 1 ? at : (at + (values[mid - 1] ?? 0)) / 2;
}

/** How many pairs of lines cross between neighbouring columns (counted with a Fenwick tree). */
function crossings(columns: readonly Slot[][]): number {
  let count = 0;
  for (let i = 1; i < columns.length; i++) {
    const size = columns[i]?.length ?? 0;
    const tree = new Int32Array(size + 1);
    let seen = 0;
    for (const s of columns[i - 1] ?? []) {
      const ends = s.after.map((n) => n.order).sort((a, b) => a - b);
      for (const end of ends) {
        let upTo = 0;
        for (let k = end + 1; k > 0; k -= k & -k) upTo += tree[k] ?? 0;
        count += seen - upTo;
      }
      for (const end of ends) {
        for (let k = end + 1; k <= size; k += k & -k) tree[k] = (tree[k] ?? 0) + 1;
        seen++;
      }
    }
  }
  return count;
}

/** Gives each box its height: near the middle of its neighbours, without touching the next. */
export function placeRows(columns: readonly Slot[][], rowGap: number): void {
  for (const column of columns) {
    let y = 0;
    for (const s of column) {
      s.y = y + s.height / 2;
      y += s.height + rowGap;
    }
    // Centred, so the columns start around the same line.
    for (const s of column) s.y -= (y - rowGap) / 2;
  }
  for (let round = 0; round < 8; round++) {
    const right = round % 2 === 0;
    for (const column of right ? columns : [...columns].reverse()) {
      const wanted = column.map((s) => {
        const near = right ? s.before : s.after;
        const both = near.length > 0 ? near : right ? s.after : s.before;
        return both.length === 0 ? s.y : median(both.map((n) => n.y));
      });
      settle(column, wanted, rowGap);
    }
  }
}

/**
 * Puts the boxes as near as they can be to where they want, in their order and apart: boxes that
 * push each other move together, to the mean of what they want (isotonic regression).
 */
function settle(column: readonly Slot[], wanted: readonly number[], rowGap: number): void {
  const blocks: { sum: number; count: number }[] = [];
  const offsets: number[] = [];
  let offset = 0;
  column.forEach((s, i) => {
    if (i > 0) offset += ((column[i - 1]?.height ?? 0) + s.height) / 2 + rowGap;
    offsets.push(offset);
    let block = { sum: (wanted[i] ?? 0) - offset, count: 1 };
    for (let last = blocks.at(-1); last && last.sum / last.count > block.sum / block.count; ) {
      block = { sum: last.sum + block.sum, count: last.count + block.count };
      blocks.pop();
      last = blocks.at(-1);
    }
    blocks.push(block);
  });
  let i = 0;
  for (const block of blocks) {
    for (let k = 0; k < block.count; k++, i++) {
      const s = column[i];
      if (s) s.y = block.sum / block.count + (offsets[i] ?? 0);
    }
  }
}
