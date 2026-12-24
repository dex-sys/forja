// Where each block of a method's flow goes (S2-17, ADR-0007): rows from the entry down, and lines
// at right angles. Pure: it runs in a worker, away from the window.
//
// A block's row is its longest way from the entry, going back never. A line that skips rows has a
// lane of its own in each one, so it never runs under a block, and a line that goes back up (a loop)
// climbs by lanes too. Between two rows, each line that has to move sideways does it at a height of
// its own. Every line leaves a block from below and enters one from above.
import { placeRows, sortColumns, type Point, type Slot } from './layout';

export interface FlowNode {
  readonly width: number;
  readonly height: number;
  /** Lines enter left of this, from the block's left side: what is beyond has a tag over it. */
  readonly clear?: number | undefined;
}

export interface FlowLink {
  readonly from: number;
  readonly to: number;
  /** It closes a loop: without these the graph has no cycles. */
  readonly back: boolean;
  /** Which of two ways out goes on the left when nothing else decides: the lower one. */
  readonly rank: number;
  /** It has a label: the ways out of its block keep further apart. */
  readonly labelled: boolean;
}

export interface FlowLayout {
  /** The top left corner of each block, in the order given. */
  readonly nodes: readonly Point[];
  /** The corners of each line, from the block it leaves to the one it enters, in the order given. */
  readonly edges: readonly (readonly Point[])[];
  readonly width: number;
  readonly height: number;
}

export const GAP = {
  /** Between two blocks of a row. */
  block: 28,
  /** At least this from a lane to what is beside it. */
  lane: 14,
  /** Between two lines that run side by side between two rows. */
  track: 9,
  /** From a row down to the first of them: the labels go here. */
  below: 22,
  /** From the last of them to the next row: the arrowheads go here. */
  above: 28,
};
/** Between the ends of two lines on a block; wider where a label goes. */
const PORT = 24;
const LABEL_PORT = 40;
/** No line ends nearer than this to a corner of its block. */
const CORNER = 12;

/**
 * Each block's row, and the lines that climb: those that do not go down. The `back` lines are left
 * out of the rows. Were there a cycle without them (there must not be), it is cut at its first
 * block, so that nothing is left without a row.
 */
function rowsOf(count: number, edges: readonly FlowLink[]): number[] {
  const rows = new Array<number>(count).fill(0);
  const waits = new Array<number>(count).fill(0);
  const out: number[][] = Array.from({ length: count }, () => []);
  for (const e of edges) {
    if (e.back || e.from === e.to) continue;
    out[e.from]?.push(e.to);
    waits[e.to] = (waits[e.to] ?? 0) + 1;
  }
  const ready = waits.flatMap((n, i) => (n === 0 ? [i] : []));
  const done = new Uint8Array(count);
  let next = 0;
  for (let left = count; left > 0; ) {
    let at = ready.pop();
    if (at === undefined) {
      while (done[next]) next++;
      at = next;
    }
    if (done[at]) continue;
    done[at] = 1;
    left--;
    for (const to of out[at] ?? []) {
      if (done[to]) continue;
      rows[to] = Math.max(rows[to] ?? 0, (rows[at] ?? 0) + 1);
      waits[to] = (waits[to] ?? 0) - 1;
      if (waits[to] === 0) ready.push(to);
    }
  }
  return rows;
}

export function layoutFlow(nodes: readonly FlowNode[], edges: readonly FlowLink[]): FlowLayout {
  if (nodes.length === 0) return { nodes: [], edges: [], width: 0, height: 0 };
  const rowOf = rowsOf(nodes.length, edges);
  const climbs = edges.map((e) => (rowOf[e.to] ?? 0) <= (rowOf[e.from] ?? 0));

  // The order within a row is the trace's, lying down: a slot's `y` and `height` are x and width.
  const rows: Slot[][] = [];
  for (const row of rowOf) while (rows.length <= row) rows.push([]);
  const slot = (node: number, row: number, width: number): Slot => {
    const s = { node, column: row, width: 0, height: width, order: 0, y: 0, before: [], after: [] };
    rows[row]?.push(s);
    return s;
  };
  const blocks: Slot[] = [];
  const lanes: Slot[][] = edges.map(() => []);
  const outs: number[][] = nodes.map(() => []);
  edges.forEach((e, i) => outs[e.from]?.push(i));
  for (const out of outs) out.sort((i, j) => (edges[i]?.rank ?? 0) - (edges[j]?.rank ?? 0) || i - j);
  // Depth first, so that each branch starts next to its own blocks.
  const place = (i: number) => {
    blocks[i] = slot(i, rowOf[i] ?? 0, nodes[i]?.width ?? 0);
    for (const e of outs[i] ?? []) {
      const [a, b] = [rowOf[i] ?? 0, rowOf[edges[e]?.to ?? 0] ?? 0];
      const [first, last] = climbs[e] ? [b, a] : [a + 1, b - 1];
      for (let r = first; r <= last; r++) lanes[e]?.push(slot(-1, r, 0));
    }
  };
  for (let root = 0; root < nodes.length; root++) {
    const visit = [root];
    for (let at = visit.pop(); at !== undefined; at = visit.pop()) {
      if (blocks[at]) continue;
      place(at);
      const out = outs[at] ?? [];
      for (let k = out.length - 1; k >= 0; k--) visit.push(edges[out[k] ?? 0]?.to ?? 0);
    }
  }
  edges.forEach((e, i) => {
    const via = lanes[i] ?? [];
    // A climbing line's lanes are joined among themselves; its ends turn around.
    const chain = climbs[i] ? via : [blocks[e.from], ...via, blocks[e.to]];
    for (let k = 1; k < chain.length; k++) {
      const [a, b] = [chain[k - 1], chain[k]];
      if (!a || !b) continue;
      a.after.push(b);
      b.before.push(a);
    }
  });
  sortColumns(rows);
  placeRows(rows, GAP.block);
  straighten(lanes, rows);

  let left = Infinity;
  let right = -Infinity;
  for (const row of rows) {
    for (const s of row) {
      left = Math.min(left, s.y - s.height / 2);
      right = Math.max(right, s.y + s.height / 2);
    }
  }
  // Every x on the same half-pixel grid: two that are meant to be one are one.
  const snap = (x: number) => Math.round(x * 2) / 2;
  const at = (s: Slot | undefined) => snap((s?.y ?? 0) - left);
  const xs = nodes.map((n, i) => snap((blocks[i]?.y ?? 0) - n.width / 2 - left));

  // Where each line leaves and enters its blocks: side by side, in the order of where they go.
  const towards = edges.map((e, i) => {
    const via = lanes[i] ?? [];
    const [first, last] = climbs[i] ? [via.at(-1), via[0]] : [via[0], via.at(-1)];
    return { down: at(first ?? blocks[e.to]), up: at(last ?? blocks[e.from]) };
  });
  const rank = edges.map((e) => e.rank);
  const wide = new Set(edges.filter((e) => e.labelled).map((e) => e.from));
  const leave = ports(
    edges.map((e, i) => ({ node: e.from, towards: towards[i]?.down ?? 0 })),
    rank,
    (node, count) => spread(nodes[node]?.width ?? 0, count, wide.has(node) ? LABEL_PORT : PORT),
  ).map((dx, i) => snap((xs[edges[i]?.from ?? 0] ?? 0) + dx));
  const enter = ports(
    edges.map((e, i) => ({ node: e.to, towards: towards[i]?.up ?? 0 })),
    rank,
    (node, count) => spread(nodes[node]?.width ?? 0, count, PORT, nodes[node]?.clear),
  ).map((dx, i) => snap((xs[edges[i]?.to ?? 0] ?? 0) + dx));

  // What moves sideways between two rows: channel r is above row r.
  const channels: Move[][] = Array.from({ length: rows.length + 1 }, () => []);
  const turns = edges.map((e, i) => {
    const via = (lanes[i] ?? []).map(at);
    const [from, to] = [rowOf[e.from] ?? 0, rowOf[e.to] ?? 0];
    const moves: Move[] = [];
    const move = (channel: number, a: number, b: number) => {
      if (a === b) return;
      const m = { a, b, track: 0, channel };
      moves.push(m);
      channels[channel]?.push(m);
    };
    const [out, into] = [leave[i] ?? 0, enter[i] ?? 0];
    if (climbs[i]) {
      // Down to under its block, across to the lane, up it, and across and down into the other.
      const top = via[0] ?? out;
      const bottom = via.at(-1) ?? out;
      move(from + 1, out, bottom);
      for (let k = via.length - 1; k > 0; k--) move(to + k, via[k] ?? 0, via[k - 1] ?? 0);
      move(to, top, into);
    } else {
      const stops = [out, ...via, into];
      for (let k = 1; k < stops.length; k++) move(from + k, stops[k - 1] ?? 0, stops[k] ?? 0);
    }
    return moves;
  });
  const tracks = channels.map(giveTracks);

  // Down the page: each channel as tall as its tracks, each row as its tallest block.
  const starts: number[] = [];
  const tops: number[] = [];
  let y = 0;
  rows.forEach((row, r) => {
    starts.push(y);
    const count = tracks[r] ?? 0;
    if (r > 0 || count > 0) y += channelHeight(count);
    tops.push(y);
    y += row.reduce((h, s) => Math.max(h, nodes[s.node]?.height ?? 0), 0);
  });
  starts.push(y);
  const below = tracks[rows.length] ?? 0;
  if (below > 0) y += channelHeight(below);

  return {
    nodes: xs.map((x, i) => ({ x, y: tops[rowOf[i] ?? 0] ?? 0 })),
    edges: edges.map((e, i) => {
      const bottom = (tops[rowOf[e.from] ?? 0] ?? 0) + (nodes[e.from]?.height ?? 0);
      const points = [{ x: leave[i] ?? 0, y: bottom }];
      for (const m of turns[i] ?? []) {
        const turn = (starts[m.channel] ?? 0) + GAP.below + m.track * GAP.track;
        points.push({ x: m.a, y: turn }, { x: m.b, y: turn });
      }
      points.push({ x: enter[i] ?? 0, y: tops[rowOf[e.to] ?? 0] ?? 0 });
      return points;
    }),
    width: snap(right - left),
    height: y,
  };
}

const channelHeight = (tracks: number) =>
  GAP.below + GAP.above + Math.max(0, tracks - 1) * GAP.track;

/** A line that crosses a channel from `a` to `b`, at the height of its track. */
interface Move {
  readonly a: number;
  readonly b: number;
  readonly channel: number;
  track: number;
}

/** Gives a track to each move so that no two of a track touch; returns how many tracks. */
function giveTracks(moves: Move[]): number {
  // Those to the right from the right one, those to the left from the left one: fewer crossings.
  const right = moves.filter((m) => m.b > m.a).sort((m, n) => n.a - m.a);
  const left = moves.filter((m) => m.b < m.a).sort((m, n) => m.a - n.a);
  const taken: [number, number][][] = [];
  for (const m of [...left, ...right]) {
    const [from, to] = [Math.min(m.a, m.b) - 4, Math.max(m.a, m.b) + 4];
    let t = 0;
    while (taken[t]?.some(([p, q]) => p < to && from < q)) t++;
    (taken[t] ??= []).push([from, to]);
    m.track = t;
  }
  return taken.length;
}

/** Where `count` ends go along a side of a block, from its left corner. */
function spread(width: number, count: number, apart: number, clear = Infinity): number[] {
  const last = Math.max(CORNER, Math.min(width - CORNER, clear));
  const step = count > 1 ? Math.min(apart, (last - CORNER) / (count - 1)) : 0;
  const half = (step * (count - 1)) / 2;
  const centre = Math.max(CORNER + half, Math.min(width / 2, last - half));
  return Array.from({ length: count }, (_, k) => centre - half + k * step);
}

/** Gives each line its place on the side of its block, in the order of where they go. */
function ports(
  ends: readonly { readonly node: number; readonly towards: number }[],
  rank: readonly number[],
  places: (node: number, count: number) => number[],
): number[] {
  const of = new Map<number, number[]>();
  ends.forEach(({ node }, i) => {
    const list = of.get(node);
    if (list) list.push(i);
    else of.set(node, [i]);
  });
  const out = new Array<number>(ends.length).fill(0);
  for (const [node, list] of of) {
    list.sort(
      (i, j) =>
        (ends[i]?.towards ?? 0) - (ends[j]?.towards ?? 0) || (rank[i] ?? 0) - (rank[j] ?? 0) || i - j,
    );
    const at = places(node, list.length);
    list.forEach((i, k) => {
      out[i] = at[k] ?? 0;
    });
  }
  return out;
}

/** Puts the lanes of a line one under the other where there is room for all: fewer turns. */
function straighten(lanes: readonly Slot[][], rows: readonly Slot[][]): void {
  for (let round = 0; round < 3; round++) {
    for (const lane of lanes) {
      if (lane.length < 2) continue;
      // What is free for all of them, between their neighbours of each row.
      let from = -Infinity;
      let to = Infinity;
      let sum = 0;
      for (const s of lane) {
        const row = rows[s.column] ?? [];
        const [l, r] = [row[s.order - 1], row[s.order + 1]];
        if (l) from = Math.max(from, l.y + l.height / 2 + GAP.lane);
        if (r) to = Math.min(to, r.y - r.height / 2 - GAP.lane);
        sum += s.y;
      }
      if (from > to) continue;
      const x = Math.max(from, Math.min(to, sum / lane.length));
      for (const s of lane) s.y = x;
    }
  }
}
