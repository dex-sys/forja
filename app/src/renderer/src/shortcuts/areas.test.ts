import { describe, expect, it } from 'vitest';
import { nextArea } from './areas';

describe('the areas F6 goes through', () => {
  it('goes round both ways', () => {
    expect(nextArea(5, 0, 1)).toBe(1);
    expect(nextArea(5, 4, 1)).toBe(0);
    expect(nextArea(5, 0, -1)).toBe(4);
    expect(nextArea(1, 0, 1)).toBe(0);
  });

  it('starts at the first from nowhere, and does nothing with no areas', () => {
    expect(nextArea(5, -1, 1)).toBe(0);
    expect(nextArea(5, -1, -1)).toBe(0);
    expect(nextArea(0, -1, 1)).toBe(-1);
  });
});
