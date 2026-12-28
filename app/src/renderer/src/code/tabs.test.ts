import { describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/protocol';
import {
  twinHint,
  activeTab,
  closeOtherTabs,
  closeTab,
  fixTab,
  learn,
  leaveTab,
  moveTab,
  noTabs,
  openTab,
  classesNamed,
  retitled,
  switchView,
  tabOf,
  type GraphNode,
  type TabSet,
} from './tabs';

const node = (name: string): TreeNode => ({
  id: `Lcom/a/${name};`,
  kind: 'class',
  name,
  hasChildren: false,
});
const A = node('A');
const B = node('B');
const C = node('C');
const empty: TabSet<number> = noTabs;
/** The bar as text: `A` fixed, `~B` preview, `*` the active one. */
const bar = (set: TabSet<number>) =>
  set.tabs.map((t) => `${t.id === set.active ? '*' : ''}${t.fixed ? '' : '~'}${t.name}`).join(' ');

describe('tabs', () => {
  it('starts with no tab', () => {
    expect(bar(empty)).toBe('');
    expect(activeTab(empty)).toBeNull();
  });

  it('reuses the preview tab, in its place', () => {
    let s = openTab(empty, A, null);
    expect(bar(s)).toBe('*~A');
    s = openTab(s, B, 7);
    expect(bar(s)).toBe('*~B');
    expect(activeTab(s)?.target).toBe(7);
    s = openTab(openTab(s, C, null, true), A, null);
    expect(bar(s)).toBe('*~A C');
  });

  it('opens a fixed tab to the right of the active one, and keeps one preview at most', () => {
    let s = openTab(empty, A, null, true);
    s = openTab(s, B, null, true);
    s = openTab(s, A, null);
    s = openTab(s, C, null);
    expect(bar(s)).toBe('A *~C B');
    s = openTab(s, node('D'), null);
    expect(bar(s)).toBe('A *~D B');
  });

  it('goes to the tab a class already has, fixed or not, and fixes it when asked', () => {
    let s = openTab(openTab(empty, A, null, true), B, null);
    const ids = s.tabs.map((t) => t.id);
    s = openTab(s, { ...A }, 3);
    expect(bar(s)).toBe('*A ~B');
    expect(activeTab(s)?.target).toBe(3);
    s = openTab(s, B, null, true);
    expect(bar(s)).toBe('A *B');
    expect(s.tabs.map((t) => t.id)).toEqual(ids);
    // Fixed stays fixed when opened again as a preview.
    expect(bar(openTab(s, A, null))).toBe('*A B');
  });

  it('fixes a tab', () => {
    const s = openTab(empty, A, null);
    const id = s.active ?? -1;
    expect(bar(fixTab(s, id))).toBe('*A');
    expect(fixTab(s, 99)).toBe(s);
  });

  it('keeps where a tab was left', () => {
    let s = openTab(openTab(empty, A, 1, true), B, null, true);
    s = leaveTab(s, s.tabs[0]?.id ?? -1, 42);
    expect(s.tabs[0]?.target).toBe(42);
    expect(leaveTab(s, 99, 1)).toBe(s);
  });

  it('closes the active tab for its right neighbour, or its left one at the end', () => {
    let s = openTab(openTab(openTab(empty, A, null, true), B, null, true), C, null, true);
    const [a, b, c] = s.tabs.map((t) => t.id) as [number, number, number];
    s = closeTab(s, c);
    expect(bar(s)).toBe('A *B');
    s = moveTab(s, b, 0);
    s = closeTab(s, b);
    expect(bar(s)).toBe('*A');
    expect(closeTab(s, b)).toBe(s);
    s = closeTab(s, a);
    expect(bar(s)).toBe('');
    expect(s.active).toBeNull();
  });

  it('closes a tab that is not active without moving', () => {
    const s = openTab(openTab(empty, A, null, true), B, null, true);
    expect(bar(closeTab(s, s.tabs[0]?.id ?? -1))).toBe('*B');
  });

  it('closes the others', () => {
    let s = openTab(openTab(openTab(empty, A, null, true), B, null), C, null, true);
    s = closeOtherTabs(s, s.tabs[1]?.id ?? -1);
    expect(bar(s)).toBe('*~B');
    expect(closeOtherTabs(s, 99)).toBe(s);
  });

  it('moves a tab, clamped to the ends', () => {
    let s = openTab(openTab(openTab(empty, A, null, true), B, null, true), C, null, true);
    const c = s.active ?? -1;
    s = moveTab(s, c, 0);
    expect(bar(s)).toBe('*C A B');
    expect(bar(moveTab(s, c, 99))).toBe('A B *C');
    expect(moveTab(s, c, -5)).toBe(s);
    expect(moveTab(s, 99, 0)).toBe(s);
  });

  it('opens an inner class in its class tab once the code tells where it lives', () => {
    const inner = node('A$In');
    let s = openTab(empty, A, null, true);
    s = learn(s, A, A.id, 'A', [A.id, inner.id]);
    s = openTab(s, B, null);
    s = openTab(s, inner, 5);
    expect(bar(s)).toBe('*A ~B');
    expect(activeTab(s)?.node).toBe(inner);
    expect(tabOf(s, inner.id)?.name).toBe('A');
  });

  it('names a tab after its top-level class, and merges two that show the same code', () => {
    const inner = node('A$In');
    let s = openTab(empty, A, null, true);
    s = openTab(s, inner, 4);
    expect(bar(s)).toBe('A *~A$In');
    s = learn(s, inner, A.id, 'A', [A.id, inner.id]);
    expect(bar(s)).toBe('*A');
    expect(activeTab(s)?.node).toBe(inner);
    expect(activeTab(s)?.target).toBe(4);
  });

  it('takes the class and name of the code that arrived', () => {
    const inner = node('Z$In');
    let s = openTab(empty, inner, null);
    s = learn(s, inner, 'Lcom/a/Z;', 'Z', [inner.id]);
    expect(bar(s)).toBe('*~Z');
    expect(tabOf(s, 'Lcom/a/Z;')?.node).toBe(inner);
    // A node no tab holds any more only teaches where it lives.
    const t = learn(s, B, B.id, 'B', [B.id]);
    expect(t.tabs).toBe(s.tabs);
    expect(t.tops.get(B.id)).toBe(B.id);
    // Nothing new: the same tabs.
    expect(learn(s, inner, 'Lcom/a/Z;', 'Z', []).tabs).toBe(s.tabs);
  });

  it('keeps the place of a tab opened again at no particular place', () => {
    let s = openTab(openTab(empty, A, 1, true), B, null, true);
    s = leaveTab(s, s.tabs[0]?.id ?? -1, 9);
    s = openTab(s, { ...A }, null);
    expect(activeTab(s)?.target).toBe(9);
    // A place asked for wins; so does an inner class's own declaration.
    expect(activeTab(openTab(s, A, 4))?.target).toBe(4);
    const inner = node('A$In');
    s = learn(s, A, A.id, 'A', [A.id, inner.id]);
    expect(activeTab(openTab(s, inner, null))?.target).toBeNull();
  });

  it('joins a tab opened on an inner class before it was known, once its class arrives', () => {
    const inner = node('A$In');
    let s = openTab(empty, inner, 6, true);
    s = openTab(s, B, null, true);
    s = openTab(s, A, null);
    expect(bar(s)).toBe('A$In B *~A');
    s = learn(s, activeTab(s)?.node ?? A, A.id, 'A', [A.id, inner.id]);
    expect(bar(s)).toBe('*A B');
    expect(activeTab(s)?.node).toBe(A);
    expect(activeTab(s)?.fixed).toBe(true);
    // Arriving for a tab not on screen: it takes that tab's class and place, and the active one
    // stays.
    let t = openTab(openTab(empty, A, null, true), inner, 2, true);
    t = openTab(t, B, null, true);
    t = learn(t, inner, A.id, 'A', [A.id, inner.id]);
    expect(bar(t)).toBe('A *B');
    expect(t.tabs[0]?.node).toBe(inner);
    expect(t.tabs[0]?.target).toBe(2);
  });

  it('opens a class known to live in a closed tab under its top-level name', () => {
    const inner = node('A$In');
    let s = learn(empty, A, A.id, 'A', [inner.id]);
    s = openTab(s, inner, null);
    expect(bar(s)).toBe('*~A');
  });

  it('keeps each tab in its own view; a class opened anew shows Java (S2-09)', () => {
    const view = (set: TabSet<number>) => set.tabs.map((t) => `${t.name}:${t.view}`).join(' ');
    let s = openTab(openTab(empty, A, null, true), B, null);
    expect(view(s)).toBe('A:java B:java');
    s = switchView(s, s.active ?? 0, 'smali', 5);
    expect(view(s)).toBe('A:java B:smali');
    expect(activeTab(s)?.target).toBe(5);
    // Its own class again, a definition in it, an inner class: still smali.
    s = openTab(s, B, null);
    s = openTab(s, B, 9);
    s = openTab(learn(s, B, B.id, 'B', [B.id, 'Lcom/a/B$In;']), node('B$In'), null);
    expect(view(s)).toBe('A:java B:smali');
    // A place in the other view (a usage, going back) switches the tab to that view.
    s = openTab(s, B, 2, false, 'java');
    expect(view(s)).toBe('A:java B:java');
    s = openTab(s, B, 3, false, 'smali');
    // Another class in the preview tab: Java, unless it comes back to a place in smali.
    expect(view(openTab(s, C, 4))).toBe('A:java C:java');
    expect(view(openTab(s, C, 4, false, 'smali'))).toBe('A:java C:smali');
  });

  it('moves the view with the place when two tabs become one (S2-09)', () => {
    const In = { ...node('A$In'), name: 'In' };
    let s = openTab(openTab(empty, A, null, true), In, 1, true);
    s = switchView(s, s.active ?? 0, 'smali', 2);
    s = learn(s, In, A.id, 'A', [A.id, In.id]);
    expect(s.tabs.map((t) => `${t.node.name}:${t.view}`)).toEqual(['In:smali']);
  });

  it('keeps the view of the place a tab is left at (S2-09)', () => {
    let s = openTab(empty, A, null, true);
    s = switchView(s, s.active ?? 0, 'smali', 1);
    // Left before the smali came: the place it keeps is in Java, and so is the tab.
    s = leaveTab(s, s.active ?? 0, 8000, 'java');
    expect(activeTab(s)).toMatchObject({ target: 8000, view: 'java' });
    s = leaveTab(s, s.active ?? 0, 9, null);
    expect(activeTab(s)).toMatchObject({ target: 9, view: 'java' });
  });
});

describe('twinHint', () => {
  it('is the last part of a class\'s package', () => {
    expect(twinHint('Lcom/a/b/Main;')).toBe('b');
    expect(twinHint('LMain;')).toBe('');
  });
  it('is a file\'s folder (S2-10)', () => {
    expect(twinHint('res:res/values-es/strings.xml')).toBe('values-es');
    expect(twinHint('res:lib/x86/libfoo.so')).toBe('x86');
    expect(twinHint('res:AndroidManifest.xml')).toBe('');
  });

  it('a graph takes the new name of what it is of, and nothing else changes (#163)', () => {
    const graph: GraphNode = {
      id: 'graph:1',
      kind: 'graph',
      what: 'calls',
      name: 'A',
      hasChildren: false,
    };
    const set = openTab(openTab(empty, A, 1), graph, null);
    const next = retitled(set, new Map([['graph:1', 'Z'], [A.id, 'No']]));
    expect(next.tabs.map((t) => [t.name, t.node.name])).toEqual([['A', 'A'], ['Z', 'Z']]);
    expect(next.active).toBe(set.active);
    expect(next.tabs[0]).toBe(set.tabs[0]);
    expect(retitled(next, new Map([['graph:1', 'Z']]))).toBe(next);
  });

  it('gives the tabs of the classes the names they have now, by their class', () => {
    const graph: GraphNode = {
      id: 'graph:1',
      kind: 'graph',
      what: 'calls',
      name: 'G',
      hasChildren: false,
    };
    const set = openTab(openTab(empty, A, 1), graph, null);
    const next = classesNamed(set, new Map([[A.id, 'C0001a'], ['graph:1', 'No']]));
    expect(next.tabs.map((t) => t.name)).toEqual(['C0001a', 'G']);
    // The node stays the same object: its code is not asked for again.
    expect(next.tabs[0]?.node).toBe(A);
    expect(classesNamed(next, new Map([[A.id, 'C0001a']]))).toBe(next);
  });
});
