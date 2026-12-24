import { describe, expect, it } from 'vitest';
import { nameProblem } from './java-name';

describe('a name the user types', () => {
  it('takes a Java identifier of any left-to-right script', () => {
    for (const name of ['token', '_a', '$b2', 'año', 'ключ', '名前', 'var']) {
      expect(nameProblem(name), name).toBeNull();
    }
  });

  it('refuses what the engine refuses', () => {
    expect(nameProblem('')).toBe('empty');
    expect(nameProblem('a'.repeat(201))).toBe('tooLong');
    for (const name of ['1a', 'a b', 'a.b', '<b>x</b>', 'a\u202eb', 'a\u200bb', 'שלום', 'مفتاح', 'ㅤ', 'a‿b']) {
      expect(nameProblem(name), name).toBe('notAnIdentifier');
    }
    for (const name of ['class', 'null', '_']) expect(nameProblem(name), name).toBe('reservedWord');
    expect(nameProblem('record', true)).toBe('reservedWord');
  });
});
