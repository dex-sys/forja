import { describe, expect, it } from 'vitest';
import type { TreeNode } from '@shared/protocol';
import type { GraphNode } from './tabs';
import {
  canGoBack,
  canGoForward,
  emptyHistory,
  HISTORY_LIMIT,
  retitledVisits,
  step,
  visit,
  type History,
  type Visit,
} from './history';

const node = (name: string): TreeNode => ({
  id: `Lcom/a/${name};`,
  kind: 'class',
  name,
  hasChildren: false,
});
const A = node('A');
const B = node('B');
const C = node('C');
const at = (n: TreeNode, target: number | null): Visit<number> => ({ node: n, target });
const names = (h: History<number>) => h.visits.map((v) => `${v.node.name}@${String(v.target)}`);

describe('history', () => {
  it('starts empty, with nowhere to go', () => {
    expect(canGoBack(emptyHistory)).toBe(false);
    expect(canGoForward(emptyHistory)).toBe(false);
    expect(step(emptyHistory, null, -1)).toBeNull();
  });

  it('remembers where the user left a class, and goes back there', () => {
    let h: History<number> = visit(emptyHistory, null, at(A, null));
    h = visit(h, at(A, 120), at(B, 40));
    expect(names(h)).toEqual(['A@120', 'B@40']);
    expect(canGoBack(h)).toBe(true);
    const back = step(h, at(B, 75), -1);
    expect(back?.to).toEqual(at(A, 120));
    // B keeps where the user was in it, for forward.
    expect(back && names(back.history)).toEqual(['A@120', 'B@75']);
    expect(back && canGoForward(back.history)).toBe(true);
    const forward = back && step(back.history, at(A, 130), 1);
    expect(forward?.to).toEqual(at(B, 75));
    expect(forward && names(forward.history)).toEqual(['A@130', 'B@75']);
  });

  it('drops what was ahead on a new jump, as a browser does', () => {
    let h: History<number> = visit(emptyHistory, null, at(A, null));
    h = visit(h, null, at(B, 1));
    h = step(h, null, -1)?.history ?? h;
    h = visit(h, null, at(C, 2));
    expect(names(h)).toEqual(['A@null', 'C@2']);
    expect(canGoForward(h)).toBe(false);
  });

  it('keeps a visit as it was when its class is not the one on screen', () => {
    // B is still loading: the code on screen is A's, so B has nothing to remember yet.
    let h: History<number> = visit(emptyHistory, null, at(A, null));
    h = visit(h, null, at(B, 40));
    h = visit(h, at(A, 999), at(C, 3));
    expect(names(h)).toEqual(['A@null', 'B@40', 'C@3']);
  });

  it('counts a jump within the same class', () => {
    let h: History<number> = visit(emptyHistory, null, at(A, null));
    h = visit(h, at(A, 10), at(A, 500));
    expect(names(h)).toEqual(['A@10', 'A@500']);
  });

  it('does not count opening the class on screen again at no place', () => {
    const h = visit(emptyHistory, null, at(A, null));
    expect(visit(h, at(A, 10), at(A, null))).toBe(h);
  });

  it(`keeps the last ${String(HISTORY_LIMIT)} visits`, () => {
    let h: History<number> = emptyHistory;
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = visit(h, null, at(A, i));
    expect(h.visits).toHaveLength(HISTORY_LIMIT);
    expect(h.visits[0]?.target).toBe(5);
    expect(h.index).toBe(HISTORY_LIMIT - 1);
  });

  it('tells each move from the one before, also with the visits at their limit (#196)', () => {
    let h: History<number> = emptyHistory;
    for (let i = 0; i < HISTORY_LIMIT + 1; i++) h = visit(h, null, at(A, i));
    const next = visit(h, null, at(B, 0));
    expect([next.index, next.visits.length]).toEqual([h.index, h.visits.length]);
    expect(next.moves).toBeGreaterThan(h.moves);
    expect(step(next, null, -1)?.history.moves).toBeGreaterThan(next.moves);
  });

  it('goes back to a graph with its new name (#163)', () => {
    const graph: GraphNode = {
      id: 'graph:1',
      kind: 'graph',
      what: 'calls',
      name: 'A',
      hasChildren: false,
    };
    const there = visit(visit(emptyHistory as History<number>, null, { node: graph, target: null }), null, at(B, 1));
    const back = step(retitledVisits(there, new Map([['graph:1', 'Z'], [B.id, 'No']])), at(B, 2), -1);
    expect(back?.to.node).toEqual({ ...graph, name: 'Z' });
    expect(back?.history.visits[1]?.node.name).toBe('B');
  });
});
