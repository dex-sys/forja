// What is drawn of the calls around a function (S2-19): each function opened by hand as a box, in
// the column it was opened into, and the calls among all of them. Pure: it runs in the drawing
// worker.
import type { CallEdge, CallNode } from '@shared/protocol';
import { functionTitle, linesOf, notesOf, type CallGraph, type CallsBox } from './calls-model';
import { spelled } from './export-html';
import { layoutGraph } from './layout';
import { BOX_WIDTH, classOf, GAPS, pairsOf } from './model';
import { widthOf } from './text-width';

export interface EgoInput {
  /** The functions on screen, the one it started from among them. */
  readonly nodes: readonly CallNode[];
  /** The column of each. */
  readonly columns: readonly number[];
  /** The calls among them, by their index. */
  readonly edges: readonly CallEdge[];
  /** The index of the function it started from. */
  readonly start: number;
}

export type EgoDrawing = CallGraph;

/** The row under a box's texts for the buttons that open its sides. */
export const SIDES_HEIGHT = 26;
/** Padding and border, and a pixel to spare: a text that just fits would get an ellipsis. */
const PAD = 23;

/** A function's title says its parameters: two of one name may be side by side. */
export const egoTitle = (node: CallNode): string => `${functionTitle(node)}${node.params}`;

/** Its class: with the package for those that are not the app's own code. */
export const egoSubtitle = (node: CallNode): string =>
  node.library || !node.inApp ? classOf(node) : node.owner;

function sizeOf(title: string, subtitle: string, notes: readonly string[]) {
  const longest = Math.max(
    widthOf(spelled(title), 7.8),
    widthOf(spelled(subtitle), 7.2),
    ...notes.map((note) => note.length * 6.3),
  );
  return {
    width: Math.ceil(Math.min(BOX_WIDTH.max, Math.max(BOX_WIDTH.min, longest + PAD))),
    height: 49 + (notes.length > 0 ? 9 + 15 * notes.length : 0) + SIDES_HEIGHT,
  };
}

export function buildEgo({ nodes, columns, edges: calls, start }: EgoInput): EgoDrawing {
  const ways = new Map<string, { from: number; to: number; calls: CallEdge[] }>();
  // Which other boxes call each one, and which it calls.
  const into = nodes.map(() => new Set<number>());
  const out = nodes.map(() => new Set<number>());
  for (const edge of calls) {
    const { from, to } = edge;
    const key = `${String(from)} ${String(to)}`;
    const way = ways.get(key);
    if (way) way.calls.push(edge);
    else ways.set(key, { from, to, calls: [edge] });
    if (from !== to) {
      into[to]?.add(from);
      out[from]?.add(to);
    }
  }
  const edges = [...ways.values()];
  const side = (total: number, shown: number) => ({
    total,
    left: total < 0 ? -1 : Math.max(0, total - shown),
  });
  const sized = nodes.map((node, i) => {
    const title = egoTitle(node);
    const subtitle = egoSubtitle(node);
    const notes = notesOf(node);
    return {
      id: node.id,
      kind: 'function' as const,
      side: 'own' as const,
      nodes: [i],
      group: null,
      title,
      subtitle,
      notes,
      library: node.library,
      open: false,
      search: `${classOf(node)}.${node.name}`,
      grid: false,
      start: i === start,
      sides: {
        callers: side(node.callers, into[i]?.size ?? 0),
        callees: side(node.callees, out[i]?.size ?? 0),
      },
      ...sizeOf(title, subtitle, notes),
    };
  });
  const pairs = pairsOf(edges, columns);
  const placed = layoutGraph(
    sized.map((box, i) => ({
      id: String(i),
      width: box.width,
      height: box.height,
      column: columns[i] ?? 0,
    })),
    pairs.map((p) => ({ from: String(p.a), to: String(p.b) })),
    GAPS,
  );
  const boxes: CallsBox[] = sized.map((box, i) => ({
    ...box,
    ...(placed.nodes[i] ?? { x: 0, y: 0 }),
  }));
  const lines = linesOf(boxes, edges, pairs, placed.edges);
  return {
    boxes,
    lines,
    edges: edges.map(({ from, to }) => ({ from, to })),
    nodes,
    calls,
    origin: start,
    heading: null,
    // A line that bows past the last column, and its label, stay inside.
    width: Math.max(placed.width, ...lines.map((l) => l.label.x + 60)),
    height: placed.height,
  };
}
