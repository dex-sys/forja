// The keys that move between the blocks of a flow graph (S2-17): along its lines down and up, and
// along a row. With them every block can be reached from the start.
import type { FlowDrawing } from './flow-model';
import type { MoveKey } from './navigate';

/**
 * The box the key goes to from box `from`, or null: ↓ one a line goes to, below (the nearest row,
 * then the nearest across); ↑ one a line comes from, above; ← → the next in its row; Home the
 * start.
 */
export function flowMove(drawing: FlowDrawing, from: number, key: MoveKey): number | null {
  if (key === 'Home') return drawing.origin;
  const here = drawing.boxes[from];
  if (!here) return null;
  const middle = (i: number) => {
    const box = drawing.boxes[i];
    return box ? box.x + box.width / 2 : 0;
  };
  const top = (i: number) => drawing.boxes[i]?.y ?? 0;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const side = key === 'ArrowRight' ? 1 : -1;
    let next: number | null = null;
    drawing.boxes.forEach((box, i) => {
      // A row is what starts at one height.
      if (box.y !== here.y || (middle(i) - middle(from)) * side <= 0) return;
      if (next === null || (middle(i) - middle(next)) * side < 0) next = i;
    });
    return next;
  }
  const down = key === 'ArrowDown' ? 1 : -1;
  let next: number | null = null;
  const across = (i: number) => Math.abs(middle(i) - middle(from));
  for (const line of drawing.lines) {
    const [at, other] = down > 0 ? [line.from, line.to] : [line.to, line.from];
    if (at !== from || (top(other) - here.y) * down <= 0) continue;
    const nearer = next === null ? -1 : (top(other) - top(next)) * down;
    if (next === null || nearer < 0 || (nearer === 0 && across(other) < across(next))) next = other;
  }
  return next;
}
