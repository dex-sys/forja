// A graph (S3-16) among the tabs and in the history.
import type { TreeNode } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { emptyHistory, step, visit, type History } from './history';
import {
  activeTab,
  closeTab,
  codeTabOf,
  moveTab,
  noTabs,
  openTab,
  type GraphNode,
  type TabSet,
} from './tabs';

const node = (name: string): TreeNode => ({
  id: `La/${name};`,
  kind: 'class',
  name,
  hasChildren: false,
});
const graph: GraphNode = { id: 'graph:1', kind: 'graph', what: 'trace', name: 'password', hasChildren: false };
const A = node('A');
const B = node('B');
const empty: TabSet<number> = noTabs;
const bar = (set: TabSet<number>) =>
  set.tabs
    .map((t) => `${t.id === set.active ? '*' : ''}${t.fixed ? '' : '~'}${t.node.name}`)
    .join(' ');

describe('a graph among the tabs', () => {
  it('comes in fixed, to the right of the active tab, and leaves the preview one', () => {
    let set = openTab(openTab(empty, A, null, true), B, null);
    set = openTab(set, A, null);
    set = openTab(set, graph, null);
    expect(bar(set)).toBe('A *password ~B');
  });

  it('moves and closes like the others', () => {
    let set = openTab(openTab(empty, A, null, true), graph, null);
    set = moveTab(set, activeTab(set)?.id ?? 0, 0);
    expect(bar(set)).toBe('*password A');
    set = closeTab(set, activeTab(set)?.id ?? 0);
    expect(bar(set)).toBe('*A');
  });

  it('leaves behind it the code tab used last, else any', () => {
    let set = openTab(openTab(empty, A, null, true), B, null, true);
    const b = activeTab(set)?.id ?? 0;
    expect(codeTabOf(set, null)?.node).toBe(B);
    set = openTab(set, graph, null);
    expect(codeTabOf(set, b)?.node).toBe(B);
    expect(codeTabOf(closeTab(set, b), b)?.node).toBe(A);
    expect(codeTabOf(openTab(empty, graph, null), b)).toBeNull();
  });
});

describe('a graph in the history', () => {
  it('is a visit to come back to after a jump into the code', () => {
    let history: History<number> = visit(emptyHistory, null, { node: A, target: null });
    history = visit(history, { node: A, target: 5 }, { node: graph, target: null });
    history = visit(history, null, { node: B, target: 9 });
    const back = step(history, { node: B, target: 9 }, -1);
    expect(back?.to).toEqual({ node: graph, target: null });
    expect(history.visits).toHaveLength(3);
  });
});
