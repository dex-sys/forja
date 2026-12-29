import { describe, expect, it } from 'vitest';
import { layoutFlow, type FlowLayout, type FlowLink, type FlowNode } from './flow-layout';

const box = (width = 120, height = 34): FlowNode => ({ width, height });
const link = (from: number, to: number, more: Partial<FlowLink> = {}): FlowLink => ({
  from,
  to,
  back: false,
  rank: 1,
  labelled: false,
  ...more,
});
const back = (from: number, to: number) => link(from, to, { back: true });

/**
 * What every drawing keeps: no block over another; lines across or down only, from the bottom of
 * their block to the top of the other; no line under a block.
 */
function check(nodes: readonly FlowNode[], edges: readonly FlowLink[], out: FlowLayout): void {
  const rects = nodes.map((n, i) => ({ ...n, x: NaN, y: NaN, ...out.nodes[i] }));
  const problems: string[] = [];
  // By height, so that only those that share some are compared.
  const byTop = rects.map((r, i) => [r, i] as const).sort(([a], [b]) => a.y - b.y);
  byTop.forEach(([a, i], k) => {
    for (let n = k + 1; n < byTop.length; n++) {
      const [b, j] = byTop[n] ?? [a, i];
      if (b.y >= a.y + a.height) break;
      if (a.x < b.x + b.width && b.x < a.x + a.width) problems.push(`${String(i)} over ${String(j)}`);
    }
    if (a.x < 0 || a.x + a.width > out.width || a.y < 0 || a.y + a.height > out.height) {
      problems.push(`${String(i)} outside`);
    }
  });
  edges.forEach((e, i) => {
    const points = out.edges[i] ?? [];
    const [from, to] = [rects[e.from], rects[e.to]];
    const [first, last] = [points[0], points.at(-1)];
    if (!from || !to || !first || !last) {
      problems.push(`edge ${String(i)} is missing`);
      return;
    }
    if (first.y !== from.y + from.height || first.x < from.x || first.x > from.x + from.width) {
      problems.push(`edge ${String(i)} does not leave its block`);
    }
    if (last.y !== to.y || last.x < to.x || last.x > to.x + to.width) {
      problems.push(`edge ${String(i)} does not enter its block`);
    }
    // It leaves downwards and arrives from above.
    if ((points[1]?.y ?? 0) <= first.y || (points.at(-2)?.y ?? Infinity) >= last.y) {
      problems.push(`edge ${String(i)} goes the wrong way at an end`);
    }
    for (let k = 1; k < points.length; k++) {
      const [p, q] = [points[k - 1] ?? first, points[k] ?? first];
      if (p.x !== q.x && p.y !== q.y) problems.push(`edge ${String(i)} is slanted`);
      const [left, right] = [Math.min(p.x, q.x), Math.max(p.x, q.x)];
      const [top, bottom] = [Math.min(p.y, q.y), Math.max(p.y, q.y)];
      // Strictly inside a block; its ends only touch the borders of their own.
      for (const [r, j] of byTop) {
        if (r.y >= bottom) break;
        if (top < r.y + r.height && right > r.x && left < r.x + r.width) {
          problems.push(`edge ${String(i)} passes under block ${String(j)}`);
          break;
        }
      }
    }
  });
  expect(problems.slice(0, 10)).toEqual([]);
}

function laid(nodes: readonly FlowNode[], edges: readonly FlowLink[]): FlowLayout {
  const out = layoutFlow(nodes, edges);
  check(nodes, edges, out);
  return out;
}

const rowsOf = (out: FlowLayout) => {
  const tops = [...new Set(out.nodes.map((n) => n.y))].sort((a, b) => a - b);
  return out.nodes.map((n) => tops.indexOf(n.y));
};

/** A repeatable source of numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A method's shape: each block falls through or jumps a little, some loop, some are dead. */
function method(count: number, seed: number) {
  const next = random(seed);
  const at = (n: number) => Math.floor(next() * n);
  const nodes = Array.from({ length: count }, () => box(96 + at(380), 34 + at(8) * 18));
  const edges: FlowLink[] = [];
  for (let i = 0; i + 1 < count; i++) {
    const dice = next();
    if (dice < 0.05) continue; // a return: what follows may be dead
    edges.push(link(i, i + 1, { rank: 0, labelled: dice < 0.4 }));
    if (dice < 0.4) edges.push(link(i, Math.min(count - 1, i + 2 + at(12)), { rank: 3, labelled: true }));
    if (dice > 0.9) edges.push(back(i, at(i + 1)));
  }
  return { nodes, edges };
}

/** `count` blocks one after another, each with a line to every one of the handlers after them. */
function inTry(count: number, handlers: number) {
  const nodes = Array.from({ length: count + handlers }, () => box());
  const edges: FlowLink[] = [];
  for (let i = 0; i < count; i++) {
    if (i + 1 < count) edges.push(link(i, i + 1, { rank: 1 }));
    for (let h = 0; h < handlers; h++) edges.push(link(i, count + h, { rank: 4, throws: true }));
  }
  return { nodes, edges };
}

describe('the layout of a flow graph', () => {
  it('puts each block a row below its longest way from the entry', () => {
    // 0 → 1 → 2 → 3, and 0 → 3 past them.
    const edges = [link(0, 1), link(1, 2), link(2, 3), link(0, 3)];
    const out = laid([box(), box(), box(), box()], edges);
    expect(rowsOf(out)).toEqual([0, 1, 2, 3]);
  });

  it('puts yes on the left and no on the right, in whatever order they come', () => {
    const yes = link(0, 1, { rank: 0, labelled: true });
    const no = link(0, 2, { rank: 3, labelled: true });
    for (const edges of [
      [yes, no],
      [no, yes],
    ]) {
      const out = laid([box(), box(), box()], edges);
      expect(out.nodes[1]?.x).toBeLessThan(out.nodes[2]?.x ?? 0);
    }
  });

  it('keeps the ways out of a labelled branch 40 px apart, else 24, as far as the block goes', () => {
    const apart = (width: number, labelled: boolean) => {
      const edges = [link(0, 1, { labelled }), link(0, 2, { labelled })];
      const out = laid([box(width), box(), box()], edges);
      return Math.abs((out.edges[0]?.[0]?.x ?? 0) - (out.edges[1]?.[0]?.x ?? 0));
    };
    expect(apart(200, true)).toBe(40);
    expect(apart(200, false)).toBe(24);
    expect(apart(50, true)).toBe(26);
  });

  it('enters left of a tag', () => {
    const nodes = [box(), box(), box(), { ...box(200), clear: 60 }];
    const edges = [link(0, 1), link(0, 2), link(1, 3), link(2, 3), link(0, 3)];
    const out = laid(nodes, edges);
    for (const i of [2, 3, 4]) {
      const x = (out.edges[i]?.at(-1)?.x ?? 0) - (out.nodes[3]?.x ?? 0);
      expect(x).toBeLessThanOrEqual(60);
      expect(x).toBeGreaterThanOrEqual(12);
    }
  });

  it('gives the same drawing each time', () => {
    const { nodes, edges } = method(60, 7);
    expect(layoutFlow(nodes, edges)).toEqual(layoutFlow(nodes, edges));
  });

  it('takes a loop up beside its blocks', () => {
    const edges = [link(0, 1), link(1, 2), link(2, 3), back(3, 1), link(1, 4)];
    const out = laid([box(), box(), box(), box(), box()], edges);
    const up = out.edges[3] ?? [];
    // Below the block it leaves, across, up past the header, and down into it.
    expect(up.length).toBeGreaterThanOrEqual(6);
    expect(Math.min(...up.map((p) => p.y))).toBeLessThan(out.nodes[1]?.y ?? 0);
  });

  it('draws a block that jumps to itself with a lane beside it', () => {
    const out = laid([box(), box(), box()], [link(0, 1), back(1, 1), link(1, 2)]);
    const around = out.edges[1] ?? [];
    const own = out.nodes[1] ?? { x: 0, y: 0 };
    const beside = around.filter((p) => p.x < own.x || p.x > own.x + 120);
    expect(beside.length).toBeGreaterThanOrEqual(2);
    // Leaves below, enters above.
    expect(around[0]?.y).toBe(own.y + 34);
    expect(around.at(-1)?.y).toBe(own.y);
  });

  it('takes a switch with 40 targets', () => {
    const nodes = [box(400), ...Array.from({ length: 40 }, () => box()), box()];
    const edges = Array.from({ length: 40 }, (_, i) => link(0, i + 1));
    for (let i = 1; i <= 40; i++) edges.push(link(i, 41));
    const out = laid(nodes, edges);
    expect(rowsOf(out).slice(1, 41)).toEqual(new Array(40).fill(1));
    expect(new Set(out.edges.slice(0, 40).map((points) => points[0]?.x)).size).toBe(40);
  });

  it('keeps the blocks nothing leads to in the first row', () => {
    const out = laid([box(), box(), box(), box()], [link(0, 1), link(3, 1)]);
    expect(rowsOf(out)).toEqual([0, 1, 0, 0]);
  });

  it('neither hangs nor loses a block if there is a cycle nobody called a loop', () => {
    // 1 → 2 → 3 → 1, and a pair of dead blocks that only reach each other.
    const edges = [link(0, 1), link(1, 2), link(2, 3), link(3, 1), link(4, 5), link(5, 4)];
    const out = laid(Array.from({ length: 6 }, () => box()), edges);
    expect(out.nodes).toHaveLength(6);
    expect(new Set(rowsOf(out).slice(0, 4)).size).toBe(4);
  });

  it('keeps its promises on 200 small random graphs, loops unmarked among them', () => {
    for (let seed = 0; seed < 200; seed++) {
      const next = random(seed + 1000);
      const at = (n: number) => Math.floor(next() * n);
      const count = 1 + at(14);
      const nodes = Array.from({ length: count }, () => box(96 + at(300), 34 + at(6) * 18));
      const edges = Array.from({ length: at(count * 2 + 1) }, () => {
        const [from, to] = [at(count), at(count)];
        // Honest about most of what goes back, not all.
        return link(from, to, { back: to <= from && next() < 0.8, rank: at(4), labelled: next() < 0.5 });
      });
      check(nodes, edges, layoutFlow(nodes, edges));
    }
  });

  it('keeps them with its lines joined too (#197)', () => {
    for (let seed = 0; seed < 200; seed++) {
      const next = random(seed + 5000);
      const at = (n: number) => Math.floor(next() * n);
      const count = 2 + at(14);
      const nodes = Array.from({ length: count }, () => box(96 + at(300), 34 + at(6) * 18));
      const edges = Array.from({ length: at(count * 3 + 1) }, () => {
        const [from, to] = [at(count), at(count)];
        return link(from, to, { back: to <= from, rank: at(4), throws: next() < 0.5 });
      });
      check(nodes, edges, layoutFlow(nodes, edges, at(6)));
    }
  });

  it('joins the lines to a handler, and only when there are too many (#197)', () => {
    const { nodes, edges } = inTry(40, 1);
    const apart = laid(nodes, edges);
    const out = layoutFlow(nodes, edges, 100);
    check(nodes, edges, out);
    const ends = (l: FlowLayout) =>
      new Set(edges.flatMap((e, i) => (e.throws ? [l.edges[i]?.at(-1)?.x] : []))).size;
    expect(ends(apart)).toBeGreaterThan(5);
    // The one of the block just above the handler goes straight to it.
    expect(ends(out)).toBeLessThanOrEqual(2);
    // The method itself is drawn as without the try: one block under the other.
    expect(new Set(out.nodes.slice(0, 40).map((n) => n.x)).size).toBe(1);
  });

  it('does not hang on hundreds of blocks inside a try (#197)', () => {
    for (const [count, handlers] of [
      [500, 1],
      [500, 4],
      [1000, 4],
    ] as const) {
      const { nodes, edges } = inTry(count, handlers);
      const before = performance.now();
      const out = layoutFlow(nodes, edges);
      const took = performance.now() - before;
      process.stdout.write(
        `layout: ${String(count)} blocks in a try, ${String(handlers)} handlers, ${took.toFixed(0)} ms\n`,
      );
      expect(took).toBeLessThan(5000); // 500 blocks and 4 handlers took 27 s
      check(nodes, edges, out);
    }
  }, 30_000);

  it('lays out 500 blocks in under 300 ms', () => {
    const { nodes, edges } = method(500, 1);
    const before = performance.now();
    const out = layoutFlow(nodes, edges);
    const took = performance.now() - before;
    check(nodes, edges, out);
    process.stdout.write(`layout: 500 blocks, ${String(edges.length)} edges, ${took.toFixed(0)} ms\n`);
    expect(took).toBeLessThan(300);
  });

  it('does not hang on 1,000 blocks, nor on 500 ifs that leave by one door', () => {
    const many = method(1000, 2);
    const door = Array.from({ length: 500 }, () => box());
    const exits = door.flatMap((_, i) =>
      i + 1 < door.length
        ? [link(i, i + 1, { rank: 0, labelled: true }), link(i, door.length - 1, { rank: 3, labelled: true })]
        : [],
    );
    for (const [name, nodes, edges] of [
      ['1,000 blocks', many.nodes, many.edges],
      ['500 ifs to one exit', door, exits],
    ] as const) {
      const before = performance.now();
      const out = layoutFlow(nodes, edges);
      process.stdout.write(`layout: ${name}, ${(performance.now() - before).toFixed(0)} ms\n`);
      expect(performance.now() - before).toBeLessThan(5000);
      check(nodes, edges, out);
    }
  }, 30_000);
});
