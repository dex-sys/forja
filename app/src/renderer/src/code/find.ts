import { SearchQuery } from '@codemirror/search';
import { EditorState, type Text } from '@codemirror/state';

/** What Ctrl+F looks for (S2-08): the text and its three options. */
export interface FindSpec {
  readonly search: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly regexp: boolean;
}

export const NO_FIND: FindSpec = {
  search: '',
  caseSensitive: false,
  wholeWord: false,
  regexp: false,
};

/** More than this many matches are not counted, nor marked: a `.` in regex mode. F3 still goes to them. */
export const MAX_MATCHES = 10_000;

/** Where the search found the text: `from`, `to` pairs in document order. */
export interface Matches {
  readonly ranges: readonly (readonly [number, number])[];
  /** Stopped at MAX_MATCHES: there are more. */
  readonly capped: boolean;
  /** False for a regex that does not compile; there are no matches then. */
  readonly valid: boolean;
}

export const NO_MATCHES: Matches = { ranges: [], capped: false, valid: true };

/**
 * Every match of `spec` in `doc`, with CodeMirror's own matching (case, whole word, regex).
 * The text is taken literally: `\n` is a backslash and an n, as in the code. A regex that
 * matches nothing (`a*` between two b) finds no empty matches.
 */
export function findMatches(doc: Text | EditorState, spec: FindSpec, limit = MAX_MATCHES): Matches {
  if (spec.search === '') return NO_MATCHES;
  const query = new SearchQuery({ ...spec, literal: true });
  if (!query.valid) return { ranges: [], capped: false, valid: false };
  const state = doc instanceof EditorState ? doc : EditorState.create({ doc });
  const ranges: [number, number][] = [];
  const cursor = query.getCursor(state);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    const { from, to } = next.value;
    if (from === to) continue;
    if (ranges.length === limit) return { ranges, capped: true, valid: true };
    ranges.push([from, to]);
  }
  return { ranges, capped: false, valid: true };
}

/** The first match that starts at or after `pos`, or -1. */
function firstFrom(ranges: Matches['ranges'], pos: number): number {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid];
    if (range && range[0] < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo < ranges.length ? lo : -1;
}

/** The index of the match that is exactly `from`–`to` (the selection), or -1. */
export function matchAt(matches: Matches, from: number, to: number): number {
  const i = firstFrom(matches.ranges, from);
  const range = i < 0 ? undefined : matches.ranges[i];
  return range?.[0] === from && range[1] === to ? i : -1;
}

/**
 * The match to go to from the selection `from`–`to`, wrapping at the ends; -1 with none.
 * - `1`: the next one after the selection's start (F3, Enter);
 * - `-1`: the last one before it (Shift+F3, Shift+Enter);
 * - `0`: the first one at or after its start (as the text is typed: the match the caret is on
 *   stays while it still matches).
 */
export function matchToward(matches: Matches, from: number, to: number, dir: -1 | 0 | 1): number {
  const { ranges } = matches;
  if (ranges.length === 0) return -1;
  if (dir === -1) {
    const after = firstFrom(ranges, from);
    const before = (after < 0 ? ranges.length : after) - 1;
    return before < 0 ? ranges.length - 1 : before;
  }
  const i = firstFrom(ranges, dir === 0 || from === to ? from : from + 1);
  return i < 0 ? 0 : i;
}

type Range = Matches['ranges'][number];

/** The first match of `query` that starts at `pos` or after it; null with none. */
function firstAfter(state: EditorState, query: SearchQuery, pos: number): Range | null {
  const cursor = query.getCursor(state, pos);
  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    const { from, to } = next.value;
    if (from !== to) return [from, to];
  }
  return null;
}

/** How far back the first look for the match before a place goes; each one after, twice that. */
const BACK = 10_000;

/** The last match of `query` that starts at `floor` or after it, and before `pos`; null with none. */
function lastBefore(state: EditorState, query: SearchQuery, floor: number, pos: number): Range | null {
  // One that `pos` is inside counts too.
  const end = state.doc.lineAt(pos).to;
  for (let size = BACK; ; size *= 2) {
    const start = Math.max(floor, pos - size);
    const cursor = query.getCursor(state, start, end);
    let last: Range | null = null;
    for (let next = cursor.next(); !next.done; next = cursor.next()) {
      const { from, to } = next.value;
      if (from >= pos) break;
      // At the very start of a look it may be only the end of a longer one.
      if (from !== to && (start === floor || from > start + 10)) last = [from, to];
    }
    if (last || start === floor) return last;
  }
}

/**
 * The match to go to, as {@link matchToward} says, also past the last one counted: from there it is
 * looked for in the text, and it only wraps when there are no more.
 */
export function findToward(
  state: EditorState,
  spec: FindSpec,
  matches: Matches,
  from: number,
  to: number,
  dir: -1 | 0 | 1,
): Range | null {
  const { ranges, capped } = matches;
  const last = ranges.at(-1);
  if (capped && last) {
    const query = new SearchQuery({ ...spec, literal: true });
    const first = ranges[0]?.[0] ?? 0;
    if (dir === -1 && (from > last[0] || from <= first)) {
      const pos = from > last[0] ? from : state.doc.length;
      return lastBefore(state, query, last[1], pos) ?? last;
    }
    const start = dir === 0 || from === to ? from : from + 1;
    if (dir !== -1 && start > last[0]) {
      const next = firstAfter(state, query, Math.max(start, last[1]));
      if (next) return next;
    }
  }
  return ranges[matchToward(matches, from, to, dir)] ?? null;
}

/** Whether `from`–`to` is a match, counted or not. */
export function isMatch(state: EditorState, spec: FindSpec, from: number, to: number): boolean {
  if (from === to) return false;
  const matches = findMatches(state, spec);
  if (matchAt(matches, from, to) >= 0) return true;
  if (!matches.capped || from < (matches.ranges.at(-1)?.[1] ?? 0)) return false;
  const found = firstAfter(state, new SearchQuery({ ...spec, literal: true }), from);
  return found?.[0] === from && found[1] === to;
}

/** The matches that touch `from`–`to` (what is on screen), for the editor to draw. */
export function matchesIn(
  matches: Matches,
  from: number,
  to: number,
): Matches['ranges'] {
  const { ranges } = matches;
  // A match that starts before `from` can still end inside it.
  let i = firstFrom(ranges, from);
  if (i < 0) i = ranges.length;
  while (i > 0 && (ranges[i - 1]?.[1] ?? 0) > from) i--;
  const out: (readonly [number, number])[] = [];
  for (; i < ranges.length; i++) {
    const range = ranges[i];
    if (!range || range[0] > to) break;
    out.push(range);
  }
  return out;
}

/**
 * The text a Ctrl+F starts with: the selected text when it is on one line (a name to look for),
 * else what was searched last. In regex mode the selected text is escaped, so it finds itself.
 */
export function seedOf(selected: string, last: string, regexp = false): string {
  if (selected === '' || selected.includes('\n') || selected.length > 200) return last;
  return regexp ? escapeRegExp(selected) : selected;
}

/** `text` as a regex that matches exactly it. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
