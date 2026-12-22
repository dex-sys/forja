// The results as the list shows them (S2-07): sections, then classes or files, then lines.
import type { SearchGroup, TextScope } from '@shared/protocol';
import type { RunState } from './runner';

/** Groups start open until about this many rows are showing. */
export const EXPANDED_ROWS = 500;
/** The engine stops counting a class's matches here. */
export const COUNT_CAP = 10_000;

export type SectionKind = 'names' | TextScope;

export const sectionKey = (kind: SectionKind) => `section:${kind}`;
export const groupKey = (kind: TextScope, group: SearchGroup) => `${kind}:${group.node.id}`;

/** All the matches of some groups; `capped` if any of them was not counted to the end. */
export function countMatches(groups: readonly SearchGroup[]): {
  readonly count: number;
  readonly capped: boolean;
} {
  let count = 0;
  let capped = false;
  for (const g of groups) {
    count += g.count;
    if (g.count >= COUNT_CAP) capped = true;
  }
  return { count, capped };
}

/**
 * Which sections and groups are open. What was decided stays: results arrive out of order, and a
 * group already on screen must not close because one came in above it. A new group opens while
 * fewer than EXPANDED_ROWS rows show, counted as if every section were open: opening one must
 * not bring thousands of lines at once. The same map back if nothing is new.
 */
export function decideExpansion(
  previous: ReadonlyMap<string, boolean>,
  run: RunState,
  limit = EXPANDED_ROWS,
): ReadonlyMap<string, boolean> {
  const added = new Map<string, boolean>();
  const decide = (key: string, open: boolean) => {
    const known = previous.get(key);
    if (known !== undefined) return known;
    added.set(key, open);
    return open;
  };
  let rows = 0;
  if (run.names.hits.length > 0) {
    rows++;
    decide(sectionKey('names'), true);
    rows += run.names.hits.length;
  }
  for (const kind of ['code', 'resources'] as const) {
    const groups = run[kind]?.groups ?? [];
    if (groups.length === 0) continue;
    rows++;
    decide(sectionKey(kind), true);
    for (const g of groups) {
      rows++;
      const open = decide(groupKey(kind, g), rows < limit);
      if (open) rows += g.places.length + (g.count > g.places.length ? 1 : 0);
    }
  }
  return added.size === 0 ? previous : new Map([...previous, ...added]);
}
