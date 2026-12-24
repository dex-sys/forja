// A trace as one HTML file (S3-19): what is on screen, to read anywhere. The graph is static SVG
// and the same again as two tables; the file asks nothing of the network and its own policy
// allows only its one style and its one script. Pure.
import type { ProjectSummary, TraceEdge, TracePoint } from '@shared/protocol';
import { strings } from '../strings';
import { SCRIPT, SCRIPT_HASH, STYLE, STYLE_HASH } from './export-assets';
import { html, spelled, type Html } from './export-html';
import {
  cutPaths,
  cutText,
  fullName,
  limitText,
  pathOf,
  subtitleOf,
  titleOf,
  wayText,
  type Box,
  type Drawing,
  type Line,
} from './model';
import type { TraceStatus } from './trace-store';

/** What the document says of where it comes from. */
export interface About {
  /** The traced value's. */
  readonly name: string;
  /** The open APK: its file name, never its path. */
  readonly project: Pick<ProjectSummary, 'name' | 'sha256' | 'jadxVersion'>;
  readonly forjaVersion: string;
  /** The trace's when exported: the file says if the graph is complete. */
  readonly status: TraceStatus;
  readonly date: Date;
}

const POLICY = [
  "default-src 'none'",
  `style-src '${STYLE_HASH}'`,
  `script-src '${SCRIPT_HASH}'`,
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** Room around the drawing: a tag stands above its box. */
const MARGIN = 24;

/** Characters that take the room of two: an obfuscated APK may be named in Chinese. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;

const cellsOf = (char: string) => (WIDE.test(char) ? 2 : 1);

/** The width of what `spelled` gives, at `each` pixels a character. */
const widthOf = (text: string, each: number): number =>
  Array.from(text).reduce((n, char) => n + cellsOf(char), 0) * each;

/** The start of `text` that fits in `room`. */
function startOf(text: string, room: number, each: number): string {
  let left = room;
  let start = '';
  for (const char of text) {
    left -= cellsOf(char) * each;
    if (left < 0) break;
    start += char;
  }
  return start;
}

/** `text` as it is drawn, with an ellipsis if it is wider than `room`. */
function shorten(raw: string, room: number, each: number): string {
  const text = spelled(raw);
  return widthOf(text, each) <= room ? text : `${startOf(text, room - each, each)}…`;
}

function boxSvg({ node, x, y, width, height }: Box): Html {
  const tag = node.origin ? strings.trace.start : node.library ? strings.trace.library : null;
  const room = width - 20;
  const kind = node.origin ? 'box start' : node.library ? 'box library' : 'box';
  const tagWidth = (tag?.length ?? 0) * 7 + 8;
  return html`<g transform="translate(${x} ${y})"><title>${fullName(node)}</title>
<rect class="${kind}" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="4"/>
${node.origin ? html`<rect class="accent" x="1" y="1" width="3" height="${height - 2}"/>` : ''}
<svg x="10" y="0" width="${room}" height="${height}">
<text class="${node.library ? 'title library-title' : 'title'}" y="21">${shorten(titleOf(node), room, 7.8)}</text>
<text class="owner" y="38">${shorten(subtitleOf(node), room, 7.2)}</text>
${node.cuts.map((cut, i) => html`<text class="cut" y="${60 + 15 * i}">${shorten(cutText(cut), room, 6)}</text>`)}
</svg>
${node.cuts.length > 0 ? html`<path class="separator" d="M 10 45.5 h ${room}"/>` : ''}
${
  tag === null
    ? ''
    : html`<rect class="tag-bg" x="${width - 8 - tagWidth}" y="-8" width="${tagWidth}" height="15"/>
<text class="${node.origin ? 'tag start-tag' : 'tag'}" x="${width - 8 - tagWidth / 2}" y="4" text-anchor="middle">${tag}</text>`
}
</g>`;
}

/** A little more than on screen (136): the fonts of whoever opens the file are not known. */
const LABEL_WIDTH = 150;

/** A piece of a label: a field's name is in the code's font; a mark says the way is possible. */
interface Piece {
  readonly text: string;
  readonly kind: 'text' | 'field' | 'mark';
}

const PIECE_EACH = { text: 6.3, mark: 6.3, field: 7.2 };

const pieceWidth = ({ text, kind }: Piece): number => widthOf(text, PIECE_EACH[kind]);

const MARK: Piece = { text: `, ${strings.trace.possible}`, kind: 'mark' };

/**
 * `pieces` cut to a label's width. What is left out leaves an ellipsis, and its mark if it had one:
 * a label never makes a possible way look certain.
 */
export function fitLabel(pieces: readonly Piece[]): readonly Piece[] {
  const fitted: Piece[] = [];
  let room = LABEL_WIDTH;
  for (const [i, piece] of pieces.entries()) {
    const rest = pieces.slice(i);
    if (rest.reduce((n, p) => n + pieceWidth(p), 0) <= room) return [...fitted, ...rest];
    const tailOf = (out: readonly Piece[]): Piece[] => [
      { text: '…', kind: 'text' },
      ...(out.some((p) => p.kind === 'mark') ? [MARK] : []),
    ];
    const roomBefore = (tail: readonly Piece[]) =>
      tail.reduce((n, p) => n - pieceWidth(p), room);
    if (pieceWidth(piece) <= roomBefore(tailOf(rest.slice(1)))) {
      fitted.push(piece);
      room -= pieceWidth(piece);
      continue;
    }
    const tail = tailOf(rest);
    const start =
      piece.kind === 'mark' ? '' : startOf(piece.text, roomBefore(tail), PIECE_EACH[piece.kind]);
    return [...fitted, { ...piece, text: start }, ...tail];
  }
  return fitted;
}

/**
 * A line's label: a row for each way it goes, as on screen. That of a function's own loop goes
 * under its box: beside it, it would hide the box's texts.
 */
function labelSvg({ a, b, label, parts }: Line, boxes: readonly Box[]): Html {
  const own = a === b ? boxes[a] : undefined;
  const x = own ? own.x + own.width + 40 : label.x;
  const rows: { arrow: string; parts: Line['parts'][number][] }[] = [];
  for (const part of parts) {
    const last = rows.at(-1);
    if (last?.arrow === part.arrow) last.parts.push(part);
    else rows.push({ arrow: part.arrow, parts: [part] });
  }
  const top = own ? own.y + own.height + 2 : label.y - rows.length * 8;
  const full = rows.map((row): Piece[] => [
    { text: row.arrow ? `${row.arrow} ` : '', kind: 'text' },
    ...row.parts.flatMap((part, k): Piece[] => [
      { text: k > 0 ? ', ' : '', kind: 'text' },
      { text: spelled(part.text), kind: part.code ? 'field' : 'text' },
      ...(part.possible ? [MARK] : []),
    ]),
  ]);
  return html`<g><title>${full.map((row) => row.map((p) => p.text).join('')).join('; ')}</title>${full.map((row, i) => {
    const pieces = fitLabel(row);
    const width = pieces.reduce((n, p) => n + pieceWidth(p), 0);
    const text = pieces.map((p) =>
      p.kind === 'field' ? html`<tspan class="field">${p.text}</tspan>` : html`${p.text}`,
    );
    const y = top + i * 16;
    const from = own ? x - width : x - width / 2;
    return html`<rect class="label-bg" x="${from - 3}" y="${y}" width="${width + 6}" height="16"/>
<text class="label" x="${x}" y="${y + 12}" text-anchor="${own ? 'end' : 'middle'}">${text}</text>
`;
  })}</g>`;
}

function graphSvg(drawing: Drawing): Html {
  const width = Math.ceil(drawing.width) + 2 * MARGIN;
  const height = Math.ceil(drawing.height) + 2 * MARGIN;
  const start = drawing.boxes[drawing.origin];
  const centre = start ? [start.x + start.width / 2, start.y + start.height / 2] : [0, 0];
  return html`<svg width="${width}" height="${height}" viewBox="${-MARGIN} ${-MARGIN} ${width} ${height}" data-start="${centre.join(' ')}" aria-hidden="true">
<g id="scene">
${drawing.lines.map(
  (line) => html`<path class="${line.possible ? 'edge possible' : 'edge'}" d="${line.path}"/><path class="head" d="${line.heads}"/>
`,
)}
${drawing.boxes.map(boxSvg)}
${drawing.lines.map((line) => labelSvg(line, drawing.boxes))}
</g>
</svg>`;
}

const legendLine = (kind: string) =>
  html`<svg width="30" height="8" aria-hidden="true"><path class="${kind}" d="M 0 4 h 30"/></svg>`;

const legendBox = (kind: string) =>
  html`<svg width="18" height="12" aria-hidden="true"><rect class="${kind}" x="0.5" y="0.5" width="17" height="11" rx="2"/></svg>`;

function legend(): Html {
  return html`<ul class="legend">
<li>${legendLine('edge')}${strings.trace.certainLegend}</li>
<li>${legendLine('edge possible')}${strings.trace.possibleLegend}</li>
<li>${legendBox('box start')}${strings.trace.export.startLegend}</li>
<li>${legendBox('box library')}${strings.trace.export.libraryLegend}</li>
</ul>`;
}

/** A function by its number in the first table, which tells two of one name apart. */
const numbered = (drawing: Drawing, i: number): string => {
  const box = drawing.boxes[i];
  return box ? `${String(i + 1)}. ${pathOf(box.node)}` : String(i + 1);
};

function functionsTable({ boxes }: Drawing): Html {
  const { columns } = strings.trace.export;
  return html`<div class="table"><table id="functions">
<thead><tr><th class="narrow">${columns.number}</th><th>${columns.function}</th><th>${columns.class}</th><th>${columns.package}</th><th>${columns.notes}</th></tr></thead>
<tbody>
${boxes.map(({ node }, i) => {
  const notes = [
    node.origin ? strings.trace.start : null,
    node.library ? strings.trace.library : null,
    ...node.cuts.map(cutText),
  ].filter((note) => note !== null);
  const name = node.kind === 'constructor' ? titleOf(node) : node.name;
  return html`<tr><td class="narrow">${i + 1}</td><td class="code">${name}${node.params ?? ''}</td><td class="code">${node.owner}</td><td class="code">${node.packageName}</td><td>${notes.map((note) => html`<div>${note}</div>`)}</td></tr>
`;
})}</tbody>
</table></div>`;
}

/** `Class.method` of a place: a node's if it is one of them, else read from its id. */
function methodNames(drawing: Drawing): (methodId: string) => string {
  const known = new Map<string, string>();
  for (const { node } of drawing.boxes) {
    if (node.kind !== 'field') known.set(node.enter?.methodId ?? node.id, pathOf(node));
  }
  return (id) => {
    const name = known.get(id);
    if (name !== undefined) return name;
    const [, cls, method] = /^L([^;]*);->([^(]*)/.exec(id) ?? [];
    if (cls === undefined || method === undefined) return id;
    return `${cls.slice(cls.lastIndexOf('/') + 1).replaceAll('$', '.')}.${method}`;
  };
}

/** An address in the bytecode; a parameter has none (TracePoint): the value is there on entry. */
const addressOf = ({ offset }: TracePoint): string =>
  offset < 0 ? strings.trace.export.onEntry : `0x${offset.toString(16)}`;

function whatOf(edge: TraceEdge): Html {
  const way = wayText(edge);
  return way.code
    ? html`<span class="code">${strings.trace.export.field(way.text)}</span>`
    : html`${way.text}`;
}

function pathsTable(drawing: Drawing): Html {
  const { columns, certain, noPaths } = strings.trace.export;
  if (drawing.edges.length === 0) return html`<p>${noPaths}</p>`;
  const method = methodNames(drawing);
  return html`<div class="table"><table id="paths">
<thead><tr><th>${columns.from}</th><th>${columns.to}</th><th>${columns.what}</th><th class="narrow">${columns.certainty}</th><th>${columns.where}</th></tr></thead>
<tbody>
${drawing.edges.map(
  (edge) => html`<tr><td class="code">${numbered(drawing, edge.from)}</td><td class="code">${numbered(drawing, edge.to)}</td><td>${whatOf(edge)}</td><td class="narrow">${edge.certain ? certain : strings.trace.possible}</td><td class="code">${edge.places.map(
    (place) => html`<div>${method(place.methodId)}, ${addressOf(place)}</div>`,
  )}</td></tr>
`,
)}</tbody>
</table></div>`;
}

function header(drawing: Drawing, about: About): Html {
  const texts = strings.trace.export;
  const start = drawing.boxes[drawing.origin]?.node;
  const where = start && start.kind !== 'field' ? `${start.owner}.${start.name}` : null;
  const { direction, possible, libraries } = drawing.filter;
  const filters = [
    strings.trace.directions[direction].label,
    possible ? texts.possibleShown : texts.possibleHidden,
    libraries ? texts.librariesShown : texts.librariesHidden,
  ].join(', ');
  // What is missing, as the app's foot says it.
  const cuts = cutPaths(drawing.boxes);
  const shown = [
    `${filters}.`,
    drawing.hidden > 0 ? texts.hiddenByFilters(drawing.hidden) : null,
    texts.status[about.status],
    drawing.limited ? limitText(drawing.limited) : null,
    cuts > 0 ? texts.notFollowed(cuts) : null,
  ].filter((text) => text !== null);
  return html`<header>
<h1>${strings.trace.tab} <code>${about.name}</code>${where === null ? '' : html`, ${strings.trace.in} <code>${where}</code>`}</h1>
<dl>
<dt>${texts.apk}</dt><dd class="code">${about.project.name}</dd>
<dt>${texts.sha256}</dt><dd class="code">${about.project.sha256}</dd>
<dt>${texts.start}</dt><dd class="code">${start ? fullName(start) : ''}</dd>
<dt>${texts.madeWith}</dt><dd>${texts.versions(about.forjaVersion, about.project.jadxVersion)}</dd>
<dt>${texts.exported}</dt><dd>${about.date.toISOString().slice(0, 16)}Z</dd>
<dt>${texts.shown}</dt><dd>${shown.join(' ')}</dd>
</dl>
</header>`;
}

export function exportHtml(drawing: Drawing, about: About): string {
  const texts = strings.trace.export;
  const start = drawing.boxes[drawing.origin]?.node;
  const where = start && start.kind !== 'field' ? `${start.owner}.${start.name}` : null;
  const head = html`<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Forja ${about.forjaVersion}">
<meta name="referrer" content="no-referrer">
<title>${texts.title(about.name, where)}</title>`;
  const body = html`${header(drawing, about)}
<main>
<div class="controls" id="controls" hidden>
<button type="button" data-act="out">${texts.zoomOut}</button>
<button type="button" data-act="in">${texts.zoomIn}</button>
<button type="button" data-act="fit">${texts.fit}</button>
</div>
<p class="note hint" hidden>${texts.hint}</p>
<div class="graph" id="graph" tabindex="0" role="group" aria-label="${strings.trace.graph}">
${graphSvg(drawing)}
</div>
${legend()}
<h2>${texts.functions}</h2>
${functionsTable(drawing)}
<h2>${texts.paths}</h2>
${pathsTable(drawing)}
</main>`;
  // Only constants are joined to what `html` made.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
${head.text}
<style>${STYLE}</style>
</head>
<body>
${body.text}
<script>${SCRIPT}</script>
</body>
</html>
`;
}
