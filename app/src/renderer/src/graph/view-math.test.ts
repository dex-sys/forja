import { describe, expect, it } from 'vitest';
import { clearOf, fitView, keepAt, overlaps, READABLE, regionOf, revealBox, SCALE, zoomTo } from './view-math';

const canvas = { width: 1000, height: 600 };
const start = { x: 0, y: 0, width: 150, height: 50 };

describe('the view of the graph', () => {
  it('fits a small graph centred, never above 100 %', () => {
    const view = fitView({ width: 200, height: 100 }, canvas, start);
    expect(view).toEqual({ scale: 1, x: 400, y: 250 });
  });

  it('shrinks a large one to fit', () => {
    const view = fitView({ width: 1904, height: 500 }, canvas, start);
    expect(view.scale).toBe(0.5);
    expect(view.x).toBe(24);
  });

  it('keeps the start in sight when not even the smallest scale fits it all', () => {
    const at = { x: 10_000, y: 0, width: 150, height: 50 };
    const view = fitView({ width: 20_000, height: 100 }, canvas, at);
    expect(view.scale).toBe(SCALE.min);
    expect(at.x * view.scale + view.x).toBeGreaterThan(0);
    expect((at.x + at.width) * view.scale + view.x).toBeLessThan(canvas.width);
  });

  it('opens a large one at a size that can be read, around the start', () => {
    const at = { x: 1700, y: 200, width: 150, height: 50 };
    const view = fitView({ width: 1904, height: 500 }, canvas, at, READABLE);
    expect(view.scale).toBe(READABLE);
    expect((at.x + at.width) * view.scale + view.x).toBeLessThan(canvas.width);
    expect(at.x * view.scale + view.x).toBeGreaterThan(canvas.width / 2);
  });

  it('zooms around a point, within its limits', () => {
    expect(zoomTo({ x: 0, y: 0, scale: 1 }, 2, 100, 50)).toEqual({ x: -100, y: -50, scale: 2 });
    expect(zoomTo({ x: 0, y: 0, scale: 1 }, 9, 0, 0).scale).toBe(SCALE.max);
    expect(zoomTo({ x: 0, y: 0, scale: 1 }, 0.01, 0, 0).scale).toBe(SCALE.min);
  });

  it('draws what is on screen and some more, the same for a short pan', () => {
    const region = regionOf({ x: -1000, y: 0, scale: 1 }, canvas);
    expect(region).toEqual({ x: 800, y: -400, width: 1600, height: 1200 });
    expect(regionOf({ x: -1010, y: 20, scale: 1 }, canvas)).toEqual(region);
    expect(overlaps(region, { x: 700, y: 0, width: 150, height: 50 })).toBe(true);
    expect(overlaps(region, { x: 600, y: 0, width: 150, height: 50 })).toBe(false);
  });

  it('moves only as far as needed to show a box', () => {
    const view = { x: 0, y: 0, scale: 1 };
    expect(revealBox(view, { ...start, x: 100, y: 100 }, canvas)).toEqual(view);
    expect(revealBox(view, { ...start, x: 1200, y: 100 }, canvas).x).toBe(-366);
    expect(revealBox(view, { ...start, x: -50, y: 100 }, canvas).x).toBe(66);
  });

  it('keeps a box in its place when the drawing moves it', () => {
    const view = { x: 10, y: 20, scale: 0.5 };
    const after = keepAt(view, { ...start, x: 100, y: 50 }, { ...start, x: 300, y: 10 });
    expect(after).toEqual({ x: -90, y: 40, scale: 0.5 });
  });

  it('moves a box from under the corner, the shortest way that keeps it in', () => {
    const view = { x: 0, y: 0, scale: 1 };
    const corner = { width: 200, height: 140 };
    const under = { x: 830, y: 450, width: 150, height: 50 };
    expect(clearOf(view, under, canvas, corner)).toEqual({ x: 0, y: -40, scale: 1 });
    expect(clearOf(view, { ...under, x: 700, y: 540 }, canvas, corner).x).toBe(-50);
    expect(clearOf(view, { ...under, x: 100 }, canvas, corner)).toEqual(view);
    expect(clearOf(view, { ...under, y: 100 }, canvas, corner)).toEqual(view);
  });
});
