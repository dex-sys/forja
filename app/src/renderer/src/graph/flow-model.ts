// What is drawn of a method's flow graph (S2-17): each block as a box with its code and tags, and
// each way between them as a line. Pure: it runs in the drawing worker.
import type { FlowView } from '@shared/flow';
import type { FlowBlock, FlowEdge, MethodCfgResult } from '@shared/protocol';
import { formatCount } from '../format';
import { strings } from '../strings';
import { spelled } from './export-html';
import { layoutFlow, type FlowLink } from './flow-layout';
import type { Point } from './layout';
import { widthOf } from './text-width';
import type { Rect, Size } from './view-math';

/** A character of the code font, at 12 px, and a line of it. */
const CELL = 7.2;
export const LINE = 18;
/** Padding and border, both sides: what FlowPane.module.css gives a block. */
const PAD = { x: 22, y: 16 };
/** A block's text is this wide at least and at most. */
const WIDTH = { min: 96, max: 480 };
/** A box of a graph, not a listing. */
export const MAX_LINES = 30;
/**
 * What is kept of one line: more than the widest box shows, and as much as a search's place
 * keeps, so that a line cut here is still found in the code (resolvePlace).
 */
export const MAX_TEXT = 240;
/** A character of a tag, its padding, and what of the box stays free beside the widest. */
const TAG = { cell: 7, pad: 12, free: 56, right: 8 };
/** The least a way out of a block has of its side, however many there are. */
const WAY = 8;

export interface FlowText {
  readonly text: string;
  readonly view: FlowView;
  /** Where it is in the class's code of that view. */
  readonly start: number;
}

export interface FlowBox extends Rect {
  /** The block's offset: the same in both views. */
  readonly id: string;
  readonly lines: readonly FlowText[];
  /** Lines not shown, and the line shown after them: the last, whose condition yes and no are of. */
  readonly more: number;
  readonly gap: number;
  /** What is said above the box, in order, and whole where it is cut or short. */
  readonly tags: readonly string[];
  readonly tagTitle: string;
  /** The most the tag takes. */
  readonly tagWidth: number;
  readonly start: boolean;
  readonly end: boolean;
  /** A loop comes back to it. */
  readonly loop: boolean;
}

export type FlowKind = 'yes' | 'no' | 'jump' | 'plain' | 'throws';

export interface FlowWay {
  /** Indices of the boxes. */
  readonly from: number;
  readonly to: number;
  readonly kind: FlowKind;
  /** It closes a loop. */
  readonly loop: boolean;
  readonly path: string;
  readonly heads: string;
  readonly label: (Point & { readonly text: string }) | null;
}

export interface FlowDrawing extends Size {
  readonly methodId: string;
  readonly view: FlowView;
  readonly classId: string;
  /** The index of the box it starts in: the entry. */
  readonly origin: number;
  readonly boxes: readonly FlowBox[];
  readonly lines: readonly FlowWay[];
  /** Blocks the engine left out. */
  readonly left: number;
}

/**
 * The kind of a way. Yes and no are only what the engine says the condition shown is worth: the
 * bytecode often jumps when the Java condition is false.
 */
function kindOf({ kind, holds }: FlowEdge): FlowKind {
  if (kind === 'exception') return 'throws';
  if (holds === true) return 'yes';
  if (holds === false) return 'no';
  return kind === 'taken' ? 'jump' : 'plain';
}

/** Which way out goes on the left when nothing else decides: yes first, no last. */
const RANK: Readonly<Record<FlowKind, number>> = { yes: 0, plain: 1, jump: 2, no: 3, throws: 4 };

/** A switch's key: as the smali writes it when it is a resource id or the like. */
function keyText(key: string): string {
  const n = Number(key);
  if (!Number.isFinite(n) || Math.abs(n) <= 0xffff) return key;
  return `${n < 0 ? '-' : ''}0x${Math.abs(n).toString(16)}`;
}

const shortName = (name: string) => name.slice(name.lastIndexOf('.') + 1);

/** What arrives at a block, for its tags. */
interface Arrives {
  readonly cases: string[];
  otherwise: boolean;
  readonly caught: string[];
  all: boolean;
  loop: boolean;
}

function tagsOf(
  block: FlowBlock,
  at: number,
  view: FlowView,
  arrives: Arrives | undefined,
): { readonly tags: string[]; readonly title: string } {
  const tags: string[] = [];
  const whole: string[] = [];
  const add = (tag: string, title = tag) => {
    tags.push(tag);
    whole.push(title);
  };
  const words = strings.flow.tags;
  if (at === 0) add(words.start);
  if (arrives) {
    const { cases, otherwise, caught, all, loop } = arrives;
    if (cases.length > 0) add(words.cases(cases.map(keyText).join(', ')));
    if (otherwise) add(words.otherwise);
    if (caught.length > 0) {
      const names = [...new Set(caught)];
      add(words.catches(names.map(shortName).join(', ')), words.catches(names.join(', ')));
    }
    if (all) add(words.catchAll);
    if (loop) add(words.loop);
  }
  if (block.exit) add(words.end);
  if (view === 'java' && block.lines.some((line) => line.view === 'smali')) add(words.smali);
  return { tags, title: whole.join(', ') };
}

/** `text`, cut where no box would show it, without cutting a character in two. */
function cut(text: string): string {
  if (text.length <= MAX_TEXT) return text;
  const last = text.charCodeAt(MAX_TEXT - 1);
  // The box's own ellipsis says there is more: the text stays a part of the line.
  return text.slice(0, last >= 0xd800 && last < 0xdc00 ? MAX_TEXT + 1 : MAX_TEXT);
}

export function buildFlow(result: MethodCfgResult): FlowDrawing {
  const { blocks, edges, view } = result;
  const arrives: (Arrives | undefined)[] = blocks.map(() => undefined);
  const outs = blocks.map(() => 0);
  for (const edge of edges) {
    outs[edge.from] = (outs[edge.from] ?? 0) + 1;
    const at = (arrives[edge.to] ??= {
      cases: [],
      otherwise: false,
      caught: [],
      all: false,
      loop: false,
    });
    if (edge.back) at.loop = true;
    if (edge.kind === 'case') for (const key of edge.labels) at.cases.push(key);
    if (edge.kind === 'default') at.otherwise = true;
    if (edge.kind === 'exception') {
      for (const name of edge.labels) {
        if (name === 'any') at.all = true;
        else at.caught.push(name);
      }
    }
  }

  const sized = blocks.map((block, i) => {
    const all = block.lines;
    const long = all.length > MAX_LINES;
    // Cut by the engine too, its last line is not here to be shown.
    const gap = long && block.more === 0 ? MAX_LINES - 1 : Math.min(all.length, MAX_LINES);
    const lines = (long && block.more === 0 ? [...all.slice(0, gap), ...all.slice(-1)] : all.slice(0, gap)).map(
      ({ text, view, start }) => ({ text: cut(text), view, start }),
    );
    const more = block.more + all.length - lines.length;
    const { tags, title } = tagsOf(block, i, view, arrives[i]);
    let widest = more > 0 ? widthOf(strings.flow.moreLines(more, formatCount(more)), CELL) : 0;
    for (const line of lines) widest = Math.max(widest, widthOf(spelled(line.text), CELL));
    // A pixel to spare: a line that just fits is drawn a hair wider, and would get an ellipsis.
    let width = Math.ceil(Math.max(WIDTH.min, Math.min(WIDTH.max, widest))) + 1 + PAD.x;
    const tag = tags.length > 0 ? widthOf(spelled(tags.join(', ')), TAG.cell) + TAG.pad : 0;
    // Room for the lines that leave, and for those that enter beside the tag.
    const ways = 24 + ((outs[i] ?? 0) - 1) * WAY;
    width = Math.max(width, Math.min(WIDTH.max + PAD.x, Math.max(tag && tag + TAG.free, ways)));
    const tagWidth = Math.min(tag, width - TAG.free);
    const height = (lines.length + (more > 0 ? 1 : 0)) * LINE + PAD.y;
    return {
      id: String(block.offset),
      width,
      height,
      lines,
      more,
      gap,
      tags,
      tagTitle: title,
      tagWidth: tags.length > 0 ? tagWidth : 0,
      start: i === 0,
      end: block.exit,
      loop: arrives[i]?.loop ?? false,
    };
  });

  const kinds = edges.map(kindOf);
  const labelled = (kind: FlowKind): kind is 'yes' | 'no' | 'jump' =>
    kind === 'yes' || kind === 'no' || kind === 'jump';
  const links: FlowLink[] = edges.map((edge, i) => ({
    from: edge.from,
    to: edge.to,
    back: edge.back,
    rank: RANK[kinds[i] ?? 'plain'],
    labelled: labelled(kinds[i] ?? 'plain'),
    throws: kinds[i] === 'throws',
  }));
  const layout = layoutFlow(
    sized.map((box) => ({
      width: box.width,
      height: box.height,
      // The tag is at the right, above the box: no arrowhead under it.
      clear: box.tags.length > 0 ? box.width - 2 * TAG.right - box.tagWidth : undefined,
    })),
    links,
  );

  return {
    methodId: result.methodId,
    view,
    classId: result.classId,
    origin: 0,
    boxes: sized.map((box, i) => ({ ...box, ...(layout.nodes[i] ?? { x: 0, y: 0 }) })),
    lines: edges.map((edge, i) => {
      const points = layout.edges[i] ?? [];
      const kind = kinds[i] ?? 'plain';
      const first = points[0];
      return {
        from: edge.from,
        to: edge.to,
        kind,
        loop: edge.back,
        // From the end they share, joined lines have their dashes in the same places.
        path: pathOf(layout.joined[i] ? [...points].reverse() : points),
        heads: headOf(points.at(-1)),
        label:
          first && labelled(kind)
            ? { x: first.x, y: first.y + 11, text: strings.flow.labels[kind] }
            : null,
      };
    }),
    width: layout.width,
    height: layout.height,
    left: result.left,
  };
}

/** Across and down only: each corner differs from the one before in one direction. */
function pathOf(points: readonly Point[]): string {
  let out = '';
  points.forEach((p, i) => {
    const before = points[i - 1];
    if (!before) out = `M${String(p.x)} ${String(p.y)}`;
    else if (p.y !== before.y) out += `V${String(p.y)}`;
    else if (p.x !== before.x) out += `H${String(p.x)}`;
  });
  return out;
}

/** An arrowhead pointing down, its tip on the block. */
const headOf = (tip: Point | undefined) =>
  tip ? `M${String(tip.x)} ${String(tip.y)}l-4 -8h8z` : '';
