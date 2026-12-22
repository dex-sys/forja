// The Search tab is not one of the classes (S2-07): it is pinned first, and the tab keys go
// round through it like any other.

export const SEARCH_TAB = 'search';

export type TabKeyId = number | typeof SEARCH_TAB;

/** The Search tab of a project: whether it is open, and whether it was last put in front. */
export interface SearchTab {
  readonly open: boolean;
  readonly front: boolean;
}

export const CLOSED_SEARCH: SearchTab = { open: false, front: false };

/** Search is on screen: it was put in front, or there is no class to show. */
export function isSearchInFront(tab: SearchTab, classTabs: number): boolean {
  return tab.open && (tab.front || classTabs === 0);
}

/** The tab `by` places from the one in front, round the ends; null if there is no other. */
export function neighbourInBar(
  classIds: readonly number[],
  active: number | null,
  search: SearchTab,
  by: -1 | 1,
): TabKeyId | null {
  const bar: TabKeyId[] = search.open ? [SEARCH_TAB, ...classIds] : [...classIds];
  const front = isSearchInFront(search, classIds.length) ? SEARCH_TAB : active;
  const at = bar.findIndex((id) => id === front);
  if (at < 0 || bar.length < 2) return null;
  return bar[(at + by + bar.length) % bar.length] ?? null;
}
