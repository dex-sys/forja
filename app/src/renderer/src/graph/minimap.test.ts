import { describe, expect, it } from 'vitest';
import { MINIMAP, minimapOf, needsMinimap, shownRect, viewAt } from './minimap';

const canvas = { width: 800, height: 600 };
const graph = { width: 3600, height: 1200 };

describe('the minimap', () => {
  it('keeps the proportions of the graph, centred where it is thin', () => {
    expect(minimapOf(graph)).toEqual({ width: 180, height: 60, scale: 0.05, x: 0, y: 0 });
    const tall = minimapOf({ width: 100, height: 12_000 });
    expect(tall).toMatchObject({ height: MINIMAP.height, scale: 0.01 });
    expect(tall.x).toBe((tall.width - 1) / 2);
  });

  it('shows only while the graph does not fit whole', () => {
    const small = { width: 400, height: 300 };
    expect(needsMinimap(small, { x: 10, y: 10, scale: 1 }, canvas)).toBe(false);
    expect(needsMinimap(small, { x: -10, y: 10, scale: 1 }, canvas)).toBe(true);
    expect(needsMinimap(graph, { x: 0, y: 0, scale: 1 }, canvas)).toBe(true);
    expect(needsMinimap(graph, { x: 0, y: 0, scale: 0.2 }, canvas)).toBe(false);
  });

  it('draws what the canvas shows, cut at its edges', () => {
    const map = minimapOf(graph);
    expect(shownRect(map, { x: -1000, y: 0, scale: 1 }, canvas)).toEqual({
      x: 50,
      y: 0,
      width: 40,
      height: 30,
    });
    // Half out on the left, and all of it out.
    expect(shownRect(map, { x: 400, y: 0, scale: 1 }, canvas)).toMatchObject({ x: 0, width: 20 });
    expect(shownRect(map, { x: -9000, y: 0, scale: 1 }, canvas)).toMatchObject({ x: 178 });
  });

  it('centres the canvas on a point of it, never past the graph', () => {
    const map = minimapOf(graph);
    const view = { x: 0, y: 0, scale: 0.5 };
    expect(viewAt(map, view, canvas, graph, 90, 30)).toEqual({ x: -500, y: 0, scale: 0.5 });
    expect(viewAt(map, view, canvas, graph, 999, -5)).toEqual({ x: -1400, y: 300, scale: 0.5 });
  });
});
