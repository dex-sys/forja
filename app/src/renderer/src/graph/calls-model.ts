// What is drawn of the calls of a class (S2-18): the class's functions as boxes, the other classes
// folded to a box each, and the lines between them. Pure: it runs in the drawing worker.
import type { CallEdge, CallNode, ClassCallsResult, TracePoint } from '@shared/protocol';
import { formatCount } from '../format';
import { strings } from '../strings';
import { layoutGraph, type Point } from './layout';
import {
  classOf,
  GAPS,
  pairsOf,
  shape,
  sizeOf,
  type LabelPart,
  type Pair,
} from './model';
import type { Rect, Size } from './view-math';

export interface CallsFilter {
  /** The other classes' functions. */
  readonly others: boolean;
  /** Those of Android, Java and the libraries. */
  readonly libraries: boolean;
}

export const ALL_CALLS: CallsFilter = { others: true, libraries: true };

/** `own`: a function of the class. `in` calls into it, `out` is called by it. */
export type CallsSide = 'own' | 'in' | 'out';

export interface CallsBox extends Rect {
  /** A function's id (with its side in another class), or `class:<side>:<classId>`. */
  readonly id: string;
  /** A `class` box stands for the functions of another class, folded or over them. */
  readonly kind: 'function' | 'class';
  readonly side: CallsSide;
  /** The nodes it stands for, by index. */
  readonly nodes: readonly number[];
  /** The id of the box of its class, for a function of another class. */
  readonly group: string | null;
  readonly title: string;
  readonly subtitle: string;
  readonly notes: readonly string[];
  readonly library: boolean;
  /** A `class` box with its functions under it. */
  readonly open: boolean;
  /** What Find looks in. */
  readonly search: string;
  /** Of the functions with no calls to show, under the rest. */
  readonly grid: boolean;
  /** The function a graph was opened from (S2-19). */
  readonly start?: boolean;
  /** How many functions are on each side of one that is opened by hand (S2-19). */
  readonly sides?: CallsSides;
}

export interface BoxSide {
  /** All that call it, or that it calls, but itself; -1 while not counted. */
  readonly total: number;
  /** Of them, those not on screen; -1 while not counted. */
  readonly left: number;
}

export interface CallsSides {
  readonly callers: BoxSide;
  readonly callees: BoxSide;
}

export interface CallsLine {
  /** The boxes it joins: `a` is on the left of `b`, or in its column. */
  readonly a: number;
  readonly b: number;
  readonly path: string;
  readonly heads: string;
  readonly label: Point;
  /** Empty when there is nothing to say of it. */
  readonly parts: readonly LabelPart[];
  /** None of its calls is certain: drawn dashed. */
  readonly possible: boolean;
  /** Where the first of its calls is made; null if none says. */
  readonly place: TracePoint | null;
}

/** What is drawn of calls: of a class (S2-18) or around a function (S2-19). */
export interface CallGraph extends Size {
  readonly boxes: readonly CallsBox[];
  readonly lines: readonly CallsLine[];
  /** Which box has a line to which, one for each way. */
  readonly edges: readonly { readonly from: number; readonly to: number }[];
  /** All of the engine's, hidden ones too: what the details say. */
  readonly nodes: readonly CallNode[];
  readonly calls: readonly CallEdge[];
  /** The index of the box it starts in. */
  readonly origin: number;
  /** Where the title of the functions with no calls goes; null with none. */
  readonly heading: Point | null;
}

export interface CallsDrawing extends CallGraph {
  readonly classId: string;
  readonly filter: CallsFilter;
  /** How many functions the filter's toggles hid. */
  readonly hidden: number;
  readonly left: number;
  readonly partial: boolean;
}

/** Between a class box and the functions under it. */
const MEMBER_GAP = 8;
const GRID = { gap: 24, rowGap: 24, heading: 32, width: 880 };

/** The text of a function's box: the class is said by the tab, or by the box over it. */
export const functionTitle = (node: CallNode): string =>
  node.kind === 'constructor' ? strings.trace.constructed(node.name) : node.name;

export function notesOf(node: CallNode): string[] {
  const notes: string[] = node.notes.map((note) => strings.calls.notes[note]);
  if (node.implementations > 0) notes.push(strings.calls.notes.many(node.implementations));
  return notes;
}

interface Group {
  readonly id: string;
  readonly side: 'in' | 'out';
  readonly classId: string;
  readonly members: number[];
}

/** A box, or a class's box with its functions: what the layout places as one. */
interface Unit {
  readonly column: number;
  readonly boxes: Omit<CallsBox, 'x' | 'y' | 'width' | 'height'>[];
  readonly sizes: Size[];
  readonly width: number;
  readonly height: number;
}

function unitOf(column: number, boxes: Unit['boxes'], sizes: Size[]): Unit {
  const width = Math.max(...sizes.map((s) => s.width));
  const height = sizes.reduce((h, s) => h + s.height, MEMBER_GAP * (sizes.length - 1));
  return { column, boxes, sizes, width, height };
}

/**
 * Each function's column: its longest way from those that no other function of the class calls,
 * without the calls that close a cycle. `own` in the order of the code.
 */
export function callColumns(
  own: readonly number[],
  edges: readonly { readonly from: number; readonly to: number }[],
): ReadonlyMap<number, number> {
  const mine = new Set(own);
  const out = new Map<number, number[]>(own.map((i) => [i, []]));
  const called = new Set<number>();
  for (const { from, to } of edges) {
    if (from === to || !mine.has(from) || !mine.has(to)) continue;
    out.get(from)?.push(to);
    called.add(to);
  }
  // Depth first from the roots: a call to a function still open closes a cycle.
  const state = new Map<number, 'open' | 'done'>();
  const order: number[] = [];
  const cut = new Set<string>();
  for (const root of [...own.filter((i) => !called.has(i)), ...own]) {
    if (state.has(root)) continue;
    state.set(root, 'open');
    const stack = [{ at: root, next: 0 }];
    for (let top = stack.at(-1); top; top = stack.at(-1)) {
      const to = out.get(top.at)?.[top.next++];
      if (to === undefined) {
        state.set(top.at, 'done');
        order.push(top.at);
        stack.pop();
      } else if (!state.has(to)) {
        state.set(to, 'open');
        stack.push({ at: to, next: 0 });
      } else if (state.get(to) === 'open') {
        cut.add(`${String(top.at)} ${String(to)}`);
      }
    }
  }
  const column = new Map<number, number>(own.map((i) => [i, 0]));
  for (const from of order.reverse()) {
    for (const to of out.get(from) ?? []) {
      if (cut.has(`${String(from)} ${String(to)}`)) continue;
      column.set(to, Math.max(column.get(to) ?? 0, (column.get(from) ?? 0) + 1));
    }
  }
  return column;
}

/** What a line says of the calls one way, if all of them say the same; else nothing. */
function partOf(calls: readonly CallEdge[]): Omit<LabelPart, 'arrow'> | null {
  const parts = calls.map((e): Omit<LabelPart, 'arrow'> | null => {
    if (e.kind === 'implementation') {
      return { text: strings.calls.implementedBy, code: false, possible: false };
    }
    if (e.through) {
      return { lead: strings.calls.through, text: e.through, code: true, possible: !e.certain };
    }
    return e.certain ? null : { text: strings.trace.possible, code: false, possible: false };
  });
  const [first = null] = parts;
  const same = JSON.stringify(first);
  return parts.every((p) => JSON.stringify(p) === same) ? first : null;
}

/** The calls from one box to another. */
export interface BoxWay {
  readonly from: number;
  readonly to: number;
  readonly calls: readonly CallEdge[];
}

/** A line for each pair of boxes with calls, along the points the layout gave it. */
export function linesOf(
  boxes: readonly CallsBox[],
  ways: readonly BoxWay[],
  pairs: readonly Pair[],
  routes: readonly (readonly Point[])[],
): CallsLine[] {
  return pairs.flatMap((pair, i) => {
    const a = boxes[pair.a];
    const b = boxes[pair.b];
    if (!a || !b) return [];
    const list = pair.edges.flatMap((e) => ways[e] ?? []);
    // The layout knows of a class's box and its functions as one: the line goes to its own.
    const points = [...(routes[i] ?? [])];
    if (points.length > 1) {
      points[0] = { x: a.x + a.width, y: a.y + a.height / 2 };
      points[points.length - 1] = { x: b.x, y: b.y + b.height / 2 };
    }
    const { path, atA, atB, label } = shape(a, b, points);
    const toB = list.some((w) => w.to === pair.b);
    const toA = pair.a !== pair.b && list.some((w) => w.to === pair.a);
    const down = a.y < b.y;
    const [forth, back] = a.x !== b.x ? ['→', '←'] : down ? ['↓', '↑'] : ['↑', '↓'];
    const both = list.length > 1;
    const parts = list
      .flatMap((way) => {
        const part = partOf(way.calls);
        return part ? [{ ...part, arrow: both ? (way.from === pair.a ? forth : back) : '' }] : [];
      })
      .sort((p, q) => Number(p.arrow === back) - Number(q.arrow === back));
    return {
      a: pair.a,
      b: pair.b,
      path,
      heads: [...(toB ? [atB] : []), ...(toA ? [atA] : [])].join(' '),
      label,
      parts,
      possible: list.every((w) => w.calls.every((e) => !e.certain)),
      place: list.flatMap((w) => w.calls).find((e) => e.places.length > 0)?.places[0] ?? null,
    };
  });
}

export function buildCalls(
  result: ClassCallsResult,
  filter: CallsFilter,
  open: ReadonlySet<string>,
): CallsDrawing {
  const { nodes, edges: calls, classId } = result;
  const isOwn = (i: number) => nodes[i]?.inApp === true && nodes[i].classId === classId;
  const shown = (i: number) => {
    const node = nodes[i];
    return !!node && (isOwn(i) || (filter.others && (filter.libraries || !node.library)));
  };
  const own = nodes.flatMap((_, i) => (isOwn(i) ? [i] : []));
  // Those with no call at all go apart: not those whose calls a filter hides.
  const linked = new Set(calls.flatMap((e) => [e.from, e.to]));

  // The other classes, each on the side of its calls: a function may be on both.
  const groups = new Map<string, Group>();
  const join = (side: 'in' | 'out', i: number) => {
    const of = nodes[i]?.classId ?? '';
    const id = `class:${side}:${of}`;
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { id, side, classId: of, members: [] }));
    if (!group.members.includes(i)) group.members.push(i);
    return id;
  };
  const visible = calls.filter((e) => shown(e.from) && shown(e.to));
  // In the order of the nodes, whatever the order of the edges.
  const sides = { in: new Set<number>(), out: new Set<number>() };
  for (const e of visible) {
    if (!isOwn(e.from)) sides.in.add(e.from);
    if (!isOwn(e.to)) sides.out.add(e.to);
  }
  for (const side of ['in', 'out'] as const) {
    for (const i of [...sides[side]].sort((a, b) => a - b)) join(side, i);
  }

  const columns = callColumns(own, calls);
  const last = Math.max(0, ...columns.values());

  const functionBox = (i: number, side: CallsSide, group: string | null, grid: boolean) => {
    const node = nodes[i];
    const title = node ? functionTitle(node) : '';
    const subtitle = node?.params ?? '';
    const notes = node ? notesOf(node) : [];
    const box: Unit['boxes'][number] = {
      id: side === 'own' ? (node?.id ?? '') : `${side}:${node?.id ?? ''}`,
      kind: 'function',
      side,
      nodes: [i],
      group,
      title,
      subtitle,
      notes,
      library: node?.library === true,
      open: false,
      search: node ? `${classOf(node)}.${node.name}` : '',
      grid,
    };
    return { box, size: sizeOf(title, subtitle, notes) };
  };

  const units: Unit[] = own
    .filter((i) => linked.has(i))
    .map((i) => {
      const { box, size } = functionBox(i, 'own', null, false);
      return unitOf(columns.get(i) ?? 0, [box], [size]);
    });
  for (const group of groups.values()) {
    const first = nodes[group.members[0] ?? -1];
    if (!first) continue;
    const many = group.members.length;
    const subtitle =
      group.side === 'in'
        ? strings.calls.callIt(many, formatCount(many))
        : strings.calls.called(many, formatCount(many));
    const unfolded = open.has(group.id);
    const head: Unit['boxes'][number] = {
      id: group.id,
      kind: 'class',
      side: group.side,
      nodes: group.members,
      group: null,
      title: first.owner,
      subtitle,
      notes: [],
      library: first.library,
      open: unfolded,
      search: classOf(first),
      grid: false,
    };
    const members = unfolded
      ? group.members.map((i) => functionBox(i, group.side, group.id, false))
      : [];
    units.push(
      unitOf(
        group.side === 'in' ? -1 : last + 1,
        [head, ...members.map((m) => m.box)],
        [sizeOf(head.title, subtitle, []), ...members.map((m) => m.size)],
      ),
    );
  }

  // Which box stands for a node on each side.
  const flat = units.flatMap((unit, u) => unit.boxes.map((box) => ({ box, unit: u })));
  const indexOf = new Map(flat.map(({ box }, i) => [box.id, i]));
  const boxAt = (i: number, side: 'in' | 'out'): number | undefined => {
    const node = nodes[i];
    if (!node) return undefined;
    if (isOwn(i)) return indexOf.get(node.id);
    const group = `class:${side}:${node.classId}`;
    return indexOf.get(open.has(group) ? `${side}:${node.id}` : group);
  };
  const ways = new Map<string, { from: number; to: number; calls: CallEdge[] }>();
  for (const e of visible) {
    const from = boxAt(e.from, 'in');
    const to = boxAt(e.to, 'out');
    if (from === undefined || to === undefined) continue;
    const key = `${String(from)} ${String(to)}`;
    const way = ways.get(key);
    if (way) way.calls.push(e);
    else ways.set(key, { from, to, calls: [e] });
  }
  const edges = [...ways.values()];
  const columnOf = flat.map(({ unit }) => units[unit]?.column ?? 0);
  const pairs = pairsOf(edges, columnOf);
  const placed = layoutGraph(
    units.map((unit, u) => ({
      id: String(u),
      width: unit.width,
      height: unit.height,
      column: unit.column,
    })),
    pairs.map((p) => ({ from: String(flat[p.a]?.unit), to: String(flat[p.b]?.unit) })),
    GAPS,
  );

  const boxes: CallsBox[] = [];
  units.forEach((unit, u) => {
    const at = placed.nodes[u] ?? { x: 0, y: 0 };
    let y = at.y;
    unit.boxes.forEach((box, k) => {
      const height = unit.sizes[k]?.height ?? 0;
      boxes.push({ ...box, x: at.x, y, width: unit.width, height });
      y += height + MEMBER_GAP;
    });
  });

  // The functions with no call at all, in a grid under the rest.
  const alone = own.filter((i) => !linked.has(i)).map((i) => functionBox(i, 'own', null, true));
  let { width, height } = placed;
  let heading: Point | null = null;
  if (alone.length > 0) {
    const cell = Math.max(...alone.map((a) => a.size.width));
    const room = Math.max(width, GRID.width);
    const across = Math.max(1, Math.floor((room + GRID.gap) / (cell + GRID.gap)));
    heading = { x: 0, y: height > 0 ? height + GRID.gap : 0 };
    let y = heading.y + GRID.heading;
    for (let row = 0; row < alone.length; row += across) {
      const line = alone.slice(row, row + across);
      const tall = Math.max(...line.map((a) => a.size.height));
      line.forEach(({ box, size }, c) => {
        boxes.push({ ...box, x: c * (cell + GRID.gap), y, width: cell, height: size.height });
      });
      y += tall + GRID.rowGap;
    }
    width = Math.max(width, Math.min(alone.length, across) * (cell + GRID.gap) - GRID.gap);
    height = y - GRID.rowGap;
  }

  const lines = linesOf(boxes, edges, pairs, placed.edges);

  // The first function of the class that none of its own calls, in the order of the code.
  const root = boxes.findIndex((b) => b.side === 'own' && !b.grid && b.x === firstColumn(boxes));
  return {
    classId,
    filter,
    hidden: nodes.filter((_, i) => !shown(i)).length,
    boxes,
    lines,
    edges: edges.map(({ from, to }) => ({ from, to })),
    nodes,
    calls,
    origin: Math.max(0, root),
    heading,
    // A line that bows past the last column, and its label, stay inside.
    width: Math.max(width, ...lines.map((l) => l.label.x + 60)),
    height,
    left: result.left,
    partial: result.partial,
  };
}

/** Where the class's first column is. */
const firstColumn = (boxes: readonly CallsBox[]): number =>
  Math.min(...boxes.filter((b) => b.side === 'own' && !b.grid).map((b) => b.x));

export interface CallsWay {
  readonly edge: CallEdge;
  /** The function at the other end. */
  readonly other: CallNode;
}

export interface CallsDetails {
  /** Null on the side where the graph knows nothing of the box: it is another class's. */
  readonly calledBy: readonly CallsWay[] | null;
  readonly calls: readonly CallsWay[] | null;
}

/** Every call to and of the functions of box `i`, the filtered ones too. */
export function detailsOf(drawing: CallGraph, i: number): CallsDetails {
  const box = drawing.boxes[i];
  const mine = new Set(box?.nodes);
  const ways = (end: 'from' | 'to'): CallsWay[] =>
    drawing.calls.flatMap((edge) => {
      const other = drawing.nodes[edge[end === 'to' ? 'from' : 'to']];
      return mine.has(edge[end]) && other ? [{ edge, other }] : [];
    });
  return {
    calledBy: box?.side === 'in' ? null : ways('to'),
    calls: box?.side === 'out' ? null : ways('from'),
  };
}

/** Why the details of box `i` have no calls one way: that nobody calls it is not always so. */
export function noneOf(
  drawing: CallGraph & { readonly partial?: boolean },
  i: number,
  side: keyof CallsDetails,
): string {
  const words = strings.calls;
  const box = drawing.boxes[i];
  const notes = drawing.nodes[box?.nodes[0] ?? -1]?.notes ?? [];
  // Opened by hand, there may be some that are not on screen, or not counted yet.
  const total = box?.sides?.[side === 'calls' ? 'callees' : 'callers'].total;
  if (total !== undefined && total !== 0) return strings.ego.noneShown;
  if (side === 'calledBy' && notes.includes('shared')) return words.nobodyNamed;
  if (notes.includes('cut')) return words.notDrawn;
  if (side === 'calls') return words.nothing;
  return drawing.partial ? words.nobodyRead : words.nobody;
}

/** A row of the details: a place of a call, or the call itself if it has none. */
export interface CallsRow {
  readonly way: CallsWay;
  readonly point: TracePoint | null;
  /** Which of the call's places it is. */
  readonly nth: number;
}

export const rowsOf = (ways: readonly CallsWay[]): CallsRow[] =>
  ways.flatMap((way): CallsRow[] =>
    way.edge.places.length > 0
      ? way.edge.places.map((point, nth) => ({ way, point, nth }))
      : [{ way, point: null, nth: 0 }],
  );

/** Whether there is a flow graph of it to show: code of the app's own. */
export const hasFlow = (node: CallNode): boolean =>
  node.inApp && !node.notes.includes('abstract') && !node.notes.includes('native');
