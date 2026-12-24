// The keys that move between the boxes (S3-16): along the lines, and within a column.
import { waysOf } from './model';
import type { Rect } from './view-math';

/** What the keys need of a drawing: its boxes, and which of them a line joins. */
export interface Joined {
  readonly origin: number;
  readonly boxes: readonly Rect[];
  readonly edges: readonly { readonly from: number; readonly to: number }[];
}

export type MoveKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home';

export function isMoveKey(key: string): key is MoveKey {
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(key);
}

/**
 * The box the key goes to from box `from`, or null: ← → one it is joined to on that side (the
 * nearest in height), whichever way the value goes; ↑ ↓ the next in the column; Home the start.
 */
export function moveFrom(drawing: Joined, from: number, key: MoveKey): number | null {
  if (key === 'Home') return drawing.origin;
  const here = drawing.boxes[from];
  if (!here) return null;
  const middle = (i: number) => {
    const box = drawing.boxes[i];
    return box ? box.y + box.height / 2 : 0;
  };
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const side = key === 'ArrowRight' ? 1 : -1;
    const near = [...waysOf(drawing, from, 'in'), ...waysOf(drawing, from, 'out')]
      .map(({ edge }) => (edge.from === from ? edge.to : edge.from))
      .filter((i) => ((drawing.boxes[i]?.x ?? here.x) - here.x) * side > 0);
    near.sort((a, b) => Math.abs(middle(a) - middle(from)) - Math.abs(middle(b) - middle(from)));
    return near[0] ?? null;
  }
  const column = drawing.boxes
    .map((box, i) => ({ box, i }))
    .filter(({ box }) => box.x === here.x)
    .sort((a, b) => a.box.y - b.box.y);
  const at = column.findIndex(({ i }) => i === from);
  return column[at + (key === 'ArrowDown' ? 1 : -1)]?.i ?? null;
}
