import { describe, expect, it } from 'vitest';
import { ALL, filterGraph, hiddenWays, type Direction, type Filter } from './filter';
import { edge, node, result } from './fixtures';

const back = { ahead: false, behind: true };
const maybe = { certain: false };
const origin = node('o', { origin: true });
const lib = (name: string) => node(name, { library: true });

const trace = result(
  [node('before'), origin, node('after')],
  [edge(0, 1, back), edge(1, 2)],
);

function names(of: typeof trace, filter: Partial<Filter> = {}) {
  const graph = filterGraph(of, { ...ALL, ...filter });
  const name = (i: number) => graph.nodes[i]?.name ?? '?';
  return {
    nodes: graph.nodes.map((n) => n.name),
    edges: graph.edges.map((e) => `${name(e.from)}>${name(e.to)}`),
    hidden: graph.hidden,
  };
}

describe('the direction filter', () => {
  const way = (direction: Direction) => names(trace, { direction });

  it('shows everything both ways', () => {
    expect(way('both')).toEqual({
      nodes: ['before', 'o', 'after'],
      edges: ['before>o', 'o>after'],
      hidden: 0,
    });
  });

  it('keeps only where it comes from, or only where it goes, renumbered', () => {
    expect(way('from')).toEqual({ nodes: ['before', 'o'], edges: ['before>o'], hidden: 0 });
    expect(way('to')).toEqual({ nodes: ['o', 'after'], edges: ['o>after'], hidden: 0 });
  });

  it('always keeps the start', () => {
    const alone = result([origin, node('a')], [edge(0, 1)]);
    expect(names(alone, { direction: 'from' }).nodes).toEqual(['o']);
  });
});

describe('the ways a filter hides', () => {
  it('are counted at both ends, and none while all is shown', () => {
    const all = result([origin, node('sure'), node('a')], [edge(0, 1), edge(0, 2, maybe), edge(2, 0, maybe)]);
    const of = (filter: Partial<Filter>) => hiddenWays(all, filterGraph(all, { ...ALL, ...filter }));
    const o = all.nodes[0]?.id ?? '';
    const sure = all.nodes[1]?.id ?? '';
    expect(of({ possible: false }).get(o)).toEqual({ in: 1, out: 1 });
    expect(of({ possible: false }).get(sure)).toEqual({ in: 0, out: 0 });
    expect(of({}).get(o)).toEqual({ in: 0, out: 0 });
  });
});

describe('the toggles', () => {
  it('give back exactly what came while both are on', () => {
    const loose = result([origin, node('apart'), lib('l')], [edge(0, 0, maybe)]);
    const graph = filterGraph(loose, ALL);
    expect(graph.nodes).toBe(loose.nodes);
    expect(graph.edges).toBe(loose.edges);
    expect(graph.hidden).toBe(0);
  });

  it('take what hung from a possible path, even through a certain edge', () => {
    const hung = result(
      [origin, node('a'), node('b'), node('c'), node('d')],
      [edge(0, 1, maybe), edge(1, 2), edge(0, 3), edge(4, 3)],
    );
    // d points at c: it is joined to the start all the same.
    expect(names(hung, { possible: false })).toEqual({
      nodes: ['o', 'c', 'd'],
      edges: ['o>c', 'd>c'],
      hidden: 2,
    });
  });

  it('take a library nothing of the app is behind', () => {
    const leaf = result([origin, lib('l'), lib('further')], [edge(0, 1), edge(1, 2)]);
    expect(names(leaf, { libraries: false })).toEqual({ nodes: ['o'], edges: [], hidden: 2 });
  });

  it('keep the libraries that are the only way to a function of the app', () => {
    const through = result(
      [origin, lib('first'), lib('second'), node('a'), lib('leaf')],
      [edge(0, 1), edge(1, 2), edge(2, 3), edge(1, 4)],
    );
    expect(names(through, { libraries: false })).toEqual({
      nodes: ['o', 'first', 'second', 'a'],
      edges: ['o>first', 'first>second', 'second>a'],
      hidden: 1,
    });
  });

  it('take a library where there is another way', () => {
    // The longer way has no library in it: it is the one that counts.
    const twice = result(
      [origin, lib('l'), node('a'), node('b'), node('c')],
      [edge(0, 1), edge(1, 2), edge(0, 3), edge(3, 4), edge(4, 2)],
    );
    expect(names(twice, { libraries: false })).toEqual({
      nodes: ['o', 'a', 'b', 'c'],
      edges: ['o>b', 'b>c', 'c>a'],
      hidden: 1,
    });
  });

  it('keep the start when it is a library', () => {
    const inside = result([node('l', { library: true, origin: true }), node('a')], [edge(0, 1)]);
    expect(names(inside, { libraries: false }).nodes).toEqual(['l', 'a']);
  });

  it('count only what they hid, not what the direction did', () => {
    const both = result(
      [node('before'), origin, node('after'), lib('l')],
      [edge(0, 1, back), edge(1, 2, maybe), edge(1, 3)],
    );
    expect(names(both, { direction: 'to', possible: false, libraries: false })).toEqual({
      nodes: ['o'],
      edges: [],
      hidden: 2,
    });
  });
});
