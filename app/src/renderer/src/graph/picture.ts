// A graph as an image (S2-19): the whole of it as it is, not only what is in sight, in the colours,
// fonts and places of the screen. Paths and texts first, then either an SVG or a PNG of them. It
// runs in the drawing worker.
import { PNG_MAX_PIXELS, PNG_MAX_SIDE, type PictureFormat } from '@shared/picture';
import { resolveToken, type DesignTokens } from '@shared/design-tokens';
import json from '../../../../../docs/design-system/tokens.json';
import italicUrl from '../assets/fonts/jetbrains-mono-400-italic.woff2?url';
import codeUrl from '../assets/fonts/jetbrains-mono-400-normal.woff2?url';
import uiUrl from '../assets/fonts/ibm-plex-sans-latin-400-normal.woff2?url';
import mediumUrl from '../assets/fonts/ibm-plex-sans-latin-500-normal.woff2?url';
import { strings } from '../strings';
import { codeLabel, hasOdd, isUnseen } from '../ui/odd-chars';
import type { CallGraph, CallsBox } from './calls-model';
import { html, spelled, type Html } from './export-html';
import type { FlowBox, FlowDrawing, FlowWay } from './flow-model';
import { highlightLines, visible } from './highlight';
import { formatCount } from '../format';
import { cellsOf } from './text-width';

export type PictureSource =
  | { readonly kind: 'calls'; readonly drawing: CallGraph }
  | { readonly kind: 'ego'; readonly drawing: CallGraph }
  | { readonly kind: 'flow'; readonly drawing: FlowDrawing };

export interface Picture {
  /** The text of the SVG, or the bytes of the PNG. */
  readonly image: string | Uint8Array;
  /** Of the usual size: less than 100 when the graph is too big for it. */
  readonly percent: number;
}

const tokens = json as unknown as DesignTokens;
const color = (name: string) => resolveToken(tokens, tokens.semantic.color[name] ?? '');
const syntax = (name: string) => resolveToken(tokens, tokens.semantic.syntax[name] ?? '');

export const FAMILY = {
  ui: tokens.typography['font-ui'] ?? 'sans-serif',
  code: tokens.typography['font-code'] ?? 'monospace',
} as const;

export interface Run {
  readonly text: string;
  readonly color: string;
  /** A character of the APK's that is not ASCII: marked, and not by colour alone. */
  readonly odd?: boolean;
}

export type Shape =
  | {
      readonly d: string;
      readonly fill?: string;
      readonly stroke?: string;
      readonly width?: number;
      readonly dash?: string;
    }
  | {
      readonly x: number;
      /** Of the baseline. */
      readonly y: number;
      readonly runs: readonly Run[];
      readonly font: keyof typeof FAMILY;
      readonly size: number;
      readonly weight?: number;
      readonly italic?: boolean;
      readonly align?: 'middle' | 'end';
    };

export interface Scene {
  readonly width: number;
  readonly height: number;
  readonly shapes: readonly Shape[];
}

/** Around the graph: tags, arrowheads and labels stick out of it. */
const MARGIN = 24;
/** What a character of the UI font takes, and of the code font, by its size. */
const EACH = { ui: 0.53, code: 0.6 };
const size12 = { ui: 12 * EACH.ui, code: 12 * EACH.code };

const n = (value: number) => String(Math.round(value * 100) / 100);

function box(x: number, y: number, width: number, height: number, r = 4): string {
  return (
    `M ${n(x + r)} ${n(y)} H ${n(x + width - r)} Q ${n(x + width)} ${n(y)} ${n(x + width)} ${n(y + r)} ` +
    `V ${n(y + height - r)} Q ${n(x + width)} ${n(y + height)} ${n(x + width - r)} ${n(y + height)} ` +
    `H ${n(x + r)} Q ${n(x)} ${n(y + height)} ${n(x)} ${n(y + height - r)} ` +
    `V ${n(y + r)} Q ${n(x)} ${n(y)} ${n(x + r)} ${n(y)} Z`
  );
}

/**
 * The runs of a text, cut at `max` pixels as the screen cuts it. `apk`: it is the APK's, so its
 * unseen characters are spelled out and those not ASCII marked.
 */
function runsOf(
  parts: readonly { readonly text: string; readonly color: string; readonly apk?: boolean }[],
  max: number,
  each: number,
): Run[] {
  const chars = parts.flatMap(({ text, color: ink, apk }) =>
    Array.from(text, (c) => {
      const odd = apk === true && hasOdd(c);
      const shown = !apk ? c : isUnseen(c) ? codeLabel(c.codePointAt(0) ?? 0) : spelled(c);
      return { shown, color: odd ? color('odd-mark') : ink, odd };
    }),
  );
  const widthOf = (text: string) => Array.from(text).reduce((w, c) => w + cellsOf(c) * each, 0);
  let room = max;
  if (chars.reduce((w, c) => w + widthOf(c.shown), 0) > max) room -= each;
  else room = Infinity;
  const out: Run[] = [];
  const add = (text: string, ink: string, odd: boolean) => {
    const last = out.at(-1);
    if (last?.color === ink && last.odd === odd) {
      out[out.length - 1] = { ...last, text: last.text + text };
    } else out.push({ text, color: ink, odd });
  };
  for (const { shown, color: ink, odd } of chars) {
    room -= widthOf(shown);
    if (room < 0) {
      add('…', ink, false);
      break;
    }
    add(shown, ink, odd);
  }
  return out;
}

const widthOfRuns = (runs: readonly Run[], each: number) =>
  runs.reduce((w, r) => w + Array.from(r.text).reduce((m, c) => m + cellsOf(c), 0) * each, 0);

/** A word on the top edge of a box, at its right, over the edge. */
function tag(right: number, top: number, runs: readonly Run[], extra = 0): Shape[] {
  const width = widthOfRuns(runs, size12.ui) + 8 + extra;
  return [
    { d: box(right - width, top - 9, width, 16, 2), fill: color('bg-editor') },
    { x: right - width + 4, y: top + 3, runs, font: 'ui', size: 12, weight: 500 },
  ];
}

function callsBox(b: CallsBox): Shape[] {
  const out: Shape[] = [];
  const folds = b.kind === 'class';
  const outline = box(b.x + 0.5, b.y + 0.5, b.width - 1, b.height - 1);
  const room = b.width - 22;
  // A class that stands for its functions: an edge behind.
  if (folds && !b.open) {
    out.push({ d: box(b.x + 3.5, b.y + 3.5, b.width - 1, b.height - 1), fill: color('line-control') });
  }
  out.push({
    d: outline,
    fill: color(b.library ? 'bg-editor' : 'bg-overlay'),
    stroke: color(b.start ? 'accent' : b.library ? 'line-strong' : 'line-control'),
  });
  if (b.start) out.push({ d: `M ${n(b.x + 2)} ${n(b.y + 2)} h 3 v ${n(b.height - 4)} h -3 Z`, fill: color('accent') });
  const title = syntax(folds ? 'type' : 'method');
  out.push({
    x: b.x + 11,
    y: b.y + 21,
    runs: runsOf(
      [{ text: b.title, color: b.library ? color('fg-default') : title, apk: true }],
      room,
      13 * EACH.code,
    ),
    font: 'code',
    size: 13,
  });
  out.push({
    x: b.x + 11,
    y: b.y + 37,
    runs: runsOf([{ text: b.subtitle, color: color('fg-muted'), apk: true }], room, size12.code),
    font: 'code',
    size: 12,
  });
  if (b.notes.length > 0) {
    out.push({
      d: `M ${n(b.x + 11)} ${n(b.y + 45.5)} h ${n(room)}`,
      stroke: color('line-strong'),
      dash: '4 3',
    });
    b.notes.forEach((note, i) => {
      out.push({
        x: b.x + 11,
        y: b.y + 61 + 15 * i,
        runs: runsOf([{ text: note, color: color('warning') }], room, size12.ui),
        font: 'ui',
        size: 12,
      });
    });
  }
  const word = b.start ? strings.trace.start : b.library ? strings.calls.library : '';
  if (word || folds) {
    const right = b.x + b.width - 8;
    const ink = color(b.start ? 'accent-text' : 'fg-muted');
    out.push(...tag(right, b.y, word ? [{ text: word, color: ink }] : [], folds ? 12 : 0));
    if (folds) {
      // The chevron of a class's box: down when it is unfolded.
      const d = b.open
        ? `M ${n(right - 12)} ${n(b.y - 3)} l 4 4 l 4 -4`
        : `M ${n(right - 10)} ${n(b.y - 5)} l 4 4 l -4 4`;
      out.push({ d, stroke: ink, width: 1.5 });
    }
  }
  // What is not on screen of each side of a graph opened by hand.
  for (const way of ['callers', 'callees'] as const) {
    const side = b.sides?.[way];
    if (!side || side.left <= 0) continue;
    const callers = way === 'callers';
    out.push({
      x: callers ? b.x + 11 : b.x + b.width - 11,
      y: b.y + b.height - 10,
      runs: [{ text: callers ? `‹ ${String(side.left)}` : `${String(side.left)} ›`, color: color('fg-muted') }],
      font: 'ui',
      size: 12,
      ...(!callers && { align: 'end' as const }),
    });
  }
  return out;
}

/** A label over the middle of a line: a row for each way of one that goes both. */
function lineLabel(line: CallGraph['lines'][number]): Shape[] {
  const rows: { text: string; color: string; apk?: boolean }[][] = [];
  line.parts.forEach((part, i) => {
    const first = i === 0 || part.arrow !== line.parts[i - 1]?.arrow;
    if (first) rows.push([]);
    const muted = color('fg-muted');
    rows.at(-1)?.push(
      {
        text: `${first ? '' : ', '}${first && part.arrow ? `${part.arrow} ` : ''}${part.lead ?? ''}`,
        color: muted,
      },
      { text: part.text, color: part.code ? syntax('field') : muted, apk: part.code },
      { text: part.possible ? `, ${strings.trace.possible}` : '', color: muted },
    );
  });
  const top = line.label.y - rows.length * 8;
  return rows.flatMap((row, i) => {
    const runs = runsOf(row, 128, size12.ui);
    const width = widthOfRuns(runs, size12.ui) + 8;
    return [
      { d: box(line.label.x - width / 2, top + 16 * i, width, 16, 0), fill: color('bg-editor') },
      { x: line.label.x, y: top + 16 * i + 12, runs, font: 'ui' as const, size: 12, align: 'middle' as const },
    ];
  });
}

function callsShapes(drawing: CallGraph): Shape[] {
  const lines = drawing.lines.flatMap((line): Shape[] => [
    {
      d: line.path,
      stroke: color('fg-subtle'),
      width: 1.5,
      ...(line.possible && { dash: '6 5' }),
    },
    { d: line.heads, fill: color('fg-subtle') },
  ]);
  const heading: Shape[] = drawing.heading
    ? [
        {
          x: drawing.heading.x,
          y: drawing.heading.y + 12,
          runs: [{ text: strings.calls.noCalls, color: color('fg-muted') }],
          font: 'ui',
          size: 12,
          weight: 500,
        },
      ]
    : [];
  return [
    ...lines,
    ...heading,
    ...drawing.boxes.flatMap(callsBox),
    ...drawing.lines.flatMap(lineLabel),
  ];
}

/** The colour of a way, as FlowPane.module.css paints it. */
function wayColor({ kind, loop }: FlowWay): string {
  if (loop) return color('warning');
  if (kind === 'yes') return color('success');
  if (kind === 'no') return color('danger');
  return color('fg-subtle');
}

/** The ink of a run of code of a block. */
function inkOf(className: string): { color: string; italic: boolean } {
  const kind = /tok-([\w-]+)/.exec(className)?.[1];
  // Not the editor's comment grey: on a block it would not reach 4.5:1.
  if (kind === 'comment') return { color: color('fg-muted'), italic: true };
  return { color: syntax(kind && tokens.semantic.syntax[kind] ? kind : 'text'), italic: false };
}

function flowBlock(b: FlowBox): Shape[] {
  const out: Shape[] = [
    {
      d: box(b.x + 0.5, b.y + 0.5, b.width - 1, b.height - 1),
      fill: color('bg-overlay'),
      stroke: color(b.start ? 'accent' : 'line-control'),
    },
  ];
  if (b.end) {
    out.push({ d: `M ${n(b.x + 2)} ${n(b.y + b.height - 3)} h ${n(b.width - 4)} v 2 h ${n(4 - b.width)} Z`, fill: color('fg-subtle') });
  }
  if (b.start) out.push({ d: `M ${n(b.x + 1)} ${n(b.y + 2)} h 3 v ${n(b.height - 4)} h -3 Z`, fill: color('accent') });
  const view = b.lines[0]?.view ?? 'java';
  const lines = highlightLines(b.lines.map((l) => l.text).join('\n'), view);
  const room = b.width - 22;
  let row = 0;
  const y = () => b.y + 21 + 18 * row++;
  const more = () => {
    out.push({
      x: b.x + 11,
      y: y(),
      runs: [{ text: strings.flow.moreLines(b.more, formatCount(b.more)), color: color('fg-muted') }],
      font: 'ui',
      size: 12,
    });
  };
  lines.forEach((segments, i) => {
    if (b.more > 0 && i === b.gap) more();
    const parts = segments.map((segment) => {
      const { color: ink, italic } = inkOf(segment.className);
      // In a string or a comment only what cannot be seen is marked, as in the editor.
      const quoted = /tok-(?:string|comment)/.test(segment.className);
      return { text: visible(segment.text), color: ink, apk: !quoted || hasUnseen(segment.text), italic };
    });
    out.push({
      x: b.x + 11,
      y: y(),
      runs: runsOf(parts, room, size12.code),
      font: 'code',
      size: 12,
      italic: parts.length > 0 && parts.every((p) => p.italic),
    });
  });
  if (b.more > 0 && b.gap >= lines.length) more();
  if (b.tags.length > 0) {
    const ink = color(b.start ? 'accent-text' : b.loop ? 'warning' : 'fg-muted');
    const runs = runsOf([{ text: b.tags.join(', '), color: ink, apk: true }], b.tagWidth - 8, size12.ui);
    out.push(...tag(b.x + b.width - 8, b.y, runs));
  }
  return out;
}

const hasUnseen = (text: string) => Array.from(text).some(isUnseen);

function flowShapes(drawing: FlowDrawing): Shape[] {
  const lines = drawing.lines.flatMap((line): Shape[] => [
    {
      d: line.path,
      stroke: wayColor(line),
      width: line.loop ? 2.5 : 1.5,
      ...(line.kind === 'throws' && { dash: '5 4' }),
    },
    { d: line.heads, fill: wayColor(line) },
  ]);
  const labels = drawing.lines.flatMap((line): Shape[] => {
    if (!line.label) return [];
    const { x, y, text } = line.label;
    const width = widthOfRuns([{ text, color: '' }], size12.ui) + 4;
    const plain = !line.loop && line.kind !== 'yes' && line.kind !== 'no';
    return [
      { d: box(x - width / 2, y - 8, width, 16, 0), fill: color('bg-editor') },
      {
        x,
        y: y + 4,
        runs: [{ text, color: plain ? color('fg-muted') : wayColor(line) }],
        font: 'ui',
        size: 12,
        align: 'middle',
      },
    ];
  });
  return [...lines, ...drawing.boxes.flatMap(flowBlock), ...labels];
}

/** The graph as paths and texts, with room around it. */
export function sceneOf(source: PictureSource): Scene {
  const shapes =
    source.kind === 'flow' ? flowShapes(source.drawing) : callsShapes(source.drawing);
  return {
    width: Math.ceil(source.drawing.width) + 2 * MARGIN,
    height: Math.ceil(source.drawing.height) + 2 * MARGIN,
    shapes,
  };
}

function svgShape(shape: Shape): Html {
  if ('d' in shape) {
    return html`<path d="${shape.d}" fill="${shape.fill ?? 'none'}" stroke="${shape.stroke ?? 'none'}" stroke-width="${shape.width ?? 1}" stroke-dasharray="${shape.dash ?? 'none'}"/>
`;
  }
  const runs = shape.runs.map(
    (run) =>
      html`<tspan fill="${run.color}" text-decoration="${run.odd ? 'underline' : 'none'}">${run.text}</tspan>`,
  );
  return html`<text x="${n(shape.x)}" y="${n(shape.y)}" font-family="${FAMILY[shape.font]}" font-size="${shape.size}" font-weight="${shape.weight ?? 400}" font-style="${shape.italic ? 'italic' : 'normal'}" text-anchor="${shape.align ?? 'start'}" style="direction: ltr; unicode-bidi: bidi-override">${runs}</text>
`;
}

/** An SVG of its own: nothing in it runs, or asks for anything. */
export function svgOf({ width, height, shapes }: Scene): string {
  const origin = String(-MARGIN);
  return html`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${origin} ${origin} ${width} ${height}" xml:space="preserve" style="white-space: pre">
<rect x="${origin}" y="${origin}" width="${width}" height="${height}" fill="${color('bg-editor')}"/>
${shapes.map(svgShape)}</svg>
`.text;
}

/** The pixels of the PNG of a scene: twice its size, or what an image can have. */
export function pngSize({ width, height }: Pick<Scene, 'width' | 'height'>) {
  const scale = Math.min(
    2,
    PNG_MAX_SIDE / width,
    PNG_MAX_SIDE / height,
    Math.sqrt(PNG_MAX_PIXELS / (width * height)),
  );
  return {
    scale,
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    percent: scale < 2 ? Math.max(1, Math.floor(scale * 50)) : 100,
  };
}

let fonts: Promise<unknown> | null = null;

/** The app's own fonts, which a worker does not have from the page. */
export function loadFonts(): Promise<unknown> {
  const set = (self as unknown as { fonts: FontFaceSet }).fonts;
  const family = (stack: string) => /"([^"]+)"/.exec(stack)?.[1] ?? stack;
  fonts ??= Promise.all(
    [
      [family(FAMILY.ui), uiUrl, '400', 'normal'],
      [family(FAMILY.ui), mediumUrl, '500', 'normal'],
      [family(FAMILY.code), codeUrl, '400', 'normal'],
      [family(FAMILY.code), italicUrl, '400', 'italic'],
    ].map(async ([name = '', url = '', weight = '400', style = 'normal']) => {
      const face = new FontFace(name, `url(${JSON.stringify(url)})`, { weight, style });
      set.add(await face.load());
    }),
  ).catch((e: unknown) => {
    // The next image tries again.
    fonts = null;
    throw e;
  });
  return fonts;
}

async function pngOf(scene: Scene): Promise<Picture> {
  await loadFonts();
  const { scale, width, height, percent } = pngSize(scene);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('There is not enough memory for the image.');
  ctx.fillStyle = color('bg-editor');
  ctx.fillRect(0, 0, width, height);
  ctx.scale(scale, scale);
  ctx.translate(MARGIN, MARGIN);
  for (const shape of scene.shapes) {
    if ('d' in shape) {
      const path = new Path2D(shape.d);
      if (shape.fill) {
        ctx.fillStyle = shape.fill;
        ctx.fill(path);
      }
      if (shape.stroke) {
        ctx.strokeStyle = shape.stroke;
        ctx.lineWidth = shape.width ?? 1;
        ctx.setLineDash(shape.dash?.split(' ').map(Number) ?? []);
        ctx.stroke(path);
      }
      continue;
    }
    ctx.font = `${shape.italic ? 'italic ' : ''}${String(shape.weight ?? 400)} ${String(shape.size)}px ${FAMILY[shape.font]}`;
    // Left to right whatever letters the APK has, as the screen does.
    const drawn = shape.runs.map((run) => (run.odd ? `\u202d${run.text}\u202c` : run.text));
    const widths = drawn.map((text) => ctx.measureText(text).width);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = shape.x - (shape.align === 'middle' ? total / 2 : shape.align === 'end' ? total : 0);
    shape.runs.forEach((run, i) => {
      ctx.fillStyle = run.color;
      ctx.fillText(drawn[i] ?? '', x, shape.y);
      if (run.odd) ctx.fillRect(x, shape.y + 2, widths[i] ?? 0, 1);
      x += widths[i] ?? 0;
    });
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return { image: new Uint8Array(await blob.arrayBuffer()), percent };
}

export async function makePicture(source: PictureSource, format: PictureFormat): Promise<Picture> {
  const scene = sceneOf(source);
  return format === 'svg' ? { image: svgOf(scene), percent: 100 } : pngOf(scene);
}
