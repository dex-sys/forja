import { describe, expect, it } from 'vitest';
import { firstFrom, oddNamesOf } from './odd-names';

const CLASS = 'com.x.Main\u0410ctivity';

describe('odd names of a document', () => {
  it('are, in XML, the annotated class names only', () => {
    const code = `<a label="é" name="${CLASS}"/>`;
    const from = code.indexOf(CLASS);
    const names = oddNamesOf({
      code,
      annotations: [[from, from + CLASS.length, 'class', 'Lx;', false]],
      language: 'xml',
    });
    expect(names).toEqual([[from, from + CLASS.length]]);
    expect(oddNamesOf({ code, annotations: [], language: 'json' })).toEqual([]);
  });

  it('finds the first one from a position', () => {
    const names = [
      [0, 2],
      [5, 8],
    ] as const;
    expect([0, 2, 3, 8, 9].map((pos) => firstFrom(names, pos))).toEqual([0, 0, 1, 1, 2]);
  });
});
