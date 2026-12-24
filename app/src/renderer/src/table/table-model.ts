// The strings table (S2-11): what the filter matches and what copying gives. Pure.
import type { StringRow } from '@shared/protocol';
import { isUnseen, type Span } from '../ui/odd-chars';

/** Where the filter looks. */
export type FilterIn = 'both' | 'name' | 'value';

/**
 * Letters of other scripts drawn like an ASCII one (S2-21), as the tree's filter folds them:
 * the pairs of LookAlikes.java, which the test compares.
 */
export const LOOK_ALIKES: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ['A', '\u0410\u0391'],
      ['B', '\u0412\u0392'],
      ['C', '\u0421\u03F9'],
      ['E', '\u0415\u0395'],
      ['H', '\u041D\u0397'],
      ['I', '\u0406\u0399'],
      ['J', '\u0408'],
      ['K', '\u041A\u039A'],
      ['M', '\u041C\u039C'],
      ['N', '\u039D'],
      ['O', '\u041E\u039F'],
      ['P', '\u0420\u03A1'],
      ['Q', '\u051A'],
      ['S', '\u0405'],
      ['T', '\u0422\u03A4'],
      ['W', '\u051C'],
      ['X', '\u0425\u03A7'],
      ['Y', '\u0423\u04AE\u03A5'],
      ['Z', '\u0396'],
      ['a', '\u0430'],
      ['c', '\u0441\u03F2'],
      ['d', '\u0501'],
      ['e', '\u0435'],
      ['h', '\u04BB'],
      ['i', '\u0456'],
      ['j', '\u0458\u03F3'],
      ['o', '\u043E\u03BF'],
      ['p', '\u0440'],
      ['q', '\u051B'],
      ['s', '\u0455'],
      ['v', '\u03BD'],
      ['w', '\u051D'],
      ['x', '\u0445'],
      ['y', '\u0443'],
    ] as const
  ).flatMap(([ascii, alikes]) => Array.from(alikes, (c) => [c, ascii])),
);

/** What may fold: Greek, Cyrillic and the fullwidth letters. */
const FOLDABLE = /[\u0370-\u052F\uFF21-\uFF5A]/g;

/** `text` with its look-alikes folded: one character for one, so positions stay. */
export function fold(text: string): string {
  return text.replace(FOLDABLE, (c) => {
    const code = c.charCodeAt(0);
    const fullwidth =
      (code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a);
    return fullwidth ? String.fromCharCode(code - 0xfee0) : (LOOK_ALIKES[c] ?? c);
  });
}

/** In lower case, one character for one: a few (İ) would become two. */
function lower(text: string): string {
  const out = text.toLowerCase();
  if (out.length === text.length) return out;
  return Array.from(text, (c) => {
    const l = c.toLowerCase();
    return l.length === c.length ? l : c;
  }).join('');
}

/** A text being looked for, ready for every row. */
export interface Needle {
  readonly lower: string;
  readonly folded: string;
}

/** Null for an empty filter: every row is shown. */
export function needleOf(text: string): Needle | null {
  return text === '' ? null : { lower: lower(text), folded: lower(fold(text)) };
}

/** Where the needle is in `text`, the first time; null if it is not. */
export function spanOf(text: string, needle: Needle): Span | null {
  let at = lower(text).indexOf(needle.lower);
  if (at < 0) {
    const folded = fold(text);
    if (folded !== text || needle.folded !== needle.lower) at = lower(folded).indexOf(needle.folded);
  }
  return at < 0 ? null : [at, at + needle.lower.length];
}

export function rowMatches(row: StringRow, needle: Needle, where: FilterIn): boolean {
  return (
    (where !== 'value' && spanOf(row.name, needle) !== null) ||
    (where !== 'name' && spanOf(row.value, needle) !== null)
  );
}

/** The characters of a value that draw nothing: only those are marked, as in the code. */
export function unseenSpans(text: string): Span[] {
  const out: [number, number][] = [];
  let at = 0;
  for (const char of text) {
    const end = at + char.length;
    if (isUnseen(char)) {
      const last = out.at(-1);
      if (last?.[1] === at) last[1] = end;
      else out.push([at, end]);
    }
    at = end;
  }
  return out;
}

/** The panel draws this many hidden characters of a value: each is an element of its own. */
export const UNSEEN_DRAWN = 500;

/** A value up to where it has too many hidden characters to draw, and how much is left out. */
export function drawable(text: string): { text: string; left: number } {
  let unseen = 0;
  let at = 0;
  for (const char of text) {
    if (isUnseen(char) && ++unseen > UNSEEN_DRAWN) {
      return { text: text.slice(0, at), left: text.length - at };
    }
    at += char.length;
  }
  return { text, left: 0 };
}

/** A cell draws this much of a value at most. */
export const CELL_CHARS = 400;
/** How much of what is before a match far into a value the cell keeps. */
const BEFORE = 40;

/** The part of a value its cell draws, with the match in it, and the match's place in that part. */
export function cellOf(value: string, span: Span | null): { text: string; span: Span | null } {
  if (value.length <= CELL_CHARS) return { text: value, span };
  const from = span && span[1] > CELL_CHARS ? Math.max(0, span[0] - BEFORE) : 0;
  const lead = from > 0 ? '…' : '';
  const text = lead + value.slice(from, from + CELL_CHARS) + (from + CELL_CHARS < value.length ? '…' : '');
  const shift = lead.length - from;
  return { text, span: span && [span[0] + shift, Math.min(span[1] + shift, text.length)] };
}

/** `days[one]` → `days`: the resource a row belongs to. */
export const resourceName = (row: StringRow): string => row.name.replace(/\[[^[\]]*\]$/, '');

/** How code names the resource: `R.string.app_name`. */
export const referenceOf = (row: StringRow): string =>
  `R.${row.kind === 'plural' ? 'plurals' : row.kind}.${resourceName(row)}`;

/** A tab or a line break would cut a line of the copy. */
const flat = (text: string) =>
  text.replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const lineOf = (r: StringRow) => `${flat(r.name)}\t${flat(r.value)}`;

/** What copying some rows gives: one, its value; more, a line of name and value for each. */
export function copyOf(rows: readonly StringRow[]): string {
  const [only] = rows;
  if (rows.length === 1 && only) return only.value;
  return rows.map(lineOf).join('\n');
}

/** Rows put together before the thread is let go. */
export const COPY_SLICE = 5000;

/** Lines of cells, a slice at a time: 200,000 rows at once would stop the window (RNF-01). */
export async function linesOf<T>(
  rows: readonly T[],
  cells: (row: T) => readonly (string | number)[],
): Promise<string> {
  const parts: string[] = [];
  for (let from = 0; from < rows.length; from += COPY_SLICE) {
    const slice = rows.slice(from, from + COPY_SLICE);
    parts.push(slice.map((r) => cells(r).map((c) => flat(String(c))).join('\t')).join('\n'));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return parts.join('\n');
}

/** `copyOf` for many rows: 200,000 at once would stop the window (RNF-01). */
export async function copyOfMany(rows: readonly StringRow[]): Promise<string> {
  const parts: string[] = [];
  for (let from = 0; from < rows.length; from += COPY_SLICE) {
    parts.push(rows.slice(from, from + COPY_SLICE).map(lineOf).join('\n'));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return parts.join('\n');
}

const VALUES_FILE = /^res:res\/values(?:-([^/]*))?\/(?:strings|plurals|arrays)\.xml$/;

/** The language of a values file that the table shows; null for any other node. */
export function tableLocaleOf(nodeId: string): string | null {
  const found = VALUES_FILE.exec(nodeId);
  return found ? (found[1] ?? '') : null;
}
