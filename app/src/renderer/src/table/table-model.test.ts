import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { StringRow } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import {
  CELL_CHARS,
  cellOf,
  COPY_SLICE,
  copyOf,
  copyOfMany,
  drawable,
  fold,
  LOOK_ALIKES,
  needleOf,
  referenceOf,
  rowMatches,
  spanOf,
  tableLocaleOf,
  UNSEEN_DRAWN,
  unseenSpans,
  type FilterIn,
} from './table-model';

const row = (name: string, value: string, kind: StringRow['kind'] = 'string'): StringRow => ({
  name,
  value,
  kind,
  line: 1,
  file: 'res:res/values/strings.xml',
});

const found = (text: string, query: string) => {
  const needle = needleOf(query);
  return needle && spanOf(text, needle);
};

describe('the filter of the strings table', () => {
  it('looks in the name, the value or both', () => {
    const where = (query: string, in_: FilterIn) => {
      const needle = needleOf(query);
      return needle !== null && rowMatches(row('greeting', 'Hello'), needle, in_);
    };
    expect([where('greet', 'both'), where('greet', 'name'), where('greet', 'value')]).toEqual([true, true, false]);
    expect([where('hell', 'both'), where('hell', 'name'), where('hell', 'value')]).toEqual([true, false, true]);
    expect(needleOf('')).toBeNull();
  });

  it('ignores case and marks where it is', () => {
    expect(found('Say HELLO', 'hello')).toEqual([4, 9]);
    expect(found('Say hello', 'bye')).toBeNull();
    // İ would be two characters in lower case: the places stay.
    expect(found('İİ ok', 'OK')).toEqual([3, 5]);
  });

  it('finds look-alikes typing Latin letters, and the odd text typed as it is', () => {
    // "pаypal" with a Cyrillic а.
    expect(found('p\u0430ypal', 'paypal')).toEqual([0, 6]);
    expect(found('p\u0430ypal', 'p\u0430y')).toEqual([0, 3]);
    expect(found('paypal', 'p\u0430y')).toEqual([0, 3]);
    expect(fold('\uFF21\uFF42')).toBe('Ab');
  });

  it('folds the same letters as the engine', () => {
    const java = readFileSync(
      resolve(__dirname, '../../../../../engine/jadx-adapter/src/main/java/forja/adapter/LookAlikes.java'),
      'utf8',
    );
    const pairs = [...java.matchAll(/case ((?:'\\u[0-9A-F]{4}'(?:, )?)+) -> '(\w)';/g)].flatMap(
      ([, alikes, ascii]) =>
        [...(alikes ?? '').matchAll(/\\u([0-9A-F]{4})/g)].map(
          ([, hex]) => [String.fromCharCode(parseInt(hex ?? '', 16)), ascii] as const,
        ),
    );
    expect(pairs.length).toBeGreaterThan(40);
    expect(Object.fromEntries(pairs)).toEqual(LOOK_ALIKES);
  });
});

describe('copying strings', () => {
  it('gives one value as it is, and several as lines of name and value', () => {
    expect(copyOf([row('a', 'one\ttab')])).toBe('one\ttab');
    expect(copyOf([row('a', 'x\ty'), row('days[one]', 'z\n', 'plural')])).toBe(
      'a\tx\\ty\ndays[one]\tz\\n',
    );
  });

  it('puts many rows together in slices, giving the same', async () => {
    const rows = Array.from({ length: COPY_SLICE * 2 + 1 }, (_, i) => row(`s${String(i)}`, String(i)));
    expect(await copyOfMany(rows)).toBe(copyOf(rows));
  });

  it('names the resource as code does', () => {
    expect(referenceOf(row('app_name', ''))).toBe('R.string.app_name');
    expect(referenceOf(row('days[one]', '', 'plural'))).toBe('R.plurals.days');
    expect(referenceOf(row('week[1]', '', 'array'))).toBe('R.array.week');
  });
});

describe('what a row draws', () => {
  it('cuts a long value, keeping the match in sight', () => {
    expect(cellOf('short', [0, 1])).toEqual({ text: 'short', span: [0, 1] });
    const long = 'x'.repeat(2000) + 'needle' + 'y'.repeat(2000);
    const cell = cellOf(long, [2000, 2006]);
    expect(cell.text.length).toBe(CELL_CHARS + 2);
    expect(cell.text.slice(...(cell.span ?? [0, 0]))).toBe('needle');
    expect(cellOf(long, null).text).toBe('x'.repeat(CELL_CHARS) + '…');
  });

  it('marks only what cannot be seen in a value', () => {
    expect(unseenSpans('año \u202E!')).toEqual([[4, 5]]);
    expect(unseenSpans('\u200b\u200bx\u200b')).toEqual([[0, 2], [3, 4]]);
  });

  it('does not draw a value past too many hidden characters, and says how much is left', () => {
    expect(drawable('año')).toEqual({ text: 'año', left: 0 });
    const some = `a${'\u200b'.repeat(UNSEEN_DRAWN)}b`;
    expect(drawable(some)).toEqual({ text: some, left: 0 });
    expect(drawable(`${some}\u200bcd`)).toEqual({ text: some, left: 3 });
  });

  it('knows the files of strings and their language', () => {
    expect(tableLocaleOf('res:res/values/strings.xml')).toBe('');
    expect(tableLocaleOf('res:res/values-pt-rBR/plurals.xml')).toBe('pt-rBR');
    expect(tableLocaleOf('res:res/values/colors.xml')).toBeNull();
    expect(tableLocaleOf('res:assets/values/strings.xml')).toBeNull();
  });
});
