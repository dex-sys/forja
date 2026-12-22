import { describe, expect, it, vi } from 'vitest';
import { characterNames } from './character-names';

describe('character names', () => {
  it('asks once per character, and again after a failure', async () => {
    const ask = vi.fn((points: number[]) =>
      Promise.resolve(points.map((codePoint) => ({ codePoint, name: `N${codePoint}` }))),
    );
    const failing = vi.fn(() => Promise.reject(new Error('down')));
    expect((await characterNames([1001], failing)).get(1001)).toBeUndefined();
    expect((await characterNames([1001], ask)).get(1001)).toBe('N1001');
    await characterNames([1001], ask);
    expect(ask).toHaveBeenCalledOnce();
    await characterNames([1001, 1002], ask);
    expect(ask).toHaveBeenLastCalledWith([1002]);
  });
});
