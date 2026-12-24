// A trace as one HTML file (S3-19): what is on screen, to read anywhere. The graph is static SVG
// and the same again as two tables; the file asks nothing of the network and its own policy
// allows only its one style and its one script. Pure.
import type { ProjectSummary, TraceEdge, TracePoint } from '@shared/protocol';
import { strings } from '../strings';
import { SCRIPT, SCRIPT_HASH, STYLE, STYLE_HASH } from './export-assets';
import { html, type Html } from './export-html';
import {
  cutText,
  fullName,
  isCut,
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

/** `text`, with an ellipsis if it is wider than `room` at `each` pixels a character. */
function shorten(text: string, room: number, each: number): string {
  const chars = Array.from(text);
  const fits = Math.floor(room / each);
  return chars.length <= fits ? text : `${chars.slice(0, fits - 1).join('')}…`;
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
  return html`${rows.map((row, i) => {
    // Each piece takes what is left of the label's width.
    let left = LABEL_WIDTH;
    let width = 0;
    const piece = (text: string, field: boolean) => {
      const each = field ? 7.2 : 6.3;
      const short = left < 2 * each ? '' : shorten(text, left, each);
      left -= short.length * each;
      width += short.length * each;
      return field ? html`<tspan class="field">${short}</tspan>` : html`${short}`;
    };
    const text = [
      piece(row.arrow ? `${row.arrow} ` : '', false),
      ...row.parts.flatMap((part, k) => [
        piece(k > 0 ? ', ' : '', false),
        piece(part.text, part.code),
        piece(part.possible ? `, ${strings.trace.possible}` : '', false),
      ]),
    ];
    const y = top + i * 16;
    const from = own ? x - width : x - width / 2;
    return html`<rect class="label-bg" x="${from - 3}" y="${y}" width="${width + 6}" height="16"/>
<text class="label" x="${x}" y="${y + 12}" text-anchor="${own ? 'end' : 'middle'}">${text}</text>
`;
  })}`;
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
  // As the app's foot counts them.
  const cuts = drawing.boxes.reduce((n, b) => n + b.node.cuts.filter(isCut).length, 0);
  return html`<header>
<h1>${strings.trace.tab} <code>${about.name}</code>${where === null ? '' : html`, ${strings.trace.in} <code>${where}</code>`}</h1>
<dl>
<dt>${texts.apk}</dt><dd class="code">${about.project.name}</dd>
<dt>${texts.sha256}</dt><dd class="code">${about.project.sha256}</dd>
<dt>${texts.start}</dt><dd class="code">${start ? fullName(start) : ''}</dd>
<dt>${texts.madeWith}</dt><dd>${texts.versions(about.forjaVersion, about.project.jadxVersion)}</dd>
<dt>${texts.exported}</dt><dd>${about.date.toISOString().slice(0, 16)}Z</dd>
<dt>${texts.shown}</dt><dd>${filters}.${drawing.hidden > 0 ? ` ${texts.hiddenByFilters(drawing.hidden)}` : ''} ${texts.status[about.status]}${cuts > 0 ? ` ${texts.notFollowed(cuts)}` : ''}</dd>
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
