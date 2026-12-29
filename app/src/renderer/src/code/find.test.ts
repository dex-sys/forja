import { EditorState, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  findMatches,
  matchAt,
  matchesIn,
  findToward,
  isMatch,
  matchToward,
  MAX_MATCHES,
  NO_FIND,
  seedOf,
  type FindSpec,
} from './find';

const doc = (s: string) => Text.of(s.split('\n'));
const spec = (search: string, more: Partial<FindSpec> = {}): FindSpec => ({
  ...NO_FIND,
  search,
  ...more,
});
const code = 'int a = b;\nreturn A + ab;\n// return\n';

describe('findMatches (S2-08)', () => {
  it('finds the text, ignoring case unless asked', () => {
    expect(findMatches(doc(code), spec('a')).ranges).toEqual([
      [4, 5],
      [18, 19],
      [22, 23],
    ]);
    expect(findMatches(doc(code), spec('A', { caseSensitive: true })).ranges).toEqual([[18, 19]]);
  });

  it('finds whole words only, when asked', () => {
    expect(findMatches(doc(code), spec('a', { wholeWord: true })).ranges).toEqual([
      [4, 5],
      [18, 19],
    ]);
  });

  it('takes the text literally, and a regex as one', () => {
    expect(findMatches(doc('a\\nb\na'), spec('\\n')).ranges).toEqual([[1, 3]]);
    expect(findMatches(doc(code), spec('ret.rn', { regexp: true })).ranges).toEqual([
      [11, 17],
      [29, 35],
    ]);
  });

  it('says a regex that does not compile is invalid, and finds nothing for it', () => {
    expect(findMatches(doc(code), spec('(', { regexp: true }))).toEqual({
      ranges: [],
      capped: false,
      valid: false,
    });
  });

  it('skips empty matches', () => {
    expect(findMatches(doc('bab'), spec('a*', { regexp: true })).ranges).toEqual([[1, 2]]);
  });

  it('stops counting at the limit', () => {
    const many = findMatches(doc('aaaaa'), spec('a'), 3);
    expect(many.ranges).toHaveLength(3);
    expect(many.capped).toBe(true);
    expect(findMatches(doc('aaa'), spec('a'), 3).capped).toBe(false);
  });

  it('finds nothing for an empty text', () => {
    expect(findMatches(doc(code), spec('')).ranges).toEqual([]);
  });
});

describe('moving between matches (S2-08)', () => {
  const m = findMatches(doc(code), spec('a')); // 4, 18, 22

  it('knows the match the selection is', () => {
    expect(matchAt(m, 18, 19)).toBe(1);
    expect(matchAt(m, 18, 18)).toBe(-1);
    expect(matchAt(m, 0, 1)).toBe(-1);
  });

  it('goes to the next and the previous one, round the ends', () => {
    expect(matchToward(m, 18, 19, 1)).toBe(2);
    expect(matchToward(m, 22, 23, 1)).toBe(0);
    expect(matchToward(m, 18, 19, -1)).toBe(0);
    expect(matchToward(m, 4, 5, -1)).toBe(2);
    // From a caret: the next one at it or after it.
    expect(matchToward(m, 18, 18, 1)).toBe(1);
    expect(matchToward(m, 30, 30, 1)).toBe(0);
  });

  it('keeps the match the caret is on while the text is typed', () => {
    expect(matchToward(m, 18, 19, 0)).toBe(1);
    expect(matchToward(m, 5, 5, 0)).toBe(1);
  });

  it('has none to go to without matches', () => {
    expect(matchToward(findMatches(doc(code), spec('zz')), 0, 0, 1)).toBe(-1);
  });

  it('gives the matches on screen, with one that starts before it', () => {
    const long = findMatches(doc('abcabcabc'), spec('abc')); // 0, 3, 6
    expect(matchesIn(long, 4, 5)).toEqual([[3, 6]]);
    expect(matchesIn(long, 3, 6)).toEqual([
      [3, 6],
      [6, 9],
    ]);
    expect(matchesIn(long, 10, 12)).toEqual([]);
  });
});

describe('seedOf (S2-08)', () => {
  it('starts from the selected name, else from the last search', () => {
    expect(seedOf('onCreate', 'old')).toBe('onCreate');
    expect(seedOf('', 'old')).toBe('old');
    expect(seedOf('a\nb', 'old')).toBe('old');
  });

  it('escapes the selected text in regex mode, so it finds itself', () => {
    expect(seedOf('a.b(', 'old', true)).toBe('a\\.b\\(');
    const text = 'x a.b( axb( a.b(';
    const m = findMatches(doc(text), spec(seedOf('a.b(', '', true), { regexp: true }));
    expect(m.ranges).toEqual([
      [2, 6],
      [12, 16],
    ]);
  });
});

describe('past the last match counted (#201)', () => {
  const line = 'to be or not\n'; // two "t", at 0 and 11
  const text = line.repeat(6000);
  const state = EditorState.create({ doc: text });
  const t = spec('t');
  const m = findMatches(state, t);
  const end = 4999 * line.length + 11; // the last one counted
  const toward = (from: number, to: number, dir: -1 | 0 | 1) =>
    findToward(state, t, m, from, to, dir)?.[0];

  it('goes on from the caret instead of back to the first one', () => {
    expect(m.capped).toBe(true);
    expect(m.ranges.at(-1)?.[0]).toBe(end);
    const caret = 5500 * line.length + 3;
    expect(toward(caret, caret, 0)).toBe(5500 * line.length + 11);
    expect(toward(end, end + 1, 1)).toBe(5000 * line.length);
    // At the end of the text, it does wrap.
    const last = 5999 * line.length + 11;
    expect(toward(last, last + 1, 1)).toBe(0);
  });

  it('goes back one by one, and from the first to the last of the text', () => {
    const at = 5500 * line.length;
    expect(toward(at, at + 1, -1)).toBe(5499 * line.length + 11);
    expect(toward(5000 * line.length, 5000 * line.length + 1, -1)).toBe(end);
    expect(toward(0, 1, -1)).toBe(5999 * line.length + 11);
    expect(toward(11, 12, -1)).toBe(0);
  });

  it('finds a match far back, and not half of a longer one', () => {
    const words = `${'x '.repeat(MAX_MATCHES + 1)}${'y'.repeat(50)}${' '.repeat(60_000)}`;
    const far = EditorState.create({ doc: words });
    const regexp = spec('x|y+', { regexp: true });
    const start = 2 * (MAX_MATCHES + 1);
    expect(findToward(far, regexp, findMatches(far, regexp), words.length, words.length, -1)).toEqual([
      start,
      start + 50,
    ]);
  });

  it('knows the selection is a match there too', () => {
    const at = 5500 * line.length;
    expect(isMatch(state, t, at, at + 1)).toBe(true);
    expect(isMatch(state, t, at + 1, at + 2)).toBe(false);
    expect(isMatch(state, t, at, at)).toBe(false);
    expect(isMatch(state, t, 0, 1)).toBe(true);
  });
});
