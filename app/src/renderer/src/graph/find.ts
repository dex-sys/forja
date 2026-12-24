// Find in the graph (S3-18): the functions drawn whose name, class or package has the text.
import type { Point } from './layout';
import { classOf, type Box } from './model';

/** The order of the drawing: by column, then top to bottom. */
const before = (a: Point, b: Point): number => a.x - b.x || a.y - b.y;

/** What a trace's box is found by. */
export const tracedName = (box: Box): string => `${classOf(box.node)}.${box.node.name}`;

/** The boxes that match, in the order of the drawing. */
export function findBoxes<B extends Point>(
  drawing: { readonly boxes: readonly B[] },
  text: string,
  nameOf: (box: B) => string,
): readonly number[] {
  const wanted = text.toLowerCase();
  if (wanted === '') return [];
  return drawing.boxes
    .map((box, i) => ({ box, i }))
    .filter(({ box }) => nameOf(box).toLowerCase().includes(wanted))
    .sort((a, b) => before(a.box, b.box))
    .map(({ i }) => i);
}

/**
 * The match to go to from box `from`, around the ends; null with none. `1` the next one, `-1` the
 * previous, `0` that box or the next (as the text is typed).
 */
export function matchFrom(
  drawing: { readonly boxes: readonly Point[] },
  matches: readonly number[],
  from: number,
  dir: -1 | 0 | 1,
): number | null {
  const here = drawing.boxes[from];
  const past = (i: number) => {
    const box = drawing.boxes[i];
    return box && here ? before(box, here) * (dir || 1) : 0;
  };
  const inTurn = dir === -1 ? [...matches].reverse() : matches;
  const found = inTurn.find((i) => (dir === 0 ? past(i) >= 0 : past(i) > 0));
  return found ?? inTurn[0] ?? null;
}
