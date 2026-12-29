import { expect, it } from 'vitest';
import { lineSplitter } from './lines';

function split(max: number, ...chunks: Buffer[]): { lines: string[]; tooLong: number } {
  const lines: string[] = [];
  let tooLong = 0;
  const read = lineSplitter(max, (line) => lines.push(line), () => tooLong++);
  chunks.forEach(read);
  return { lines, tooLong };
}

it('joins lines cut anywhere, also inside a character', () => {
  const all = Buffer.from('uno\nañ€😀\n\nlast');
  for (let at = 0; at <= all.length; at++) {
    expect(split(100, all.subarray(0, at), all.subarray(at)).lines).toEqual(['uno', 'añ€😀', '']);
  }
});

it('leaves out whole the lines that are too long, and only those', () => {
  const read = split(5, ...['12345\n123', '456\nab', '\n1234567\n', 'cd\n'].map((s) => Buffer.from(s)));
  expect(read).toEqual({ lines: ['12345', 'ab', 'cd'], tooLong: 2 });
});
