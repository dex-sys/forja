import { describe, expect, it } from 'vitest';
import { CLOSED_SEARCH, isSearchInFront, neighbourInBar, SEARCH_TAB } from './tab-order';

const behind = { open: true, front: false };
const front = { open: true, front: true };

describe('the tab bar with Search', () => {
  it('goes round with Search first', () => {
    expect(neighbourInBar([1, 2], 1, behind, -1)).toBe(SEARCH_TAB);
    expect(neighbourInBar([1, 2], 2, behind, 1)).toBe(SEARCH_TAB);
    expect(neighbourInBar([1, 2], 1, front, 1)).toBe(1);
    expect(neighbourInBar([1, 2], 1, front, -1)).toBe(2);
  });
  it('goes round the classes in the bar order', () => {
    expect(neighbourInBar([1, 2, 3], 3, CLOSED_SEARCH, 1)).toBe(1);
    expect(neighbourInBar([1, 2, 3], 1, CLOSED_SEARCH, -1)).toBe(3);
  });
  it('leaves Search out while it is closed', () => {
    expect(neighbourInBar([1, 2], 1, CLOSED_SEARCH, -1)).toBe(2);
    expect(neighbourInBar([1], 1, CLOSED_SEARCH, 1)).toBeNull();
  });
  it('has Search in front when there is no class', () => {
    expect(isSearchInFront(behind, 0)).toBe(true);
    expect(isSearchInFront(behind, 1)).toBe(false);
    expect(isSearchInFront(CLOSED_SEARCH, 0)).toBe(false);
    expect(neighbourInBar([], null, behind, 1)).toBeNull();
  });
});
