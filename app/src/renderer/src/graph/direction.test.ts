import { describe, expect, it } from 'vitest';
import { filterDirection, type Direction } from './direction';
import { edge, node, result } from './fixtures';

const back = { ahead: false, behind: true };
const trace = result(
  [node('before'), node('o', { origin: true }), node('after')],
  [edge(0, 1, back), edge(1, 2)],
);
const names = (direction: Direction) => {
  const graph = filterDirection(trace, direction);
  const name = (i: number) => graph.nodes[i]?.name ?? '?';
  return {
    nodes: graph.nodes.map((n) => n.name),
    edges: graph.edges.map((e) => `${name(e.from)}>${name(e.to)}`),
  };
};

describe('the direction filter', () => {
  it('shows everything both ways', () => {
    expect(names('both')).toEqual({
      nodes: ['before', 'o', 'after'],
      edges: ['before>o', 'o>after'],
    });
  });

  it('keeps only where it comes from, or only where it goes, renumbered', () => {
    expect(names('from')).toEqual({ nodes: ['before', 'o'], edges: ['before>o'] });
    expect(names('to')).toEqual({ nodes: ['o', 'after'], edges: ['o>after'] });
  });

  it('always keeps the start', () => {
    const alone = result([node('o', { origin: true }), node('a')], [edge(0, 1)]);
    expect(filterDirection(alone, 'from').nodes.map((n) => n.name)).toEqual(['o']);
  });
});
