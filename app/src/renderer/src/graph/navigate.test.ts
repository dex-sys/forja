import { describe, expect, it } from 'vitest';
import { ALL } from './filter';
import { edge, layout, node, result } from './fixtures';
import { buildDrawing } from './model';
import { moveFrom } from './navigate';

const drawing = await buildDrawing(
  result(
    [node('p'), node('o', { origin: true }), node('a'), node('b')],
    [edge(0, 1, { ahead: false, behind: true }), edge(1, 2), edge(1, 3)],
  ),
  ALL,
  layout,
);
const top = (drawing.boxes[2]?.y ?? 0) < (drawing.boxes[3]?.y ?? 0) ? 2 : 3;
const bottom = top === 2 ? 3 : 2;

describe('the keys between boxes', () => {
  it('goes to the box on that side', () => {
    expect([2, 3]).toContain(moveFrom(drawing, 1, 'ArrowRight'));
    expect(moveFrom(drawing, 1, 'ArrowLeft')).toBe(0);
    expect(moveFrom(drawing, 0, 'ArrowLeft')).toBeNull();
    expect(moveFrom(drawing, 2, 'ArrowLeft')).toBe(1);
  });

  it('goes up and down a column, and Home to the start', () => {
    expect(moveFrom(drawing, top, 'ArrowDown')).toBe(bottom);
    expect(moveFrom(drawing, bottom, 'ArrowUp')).toBe(top);
    expect(moveFrom(drawing, top, 'ArrowUp')).toBeNull();
    expect(moveFrom(drawing, top, 'Home')).toBe(1);
  });

  it('goes by the side, not by the way of the value', async () => {
    // b gives the value back to o: right of b there is nothing, and o is on its left.
    const back = await buildDrawing(
      result([node('o', { origin: true }), node('b')], [edge(0, 1), edge(1, 0, { way: 'return' })]),
      ALL,
      layout,
    );
    expect(moveFrom(back, 1, 'ArrowRight')).toBeNull();
    expect(moveFrom(back, 1, 'ArrowLeft')).toBe(0);
    expect(moveFrom(back, 0, 'ArrowLeft')).toBeNull();
    expect(moveFrom(back, 0, 'ArrowRight')).toBe(1);
  });
});
