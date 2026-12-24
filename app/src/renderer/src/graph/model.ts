// From a trace to what is drawn (S3-16): the size and texts of each box, the lines and their
// labels. Pure: buildDrawing runs in a worker, away from the window.
import {
  TRACE_MAX,
  type TraceCut,
  type TraceEdge,
  type TraceNode,
  type TracePoint,
  type TraceResult,
} from '@shared/protocol';
import { formatCount } from '../format';
import { strings } from '../strings';
import { codeLabel, isUnseen } from '../ui/odd-chars';
import { columnsOf } from './columns';
import { filterGraph, hiddenWays, type Filter, type Graph, type HiddenWays } from './filter';
import { layoutGraph, type Layout, type LayoutOptions, type Point } from './layout';
import type { Rect } from './view-math';

export const BOX_WIDTH = { min: 120, max: 280 };
export const GAPS: LayoutOptions = { columnGap: 160, rowGap: 24 };

export interface Box {
  readonly node: TraceNode;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One way of a line's label. */
export interface LabelPart {
  /** The app's words before `text`. */
  readonly lead?: string;
  /** `→` or `←` (`↓`, `↑` in a column) on a line that goes both ways; else ''. */
  readonly arrow: string;
  readonly text: string;
  /** `text` is a field's name, from the APK. */
  readonly code: boolean;
  readonly possible: boolean;
}

/** The line between two boxes, for all the edges between them. */
export interface Line {
  /** The boxes it joins: `a` is on the left of `b`, or in its column. */
  readonly a: number;
  readonly b: number;
  /** Indexes of its edges in the drawing's. */
  readonly edges: readonly number[];
  readonly path: string;
  /** Its arrowheads, as triangles to fill. */
  readonly heads: string;
  readonly label: Point;
  readonly parts: readonly LabelPart[];
  /** None of its edges is certain: drawn dashed. */
  readonly possible: boolean;
}

export interface Drawing {
  readonly filter: Filter;
  /** How many nodes the filter's toggles hid. */
  readonly hidden: number;
  /** How many ways of each box the filter hid. */
  readonly hiddenWays: readonly HiddenWays[];
  readonly boxes: readonly Box[];
  readonly edges: readonly TraceEdge[];
  readonly lines: readonly Line[];
  readonly width: number;
  readonly height: number;
  /** The box of the start. */
  readonly origin: number;
  /** What the limit of the trace left out, of all of it and not only of what is drawn. */
  readonly limited: Limited | null;
}

export interface Limited {
  /** The most functions the trace may have, and how many ways out of them it left. */
  readonly limit: number;
  readonly left: number;
  /** Whether it has that many. With fewer, only one branch was followed. */
  readonly reached: boolean;
  /** Whether a graph may have more than this one: see TRACE_MAX. */
  readonly room: boolean;
}

/** The functions a node's limit left out. */
export const leftOut = (node: TraceNode): number =>
  node.cuts.reduce((n, c) => n + (c.why === 'limit' ? c.count : 0), 0);

function limitedOf({ nodes, limit }: TraceResult): Limited | null {
  const left = nodes.reduce((n, node) => n + leftOut(node), 0);
  if (left === 0) return null;
  return { limit, left, reached: nodes.length >= limit, room: nodes.length < TRACE_MAX };
}

/** A name from the APK for an attribute, where nothing can mark it: the unseen spelled out. */
export function plainText(text: string): string {
  return Array.from(text, (c) => (isUnseen(c) ? codeLabel(c.codePointAt(0) ?? 0) : c)).join('');
}

/** What names a function or a field: a trace's node and a call graph's have it. */
export type Named = Pick<
  TraceNode,
  'kind' | 'name' | 'owner' | 'packageName' | 'library' | 'params'
>;

/** The box's first line. A library's function says whose it is: its class is not the second. */
export function titleOf(node: Named): string {
  if (node.kind === 'constructor') return strings.trace.constructed(node.name);
  return node.library ? `${node.owner}.${node.name}` : node.name;
}

/** The function with its class, where no second line says it: two of one name must be told apart. */
export const pathOf = (node: Named): string =>
  node.kind === 'constructor' ? titleOf(node) : `${node.owner}.${node.name}`;

export const subtitleOf = (node: Named): string =>
  node.library ? node.packageName : node.owner;

/** The class with its package. */
export const classOf = (node: Named): string =>
  node.packageName ? `${node.packageName}.${node.owner}` : node.owner;

/** All of it, for the tooltip of a box whose texts may be cut. */
export function fullName(node: Named): string {
  return plainText(`${titleOf(node)}${node.params ?? ''} · ${classOf(node)}`);
}

/** Where the value goes on, or comes from, and was not followed. The rest are its true ends. */
export function isCut({ why }: TraceCut): boolean {
  const ends = ['noCallers', 'outsideCaller', 'neverWritten', 'noImplementation'];
  return !ends.includes(why);
}

/** The ways that were not followed, but for the limit's: `limitText` says those. */
export const cutPaths = (boxes: readonly Box[]): number =>
  boxes.reduce(
    (n, { node }) => n + node.cuts.filter((c) => isCut(c) && c.why !== 'limit').length,
    0,
  );

/** What the limit left out, in words. */
export function limitText({ limit, left, reached, room }: Limited): string {
  if (!room) return strings.trace.atMost(formatCount(TRACE_MAX), formatCount(left));
  if (reached) return strings.trace.atLimit(formatCount(limit), formatCount(left));
  return strings.trace.notShown(left, formatCount(left));
}

export function cutText({ why, count }: TraceCut): string {
  if (why === 'limit') return strings.trace.cuts.limit(count);
  const texts: Partial<Record<string, string | ((n: number) => string)>> = strings.trace.cuts;
  const text = texts[why];
  return typeof text === 'string' ? text : strings.trace.cuts.other;
}

/** What a way carries: `argument 1`, `the object`, `returned`, or a field's name. */
export function wayText(edge: TraceEdge): { readonly text: string; readonly code: boolean } {
  if (edge.way === 'return') return { text: strings.trace.returned, code: false };
  if (edge.way === 'field') {
    return edge.field
      ? { text: edge.field, code: true }
      : { text: strings.trace.field, code: false };
  }
  if (edge.arg === 0) return { text: strings.trace.object, code: false };
  const text = edge.arg > 0 ? strings.trace.argument(edge.arg) : strings.trace.someArgument;
  return { text, code: false };
}

/**
 * A box as wide as its longest text, by the characters' width of each font, and as tall as its
 * lines (TracePane.module.css): the layout needs both before anything is drawn.
 */
export function boxSize(node: TraceNode): { width: number; height: number } {
  return sizeOf(titleOf(node), subtitleOf(node), node.cuts.map(cutText));
}

/** The size of a box with those two lines and, under them, `notes`. */
export function sizeOf(
  title: string,
  subtitle: string,
  notes: readonly string[],
): { width: number; height: number } {
  const longest = Math.max(
    title.length * 7.8,
    subtitle.length * 7.2,
    ...notes.map((note) => note.length * 6.3),
  );
  return {
    width: Math.round(Math.min(BOX_WIDTH.max, Math.max(BOX_WIDTH.min, longest + 24))),
    height: 49 + (notes.length > 0 ? 9 + 15 * notes.length : 0),
  };
}

export interface Pair {
  readonly a: number;
  readonly b: number;
  readonly edges: number[];
}

/** The edges between each two boxes, `a` being the one of the lower column. */
export function pairsOf(
  edges: readonly { readonly from: number; readonly to: number }[],
  columns: readonly number[],
): Pair[] {
  const pairs = new Map<string, Pair>();
  edges.forEach((e, i) => {
    const swap = (columns[e.from] ?? 0) > (columns[e.to] ?? 0);
    const [a, b] = swap ? [e.to, e.from] : [e.from, e.to];
    const key = a < b ? `${String(a)} ${String(b)}` : `${String(b)} ${String(a)}`;
    const pair = pairs.get(key);
    if (pair) pair.edges.push(i);
    else pairs.set(key, { a, b, edges: [i] });
  });
  return [...pairs.values()];
}

const at = (p: Point) => `${String(p.x)} ${String(p.y)}`;

/** A cubic from `p` to `q` that leaves and arrives level. */
function level(p: Point, q: Point): string {
  if (p.y === q.y) return `L ${at(q)}`;
  const mid = (p.x + q.x) / 2;
  return `C ${at({ x: mid, y: p.y })}, ${at({ x: mid, y: q.y })}, ${at(q)}`;
}

/** An arrowhead whose point is at `p`, looking right (1) or left (-1). */
const head = (p: Point, way: 1 | -1) => `M ${at(p)} l ${String(-8 * way)} -4 v 8 z`;

/** The path of a line, the arrowheads it may have at each end, and where its label goes. */
export function shape(
  a: Rect,
  b: Rect,
  points: readonly Point[],
): {
  readonly path: string;
  readonly atA: string;
  readonly atB: string;
  readonly label: Point;
} {
  // Within a column, a line from side to side would cross the boxes: it bows out to the right.
  if (a === b || a.x === b.x) {
    const self = a === b;
    const p = { x: a.x + a.width, y: a.y + a.height / 2 - (self ? 8 : 0) };
    const q = { x: b.x + b.width, y: b.y + b.height / 2 + (self ? 8 : 0) };
    // The curve gets to 3/4 of the way: the middle of the gap, where the label has room.
    const bow = Math.max(p.x, q.x) + (self ? 40 : (GAPS.columnGap / 2) * (4 / 3));
    return {
      path: `M ${at(p)} C ${at({ x: bow, y: p.y })}, ${at({ x: bow, y: q.y })}, ${at(q)}`,
      atA: head(p, -1),
      atB: head(q, -1),
      label: { x: (p.x + q.x + 6 * bow) / 8, y: (p.y + q.y) / 2 },
    };
  }
  const [first = { x: 0, y: 0 }, second = first] = points;
  let path = `M ${at(first)}`;
  for (let i = 1; i < points.length; i++) {
    path += ` ${level(points[i - 1] ?? first, points[i] ?? first)}`;
  }
  return {
    path,
    atA: head(first, -1),
    atB: head(points.at(-1) ?? first, 1),
    label: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
  };
}

function partsOf(pair: Pair, edges: readonly TraceEdge[], boxes: readonly Box[]): LabelPart[] {
  const a = boxes[pair.a];
  const b = boxes[pair.b];
  const down = (a?.y ?? 0) < (b?.y ?? 0);
  const [forth, back] = a?.x !== b?.x ? ['→', '←'] : down ? ['↓', '↑'] : ['↑', '↓'];
  const list = pair.edges.flatMap((i) => edges[i] ?? []);
  const bothWays = list.some((e) => e.from !== list[0]?.from);
  const parts = new Map<string, LabelPart>();
  for (const e of list) {
    const part = {
      ...wayText(e),
      arrow: bothWays ? (e.from === pair.a ? forth : back) : '',
      possible: !e.certain,
    };
    parts.set(JSON.stringify(part), part);
  }
  // One way after the other: each has its row.
  return [...parts.values()].sort((p, q) => Number(p.arrow === back) - Number(q.arrow === back));
}

/** The drawing of `graph`, its boxes where `layout` put them. */
export function drawingFrom(
  graph: Graph & { readonly hidden: number; readonly hiddenWays?: readonly HiddenWays[] },
  pairs: readonly Pair[],
  layout: Layout,
  filter: Filter,
): Omit<Drawing, 'limited'> {
  const boxes: Box[] = graph.nodes.map((node, i) => ({
    node,
    ...boxSize(node),
    x: layout.nodes[i]?.x ?? 0,
    y: layout.nodes[i]?.y ?? 0,
  }));
  const lines: Line[] = pairs.flatMap((pair, i) => {
    const a = boxes[pair.a];
    const b = boxes[pair.b];
    if (!a || !b) return [];
    const list = pair.edges.flatMap((e) => graph.edges[e] ?? []);
    const { path, atA, atB, label } = shape(a, b, layout.edges[i] ?? []);
    const toB = list.some((e) => e.to === pair.b);
    const toA = pair.a !== pair.b && list.some((e) => e.to === pair.a);
    return {
      ...pair,
      path,
      heads: [...(toB ? [atB] : []), ...(toA ? [atA] : [])].join(' '),
      label,
      parts: partsOf(pair, graph.edges, boxes),
      possible: list.every((e) => !e.certain),
    };
  });
  return {
    filter,
    hidden: graph.hidden,
    hiddenWays: graph.hiddenWays ?? [],
    boxes,
    edges: graph.edges,
    lines,
    // A line that bows past the last column, and its label, stay inside.
    width: Math.max(layout.width, ...lines.map((l) => l.label.x + 60)),
    height: layout.height,
    origin: Math.max(0, graph.nodes.findIndex((n) => n.origin)),
  };
}

/** All of it takes a long time with thousands of functions: draw-client.ts runs it in a worker. */
export function buildDrawing(result: TraceResult, filter: Filter): Drawing {
  const graph = filterGraph(result, filter);
  const columns = columnsOf(graph);
  const pairs = pairsOf(graph.edges, columns);
  const placed = layoutGraph(
    graph.nodes.map((node, i) => ({ id: String(i), ...boxSize(node), column: columns[i] ?? 0 })),
    pairs.map((p) => ({ from: String(p.a), to: String(p.b) })),
    GAPS,
  );
  const ways = hiddenWays(result, graph);
  return {
    ...drawingFrom({ ...graph, hiddenWays: ways }, pairs, placed, filter),
    limited: limitedOf(result),
  };
}

/** How many ways into and out of each box, at once: a graph has thousands of both. */
export function wayCounts(drawing: {
  readonly boxes: readonly unknown[];
  readonly edges: readonly { readonly from: number; readonly to: number }[];
}): readonly { into: number; out: number }[] {
  const counts = drawing.boxes.map(() => ({ into: 0, out: 0 }));
  for (const { from, to } of drawing.edges) {
    const a = counts[from];
    const b = counts[to];
    if (a) a.out++;
    if (b) b.into++;
  }
  return counts;
}

/** The ways into box `i` (or out of it), each with the box at the other end. */
export function waysOf<E extends { readonly from: number; readonly to: number }, B>(
  drawing: { readonly edges: readonly E[]; readonly boxes: readonly B[] },
  i: number,
  side: 'in' | 'out',
): { readonly edge: E; readonly other: B }[] {
  return drawing.edges.flatMap((edge) => {
    if ((side === 'in' ? edge.to : edge.from) !== i) return [];
    const other = drawing.boxes[side === 'in' ? edge.from : edge.to];
    return other ? [{ edge, other }] : [];
  });
}

/**
 * Where "show in the code" goes for box `i`: where the value comes into it. A library has no code
 * of its own, and a node the engine gives no entry for: the first place that joins it to another.
 */
export function placeOf(drawing: Drawing, i: number): TracePoint | null {
  const node = drawing.boxes[i]?.node;
  if (!node) return null;
  if (!node.library && node.enter) return node.enter;
  const first = [...waysOf(drawing, i, 'in'), ...waysOf(drawing, i, 'out')].find(
    (w) => w.edge.places.length > 0,
  );
  return first?.edge.places[0] ?? null;
}
