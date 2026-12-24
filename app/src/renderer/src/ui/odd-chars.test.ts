import { describe, expect, it } from 'vitest';
import {
  around,
  EDITOR_SPECIALS,
  codeNames,
  hasOdd,
  isUnseen,
  oddCodePoints,
  placeTip,
  readPoints,
  runs,
  spansOf,
  writePoints,
} from './odd-chars';

const CYRILLIC = 'Main\u0410ctivity';
const BOLD_A = '\u{1D400}';

describe('odd characters', () => {
  it('tells ASCII names apart', () => {
    expect(hasOdd('a$b_1 (int)')).toBe(false);
    expect(hasOdd(CYRILLIC)).toBe(true);
  });

  it('lists the distinct code points in order, surrogate pairs whole', () => {
    expect(oddCodePoints(`${BOLD_A}é`, undefined, 'é\u0410')).toEqual([0x1d400, 0xe9, 0x410]);
    expect(readPoints(writePoints([0x1d400, 0x410]))).toEqual([0x1d400, 0x410]);
    expect(readPoints('')).toEqual([]);
  });

  it('knows the characters that draw nothing or reorder', () => {
    for (const c of ['\u200b', '\u202e', '\u00ad', '\u3164', '\u00a0', '\ufe0f', '\u0085']) {
      expect(isUnseen(c), c.codePointAt(0)?.toString(16)).toBe(true);
    }
    for (const c of ['a', ' ', '\u0410', 'é', BOLD_A, '\u05d0']) expect(isUnseen(c)).toBe(false);
  });

  it('has the editor draw exactly the characters that cannot be seen', () => {
    const differ: string[] = [];
    for (let point = 0x80; point <= 0x10ffff; point++) {
      const char = String.fromCodePoint(point);
      EDITOR_SPECIALS.lastIndex = 0;
      if (EDITOR_SPECIALS.test(char) !== isUnseen(char)) differ.push(point.toString(16));
    }
    expect(differ).toEqual([]);
    for (const c of ['\u0000', '\u001b', '\u007f']) expect(c.match(EDITOR_SPECIALS)).toHaveLength(1);
    expect('a b\t\n'.match(EDITOR_SPECIALS)).toBeNull();
  });

  it('cuts a name into ASCII, odd and matched runs', () => {
    const cut = runs(CYRILLIC, [[3, 6]], [[0, CYRILLIC.length]]);
    expect(cut.map((r) => [r.text, r.marked, r.odd])).toEqual([
      ['Mai', false, false],
      ['n', true, false],
      ['\u0410', true, true],
      ['c', true, false],
      ['tivity', false, false],
    ]);
  });

  it('never splits a surrogate pair, even by a match inside it', () => {
    const cut = runs(`a${BOLD_A}b`, [[2, 3]], [[0, 4]]);
    expect(cut.map((r) => r.text)).toEqual(['a', BOLD_A, 'b']);
    expect(cut[1]).toMatchObject({ marked: true, odd: true });
  });

  it('keeps each unseen character apart, and marks nothing outside names', () => {
    expect(runs('a\u200b\u200b', [], [[0, 3]]).map((r) => r.unseen)).toEqual([false, true, true]);
    expect(runs('"é"', [], []).map((r) => r.odd)).toEqual([false]);
  });

  it('goes through a long list of spans once', () => {
    const many: [number, number][] = Array.from({ length: 50_000 }, (_, i) => [i * 2, i * 2 + 1]);
    const cut = runs('\u200ba'.repeat(50_000), [], many);
    expect(cut).toHaveLength(100_000);
    expect(cut.at(-2)).toMatchObject({ name: 49_999, unseen: true });
    expect(cut.at(-1)).toMatchObject({ name: -1, unseen: false });
  });

  it('joins matched positions into spans', () => {
    expect(spansOf([4, 0, 1])).toEqual([
      [0, 2],
      [4, 5],
    ]);
  });

  it('draws the letters a query matched in runs, ignoring those outside the name', () => {
    const cut = (text: string, marks: number[]) =>
      runs(text, spansOf(marks), []).map((r) => [r.text, r.marked]);
    expect(cut('BarcodeActivity', [0, 7, 8, 9])).toEqual([
      ['B', true],
      ['arcode', false],
      ['Act', true],
      ['ivity', false],
    ]);
    expect(cut('run', [])).toEqual([['run', false]]);
    expect(cut('ab', [-1, 1, 5])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });

  it('finds odd names in code, not in strings, chars or comments', () => {
    const java = `class ${CYRILLIC} { // é\n  /* é\n é */ String s = "é \\" é"; char c = 'é';\n  int caf\u00e9; }`;
    expect(codeNames(java, 'java').map(([a, b]) => java.slice(a, b))).toEqual([CYRILLIC, 'caf\u00e9']);
    const smali = `.class Lcom/x/${CYRILLIC}; # é\n const-string v0, "é # é"`;
    expect(codeNames(smali, 'smali').map(([a, b]) => smali.slice(a, b))).toEqual([CYRILLIC]);
    expect(codeNames('int a; // é', 'java')).toEqual([]);
  });

  it('splits a sentence around an odd name only', () => {
    expect(around(`Decompiling ${CYRILLIC}…`, CYRILLIC)).toEqual(['Decompiling ', '…']);
    expect(around('Decompiling Main…', 'Main')).toBeNull();
  });

  it('keeps the tip inside the window', () => {
    const view = { width: 800, height: 600 };
    const size = { width: 300, height: 100 };
    expect(placeTip({ left: 40, top: 20, bottom: 40 }, size, view)).toEqual({ left: 40, top: 46 });
    expect(placeTip({ left: 790, top: 560, bottom: 580 }, size, view)).toEqual({
      left: 492,
      top: 454,
    });
  });
});
