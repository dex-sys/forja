// Non-ASCII characters in names from the APK (S2-21): where they are and how to cut a text to
// draw them. Pure; positions are UTF-16 ones, as the engine's ranges and the editor count.

export type Span = readonly [number, number];

// eslint-disable-next-line no-control-regex -- ASCII is exactly this range
const ODD = /[^\x00-\x7f]/;

export const hasOdd = (text: string): boolean => ODD.test(text);

/** Characters that draw nothing, or move what is around them: shown by their code instead. */
const UNSEEN_CLASS = '[\\p{Cc}\\p{Cf}\\p{Zs}\\p{Zl}\\p{Zp}\\p{Cs}\\p{Co}\\p{Cn}\\p{Default_Ignorable_Code_Point}]';
const UNSEEN = new RegExp(`^${UNSEEN_CLASS}$`, 'u');

export const isUnseen = (char: string): boolean => hasOdd(char) && UNSEEN.test(char);

/** A name from the APK for an attribute, where nothing can mark it: the unseen spelled out. */
export function plainText(text: string): string {
  return Array.from(text, (c) => (isUnseen(c) ? codeLabel(c.codePointAt(0) ?? 0) : c)).join('');
}

/**
 * What the editor draws as a dot (`highlightSpecialChars`): every character `isUnseen` covers,
 * and the ASCII controls but tabs and line breaks.
 */
export const EDITOR_SPECIALS = new RegExp(
  `[\\x00-\\x08\\x0b-\\x1f\\x7f]|(?![\\x00-\\x7f])${UNSEEN_CLASS}`,
  'gu',
);

export const codeLabel = (codePoint: number): string =>
  `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;

/** The distinct non-ASCII code points, in order of appearance. */
export function oddCodePoints(...texts: readonly (string | undefined)[]): number[] {
  const out = new Set<number>();
  for (const text of texts) {
    if (text === undefined || !hasOdd(text)) continue;
    for (const char of text) {
      const point = char.codePointAt(0) ?? 0;
      if (point > 0x7f) out.add(point);
    }
  }
  return [...out];
}

/** Code points to and from an element's `data-odd`. */
export const writePoints = (points: readonly number[]): string => points.join(' ');
export const readPoints = (value: string): number[] =>
  value
    .split(' ')
    .filter((part) => part !== '')
    .map(Number);

/** A run of a text that is drawn one way. */
export interface Run {
  readonly text: string;
  /** Inside a match (a filter's, a search's). */
  readonly marked: boolean;
  /** The index of the name it is in; -1 outside names. */
  readonly name: number;
  /** Non-ASCII, inside a name. */
  readonly odd: boolean;
  /** One character that cannot be drawn. */
  readonly unseen: boolean;
}

/** The span a piece is in, or -1; asked for in order, so that a long list is gone through once. */
function insideOf(spans: readonly Span[]): (from: number, to: number) => number {
  let i = 0;
  return (from, to) => {
    let span = spans[i];
    while (span && span[1] <= from) span = spans[++i];
    return span && span[0] < to ? i : -1;
  };
}

/**
 * Cuts `text` by code point (surrogate pairs whole) into runs of the same kind: the matches and
 * the names that may hold marks, both sorted and apart.
 */
export function runs(text: string, matches: readonly Span[], names: readonly Span[]): Run[] {
  const out: Run[] = [];
  const match = insideOf(matches);
  const nameOf = insideOf(names);
  let at = 0;
  for (const char of text) {
    const end = at + char.length;
    const marked = match(at, end) >= 0;
    const name = nameOf(at, end);
    const odd = name >= 0 && (char.codePointAt(0) ?? 0) > 0x7f;
    const unseen = odd && isUnseen(char);
    const last = out.at(-1);
    if (
      last &&
      !unseen &&
      !last.unseen &&
      last.marked === marked &&
      last.name === name &&
      last.odd === odd
    ) {
      out[out.length - 1] = { ...last, text: last.text + char };
    } else out.push({ text: char, marked, name, odd, unseen });
    at = end;
  }
  return out;
}

/** The matched positions as spans (Ctrl+N and the search mark letters one by one). */
export function spansOf(positions: readonly number[]): Span[] {
  const out: [number, number][] = [];
  for (const at of [...positions].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && at <= last[1]) last[1] = Math.max(last[1], at + 1);
    else out.push([at, at + 1]);
  }
  return out;
}

export type CodeLanguage = 'java' | 'smali';

// Comments and literals first, so nothing is looked for inside them; then names.
const TOKENS: Readonly<Record<CodeLanguage, RegExp>> = {
  java: /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""(?:\\[\s\S]|[\s\S])*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|[\w$\u0080-\uffff]+/g,
  smali: /#[^\n]*|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|[\w$\u0080-\uffff]+/g,
};

/** The names with non-ASCII characters in code, outside its strings, chars and comments. */
export function codeNames(code: string, language: CodeLanguage): Span[] {
  if (!hasOdd(code)) return [];
  const out: Span[] = [];
  for (const m of code.matchAll(TOKENS[language])) {
    const token = m[0];
    if (!/^["'#/]/.test(token) && hasOdd(token)) out.push([m.index, m.index + token.length]);
  }
  return out;
}

/** A sentence of the app around a name from the APK: before it, and after it. */
export function around(sentence: string, name: string): readonly [string, string] | null {
  const at = hasOdd(name) ? sentence.indexOf(name) : -1;
  return at < 0 ? null : [sentence.slice(0, at), sentence.slice(at + name.length)];
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

/** Where the tip goes: under what it explains, or over it near the bottom; inside the window. */
export function placeTip(
  anchor: Box,
  size: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
  gap = 6,
  margin = 8,
): { readonly left: number; readonly top: number } {
  const below = anchor.bottom + gap;
  const top =
    below + size.height + margin <= view.height ? below : anchor.top - gap - size.height;
  const clamp = (value: number, max: number) => Math.max(margin, Math.min(value, max));
  return {
    left: clamp(anchor.left, view.width - size.width - margin),
    top: clamp(top, view.height - size.height - margin),
  };
}
