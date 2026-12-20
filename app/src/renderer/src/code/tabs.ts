import type { TreeNode } from '@shared/protocol';
import { classIdName } from './code-model';

/**
 * An open class (S2-01, RF-05). A tab shows the code of a top-level class: an inner class opens
 * in its class's tab, at its declaration, as the code is the same.
 */
export interface OpenTab<T> {
  /** Stays with the tab while it lives: React's key and the tab list's. */
  readonly id: number;
  /** The class last opened in it, as the code pane asks for it. */
  readonly node: TreeNode;
  /** The top-level class whose code it shows, once known; until then, the node's. */
  readonly classId: string;
  /** Its label: the top-level class's name, once known; until then, the node's. */
  readonly name: string;
  /** Where to show the code when the tab comes back: where it opened, then where it was left. */
  readonly target: T | null;
  /** A fixed tab stays; the preview one (italic, at most one) is reused by the next opening. */
  readonly fixed: boolean;
}

export interface TabSet<T> {
  readonly tabs: readonly OpenTab<T>[];
  /** The tab on screen; null when there is none. */
  readonly active: number | null;
  readonly next: number;
  /** The top-level class of each class seen so far, inner ones included (see `learn`). */
  readonly tops: ReadonlyMap<string, string>;
}

export const noTabs: TabSet<never> = { tabs: [], active: null, next: 1, tops: new Map() };

export function activeTab<T>(set: TabSet<T>): OpenTab<T> | null {
  return set.tabs.find((t) => t.id === set.active) ?? null;
}

/** The top-level class of `classId`, if known, else itself. */
function topOf(set: TabSet<unknown>, classId: string): string {
  return set.tops.get(classId) ?? classId;
}

/** The tab that shows `classId`'s code, if any. */
export function tabOf<T>(set: TabSet<T>, classId: string): OpenTab<T> | null {
  const top = topOf(set, classId);
  return set.tabs.find((t) => t.classId === top) ?? null;
}

function replace<T>(tabs: readonly OpenTab<T>[], tab: OpenTab<T>): OpenTab<T>[] {
  return tabs.map((t) => (t.id === tab.id ? tab : t));
}

/**
 * Opens `node`, at `target`, and makes it the active tab. A class with a tab of its own goes
 * there (and stays fixed if it was). Otherwise it replaces the preview tab, or, `fixed`, or with
 * no preview tab, comes in to the right of the active one.
 */
export function openTab<T>(
  set: TabSet<T>,
  node: TreeNode,
  target: T | null,
  fixed = false,
): TabSet<T> {
  const own = tabOf(set, node.id);
  if (own) {
    const tab = { ...own, node, target, fixed: own.fixed || fixed };
    return { ...set, tabs: replace(set.tabs, tab), active: tab.id };
  }
  const classId = topOf(set, node.id);
  const known = classId !== node.id;
  const fresh = {
    node,
    classId,
    name: known ? classIdName(classId) : node.name,
    target,
    fixed,
  };
  const preview = fixed ? undefined : set.tabs.find((t) => !t.fixed);
  if (preview) {
    const tab = { ...fresh, id: preview.id };
    return { ...set, tabs: replace(set.tabs, tab), active: tab.id };
  }
  const tab = { ...fresh, id: set.next };
  const at = set.tabs.findIndex((t) => t.id === set.active);
  const tabs = [...set.tabs];
  tabs.splice(at < 0 ? tabs.length : at + 1, 0, tab);
  return { ...set, tabs, active: tab.id, next: set.next + 1 };
}

/** The tab keeps the place it was left at, to come back to it. */
export function leaveTab<T>(set: TabSet<T>, id: number, target: T): TabSet<T> {
  const tab = set.tabs.find((t) => t.id === id);
  return tab ? { ...set, tabs: replace(set.tabs, { ...tab, target }) } : set;
}

export function fixTab<T>(set: TabSet<T>, id: number): TabSet<T> {
  const tab = set.tabs.find((t) => t.id === id);
  return tab && !tab.fixed ? { ...set, tabs: replace(set.tabs, { ...tab, fixed: true }) } : set;
}

/**
 * Closes a tab. Closing the active one makes its right neighbour active, or its left one if it
 * was the last.
 */
export function closeTab<T>(set: TabSet<T>, id: number): TabSet<T> {
  const at = set.tabs.findIndex((t) => t.id === id);
  if (at < 0) return set;
  const tabs = set.tabs.filter((t) => t.id !== id);
  if (set.active !== id) return { ...set, tabs };
  const next = tabs[at] ?? tabs[at - 1] ?? null;
  return { ...set, tabs, active: next?.id ?? null };
}

export function closeOtherTabs<T>(set: TabSet<T>, id: number): TabSet<T> {
  const tab = set.tabs.find((t) => t.id === id);
  return tab ? { ...set, tabs: [tab], active: tab.id } : set;
}

/** The tab `by` places away from the active one, in the bar's order, round the ends. */
export function neighbourTab<T>(set: TabSet<T>, by: -1 | 1): OpenTab<T> | null {
  const n = set.tabs.length;
  const at = set.tabs.findIndex((t) => t.id === set.active);
  if (at < 0 || n < 2) return null;
  return set.tabs[(at + by + n) % n] ?? null;
}

/** Moves a tab to `index` in the bar (clamped to its ends). */
export function moveTab<T>(set: TabSet<T>, id: number, index: number): TabSet<T> {
  const at = set.tabs.findIndex((t) => t.id === id);
  const tab = set.tabs[at];
  if (!tab) return set;
  const tabs = set.tabs.filter((t) => t.id !== id);
  const to = Math.max(0, Math.min(tabs.length, index));
  if (to === at) return set;
  tabs.splice(to, 0, tab);
  return { ...set, tabs };
}

/**
 * The code of `node` arrived: it is `classId`'s, named `name`, and it declares `declared` (its
 * inner classes, itself included). The tab showing `node` takes that class as its own; if
 * another tab already showed it, the two become one, where the older one was.
 */
export function learn<T>(
  set: TabSet<T>,
  node: TreeNode,
  classId: string,
  name: string,
  declared: readonly string[],
): TabSet<T> {
  const tops = new Map(set.tops);
  for (const d of declared) tops.set(d, classId);
  tops.set(node.id, classId);
  const learnt = { ...set, tops };
  const tab = set.tabs.find((t) => t.node === node);
  if (!tab) return learnt;
  const other = set.tabs.find((t) => t.id !== tab.id && t.classId === classId);
  if (!other) {
    if (tab.classId === classId && tab.name === name) return learnt;
    return { ...learnt, tabs: replace(set.tabs, { ...tab, classId, name }) };
  }
  const merged = { ...other, node, target: tab.target, name, fixed: other.fixed || tab.fixed };
  const tabs = replace(set.tabs, merged).filter((t) => t.id !== tab.id);
  const active = set.active === tab.id ? merged.id : set.active;
  return { ...learnt, tabs, active };
}
