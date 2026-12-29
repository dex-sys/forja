import type { TreeNode } from '@shared/protocol';
import { packageName } from '../format';
import { isResourceId, RESOURCE_PREFIX } from '../project/tree/node-kinds';
import { classIdName, type CodeViewKind } from './code-model';

/**
 * A tab beside the classes that is not a node of the tree: a graph (of a traced value, S3-16, a
 * method's flow, S2-17, or calls, S2-18) the strings table (S2-11) or the APK's summary (S2-14), or
 * the Frida panel (S5-03).
 */
export interface GraphNode {
  readonly what: 'trace' | 'flow' | 'calls' | 'ego' | 'table' | 'summary' | 'frida';
  readonly id: `graph:${number}`;
  readonly kind: 'graph';
  /** The value's or the method's name, as the code writes it: from the APK. */
  readonly name: string;
  readonly hasChildren: false;
}

/** What a tab, and a visit of the history, can show. */
export type TabNode = TreeNode | GraphNode;

export const isCodeNode = (node: TabNode): node is TreeNode => node.kind !== 'graph';

/**
 * An open class (S2-01, RF-05). A tab shows the code of a top-level class: an inner class opens
 * in its class's tab, at its declaration, as the code is the same.
 */
export interface OpenTab<T> {
  /** Stays with the tab while it lives: React's key and the tab list's. */
  readonly id: number;
  /** The class last opened in it, as the code pane asks for it. */
  readonly node: TabNode;
  /** The top-level class whose code it shows, once known; until then, the node's. */
  readonly classId: string;
  /** Its label: the top-level class's name, once known; until then, the node's. */
  readonly name: string;
  /** Where to show the code when the tab comes back: where it opened, then where it was left. */
  readonly target: T | null;
  /** A fixed tab stays; the preview one (italic, at most one) is reused by the next opening. */
  readonly fixed: boolean;
  /** Java or smali (S2-09): each tab keeps its own, and a class opened anew shows Java. */
  readonly view: CodeViewKind;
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

/**
 * The tab whose code the code pane shows: the active one, or, with a graph in front (S3-16), the
 * code tab used last (`last`), so its scroll is not lost behind it; failing that, any.
 */
export function codeTabOf<T>(
  set: TabSet<T>,
  last: number | null,
): (OpenTab<T> & { readonly node: TreeNode }) | null {
  const code = set.tabs.filter((t): t is OpenTab<T> & { node: TreeNode } => isCodeNode(t.node));
  return (
    code.find((t) => t.id === set.active) ?? code.find((t) => t.id === last) ?? code[0] ?? null
  );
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
 * there (and stays fixed if it was); with no target, the class that tab shows stays where it was
 * left. Otherwise it replaces the preview tab, or, `fixed`, or with
 * no preview tab, comes in to the right of the active one.
 *
 * A graph (S3-16) is never a preview: it comes in fixed.
 *
 * `view` is the view the target is in (S2-09), if it is in one (a place in the code); null keeps
 * the tab's, and a class opened anew shows Java.
 */
export function openTab<T>(
  set: TabSet<T>,
  node: TabNode,
  target: T | null,
  fixed = false,
  view: CodeViewKind | null = null,
): TabSet<T> {
  const kept = fixed || node.kind === 'graph';
  const own = tabOf(set, node.id);
  if (own) {
    // Opened at no particular place, the class it already shows: where it was left.
    const keep = target === null && node.id === own.node.id;
    const tab = {
      ...own,
      node,
      target: keep ? own.target : target,
      fixed: own.fixed || kept,
      view: keep ? own.view : (view ?? own.view),
    };
    return { ...set, tabs: replace(set.tabs, tab), active: tab.id };
  }
  const classId = topOf(set, node.id);
  const known = classId !== node.id;
  const fresh = {
    node,
    classId,
    name: known ? classIdName(classId) : node.name,
    target,
    fixed: kept,
    view: view ?? 'java',
  };
  const preview = kept ? undefined : set.tabs.find((t) => !t.fixed);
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

/**
 * The tab shows the other view of its class (S2-09), at `target`: what the caret was in, so the
 * same method stays in view. Not a jump: the history and the other tabs do not change.
 */
export function switchView<T>(set: TabSet<T>, id: number, view: CodeViewKind, target: T): TabSet<T> {
  const tab = set.tabs.find((t) => t.id === id);
  return tab ? { ...set, tabs: replace(set.tabs, { ...tab, view, target }) } : set;
}

/**
 * The tab keeps the place it was left at, to come back to it, and the view that place is in
 * (S2-09): left while switching views, it was still in the old one.
 */
export function leaveTab<T>(
  set: TabSet<T>,
  id: number,
  target: T,
  view: CodeViewKind | null = null,
): TabSet<T> {
  const tab = set.tabs.find((t) => t.id === id);
  return tab
    ? { ...set, tabs: replace(set.tabs, { ...tab, target, view: view ?? tab.view }) }
    : set;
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
 * The code of `node` arrived: it is `classId`'s, named `name` (null: the tabs keep theirs, for
 * smali names classes by their descriptors, S2-09), and it declares `declared` (its
 * inner classes, itself included). The tab showing `node` takes that class as its own, and so
 * does any other tab opened on one of those classes before anyone knew where it lived. Tabs that
 * end up on the same class become one, in the place of the first: it keeps the class and place
 * of the one on screen, or of the one `node` arrived for.
 */
export function learn<T>(
  set: TabSet<T>,
  node: TabNode,
  classId: string,
  name: string | null,
  declared: readonly string[],
): TabSet<T> {
  const tops = new Map(set.tops);
  for (const d of declared) tops.set(d, classId);
  tops.set(node.id, classId);
  const learnt = { ...set, tops };
  let changed = false;
  const byClass = new Map<string, number>();
  const tabs: OpenTab<T>[] = [];
  let active = set.active;
  for (const t of set.tabs) {
    const top = t.node === node ? classId : (tops.get(t.classId) ?? t.classId);
    const named = top === classId && name !== null ? name : t.name;
    const tab = top === t.classId && named === t.name ? t : { ...t, classId: top, name: named };
    if (tab !== t) changed = true;
    const at = byClass.get(top);
    const first = at === undefined ? undefined : tabs[at];
    if (at === undefined || !first) {
      byClass.set(top, tabs.length);
      tabs.push(tab);
      continue;
    }
    changed = true;
    const wins = t.id === set.active || (t.node === node && first.id !== set.active);
    tabs[at] = {
      ...first,
      ...(wins ? { node: t.node, target: t.target, view: t.view } : {}),
      fixed: first.fixed || t.fixed,
    };
    if (active === t.id) active = first.id;
  }
  return changed ? { ...learnt, tabs, active } : learnt;
}

/**
 * `node` is now called `name`, and the code of the classes `changed` is another (S3-01): the tab
 * of a renamed class takes its new name, and the places kept in that code are found by line and
 * column. The nodes stay the same objects, so nothing is asked for again here.
 */
export function renamed<T extends object>(
  set: TabSet<T>,
  node: string,
  name: string,
  changed: ReadonlySet<string>,
  restored: (target: T) => T,
): TabSet<T> {
  const tabs = set.tabs.map((t) => {
    if (!isCodeNode(t.node) || !changed.has(t.classId)) return t;
    const target = t.target && restored(t.target);
    return { ...t, target, ...(t.classId === node && { name }) };
  });
  return { ...set, tabs };
}

/** The tabs of the classes in `names`, by their id, with the names they have now (S3-07). */
export function classesNamed<T>(set: TabSet<T>, names: ReadonlyMap<string, string>): TabSet<T> {
  const tabs = set.tabs.map((t) => {
    const name = isCodeNode(t.node) ? names.get(t.classId) : undefined;
    return name === undefined || name === t.name ? t : { ...t, name };
  });
  return tabs.some((t, i) => t !== set.tabs[i]) ? { ...set, tabs } : set;
}

/** The tabs of the graphs in `names`, by the id of their node, with their new names (#163). */
export function retitled<T>(set: TabSet<T>, names: ReadonlyMap<string, string>): TabSet<T> {
  const tabs = set.tabs.map((t) => {
    const name = names.get(t.node.id);
    if (isCodeNode(t.node) || name === undefined || name === t.name) return t;
    return { ...t, name, node: { ...t.node, name } };
  });
  return tabs.some((t, i) => t !== set.tabs[i]) ? { ...set, tabs } : set;
}

/**
 * What tells apart two tabs with the same name: the last part of the class's package (`a.b.c` →
 * `c`), or a file's folder (S2-10): `values-es` for `res/values-es/strings.xml`.
 */
export function twinHint(classId: string): string {
  if (isResourceId(classId)) {
    return classId.slice(RESOURCE_PREFIX.length).split('/').at(-2) ?? '';
  }
  const pkg = packageName(classId);
  return pkg.slice(pkg.lastIndexOf('.') + 1);
}
