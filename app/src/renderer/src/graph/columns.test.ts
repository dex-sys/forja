import { describe, expect, it } from 'vitest';
import { columnsOf } from './columns';
import { edge, node } from './fixtures';

const back = { ahead: false, behind: true };
const origin = node('o', { origin: true });

describe('the column of each node', () => {
  it('counts the steps after the start and before it', () => {
    const nodes = [node('a'), origin, node('b'), node('c'), node('d')];
    const edges = [edge(1, 2), edge(2, 3), edge(0, 1, back), edge(4, 0, back)];
    expect(columnsOf({ nodes, edges })).toEqual([-1, 0, 1, 2, -2]);
  });

  it('takes the shorter way, breadth first', () => {
    const nodes = [origin, node('a'), node('b')];
    expect(columnsOf({ nodes, edges: [edge(0, 1), edge(1, 2), edge(0, 2)] })).toEqual([0, 1, 1]);
  });

  it('gives a node reached both ways the shorter, and the positive one on a tie', () => {
    const nodes = [origin, node('a'), node('b')];
    expect(columnsOf({ nodes, edges: [edge(0, 1), edge(1, 0, back)] })).toEqual([0, 1, 0]);
    const nearer = [edge(0, 2), edge(2, 1), edge(1, 0, back)];
    expect(columnsOf({ nodes, edges: nearer })[1]).toBe(-1);
  });

  it('keeps cycles and recursion finite', () => {
    const nodes = [origin, node('a')];
    expect(columnsOf({ nodes, edges: [edge(0, 1), edge(1, 0), edge(0, 0)] })).toEqual([0, 1]);
  });

  it('puts one reached neither way beside a neighbour', () => {
    const nodes = [origin, node('a'), node('b'), node('lone')];
    const edges = [edge(0, 1), edge(2, 1, { ahead: false, behind: false })];
    expect(columnsOf({ nodes, edges })).toEqual([0, 1, 0, 0]);
  });
});
