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

  it('goes to the first match inside a selection made by hand, as before the limit', () => {
    const at = 5500 * line.length;
    expect(toward(at + 2, at + 3 * line.length, 1)).toBe(at + 11);
    // A match that is selected is not cut in two.
    const pairs = EditorState.create({ doc: 'aaaa\n'.repeat(MAX_MATCHES) });
    const aa = spec('aa');
    const far = 5 * (MAX_MATCHES - 1);
    expect(findToward(pairs, aa, findMatches(pairs, aa), far, far + 2, 1)).toEqual([far + 2, far + 4]);
  });

  it('goes back one by one, and from the first to the last of the text', () => {
    const at = 5500 * line.length;
    expect(toward(at, at + 1, -1)).toBe(5499 * line.length + 11);
    expect(toward(5000 * line.length, 5000 * line.length + 1, -1)).toBe(end);
    expect(toward(0, 1, -1)).toBe(5999 * line.length + 11);
    expect(toward(11, 12, -1)).toBe(0);
  });

  it('finds whole matches there, and never what is between two', () => {
    const words = '"one", "two";\n'.repeat(MAX_MATCHES);
    const far = EditorState.create({ doc: words });
    const at = 14 * (MAX_MATCHES - 1); // the last line
    const word = spec('\\w+', { regexp: true });
    const literal = spec('"[^"]*"', { regexp: true });
    const go = (s: FindSpec, from: number, to: number, dir: -1 | 0 | 1) =>
      findToward(far, s, findMatches(far, s), from, to, dir);
    expect(go(word, at + 1, at + 4, 1)).toEqual([at + 8, at + 11]);
    // From inside a word, the next one: not its tail.
    expect(go(word, at + 2, at + 2, 0)).toEqual([at + 8, at + 11]);
    expect(go(literal, at + 7, at + 12, -1)).toEqual([at, at + 5]);
    expect(go(literal, at, at + 5, -1)).toEqual([at - 7, at - 2]);
    expect(isMatch(far, word, at + 1, at + 4)).toBe(true);
    expect(isMatch(far, word, at + 2, at + 4)).toBe(false);
  });

  it('ends when the caret is inside the last one counted, on several lines', () => {
    const blocks = EditorState.create({ doc: '{\n\n  a }\n'.repeat(MAX_MATCHES + 5) });
    const open = spec('\\{\\s+', { regexp: true });
    const found = findMatches(blocks, open);
    const [from, to] = found.ranges.at(-1) ?? [0, 0];
    expect(to).toBeGreaterThan(from + 3);
    expect(findToward(blocks, open, found, from + 1, from + 1, -1)).toEqual([from, to]);
  });

  it('knows the selection is a match there too', () => {
    const at = 5500 * line.length;
    expect(isMatch(state, t, at, at + 1)).toBe(true);
    expect(isMatch(state, t, at + 1, at + 2)).toBe(false);
    expect(isMatch(state, t, at, at)).toBe(false);
    expect(isMatch(state, t, 0, 1)).toBe(true);
  });
});
