import { describe, expect, it } from 'vitest';
import { layoutGraph, type Layout, type LayoutEdge, type LayoutNode } from './layout';

const options = { columnGap: 160, rowGap: 24 };
const box = (id: string, column: number, width = 150, height = 49): LayoutNode => ({
  id,
  column,
  width,
  height,
});

/** No box over another, and every edge from the side of one of its boxes to the other's. */
function check(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], out: Layout) {
  const rects = nodes.map((n, i) => ({ ...n, x: NaN, y: NaN, ...out.nodes[i] }));
  rects.forEach((a, i) => {
    for (const b of rects.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y;
      expect(apart, `${a.id} over ${b.id}`).toBe(true);
    }
  });
  edges.forEach((e, i) => {
    const points = out.edges[i] ?? [];
    for (const [point, id] of [
      [points[0], e.from],
      [points.at(-1), e.to],
    ] as const) {
      const r = rects.find((n) => n.id === id);
      const x = point?.x ?? NaN;
      const side = Math.min(Math.abs(x - (r?.x ?? NaN)), Math.abs(x - (r?.x ?? NaN) - (r?.width ?? 0)));
      expect(side).toBeLessThan(0.2);
      expect(Math.abs((point?.y ?? NaN) - (r?.y ?? NaN) - (r?.height ?? 0) / 2)).toBeLessThan(0.2);
    }
  });
}

/** A graph with fans, long edges, both ways, a cycle and recursion. */
const nodes = [
  box('o', 0),
  box('a', 1, 280, 79),
  box('b', 1),
  box('c', 1, 120),
  box('d', 2),
  box('e', 3, 200, 64),
  box('p', -1),
  box('q', -2),
];
const edges = [
  'o a',
  'o b',
  'o c',
  'a d',
  'c d',
  'd e',
  'o e',
  'e o',
  'p o',
  'q p',
  'q e',
  'b c',
  'd d',
].map((pair) => ({ from: pair.slice(0, 1), to: pair.slice(2) }));

describe('the layout', () => {
  it('overlaps no boxes, and ends every edge at its boxes', () => {
    check(nodes, edges, layoutGraph(nodes, edges, options));
  });

  it('gives the same for the same input', () => {
    expect(layoutGraph(nodes, edges, options)).toEqual(layoutGraph(nodes, edges, options));
  });

  it('places one node, and none', () => {
    expect(layoutGraph([box('o', 0)], [], options)).toEqual({
      nodes: [{ x: 0, y: 0 }],
      edges: [],
      width: 150,
      height: 49,
    });
    expect(layoutGraph([], [], options)).toEqual({ nodes: [], edges: [], width: 0, height: 0 });
  });

  it('keeps several components apart', () => {
    const two = [box('a', 0), box('b', 1), box('c', 0), box('d', 1), box('l', 0)];
    const lines = [
      { from: 'a', to: 'b' },
      { from: 'c', to: 'd' },
    ];
    check(two, lines, layoutGraph(two, lines, options));
  });

  it('shares the gaps of the edges of one node when there are too many (#197)', () => {
    const chain = (count: number) => ({
      nodes: [...Array.from({ length: count }, (_, i) => box(`n${String(i)}`, i)), box('lib', count)],
      edges: Array.from({ length: count }, (_, i) => `n${String(i)}`).flatMap((from, i) => [
        ...(i + 1 < count ? [{ from, to: `n${String(i + 1)}` }] : []),
        { from, to: 'lib' },
      ]),
    });
    const small = chain(12);
    check(small.nodes, small.edges, layoutGraph(small.nodes, small.edges, options, 10));
    check(nodes, edges, layoutGraph(nodes, edges, options, 0));
    const big = chain(700);
    const before = performance.now();
    const out = layoutGraph(big.nodes, big.edges, options);
    const took = performance.now() - before;
    process.stdout.write(`layout: 700 functions that call one, ${took.toFixed(0)} ms\n`);
    expect(took).toBeLessThan(1000);
    expect(out.edges).toHaveLength(big.edges.length);
  });
});
