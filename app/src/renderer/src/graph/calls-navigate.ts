// The keys that move between the boxes of a calls graph (S2-18): the trace's (navigate.ts), and
// ways to reach the boxes that no line joins.
import type { CallsDrawing } from './calls-model';
import { moveFrom, type MoveKey } from './navigate';

export function callsMove(drawing: CallsDrawing, from: number, key: MoveKey): number | null {
  const here = drawing.boxes[from];
  if (!here) return null;
  const boxes = drawing.boxes.map((box, i) => ({ box, i }));
  const side = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  // The grid has no lines: ← and → go in reading order.
  if (here.grid && side !== 0) return drawing.boxes[from + side]?.grid === true ? from + side : null;
  const to = moveFrom(drawing, from, key);
  if (to !== null) return to;
  if (key === 'ArrowDown') {
    return here.grid ? null : (boxes.find(({ box }) => box.grid)?.i ?? null);
  }
  if (key === 'ArrowUp') return here.grid ? drawing.origin : null;
  // No line that way: the nearest box of the next column.
  const beyond = boxes.filter(({ box }) => !box.grid && (box.x - here.x) * side > 0);
  beyond.sort(
    (a, b) =>
      Math.abs(a.box.x - here.x) - Math.abs(b.box.x - here.x) ||
      Math.abs(a.box.y - here.y) - Math.abs(b.box.y - here.y),
  );
  return beyond[0]?.i ?? null;
}
