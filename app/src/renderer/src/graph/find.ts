// Find in the graph (S3-18): the functions drawn whose name, class or package has the text.
import { classOf, type Box, type Drawing } from './model';

/** The order of the drawing: by column, then top to bottom. */
const before = (a: Box, b: Box): number => a.x - b.x || a.y - b.y;

/** The boxes that match, in the order of the drawing. */
export function findBoxes(drawing: Drawing, text: string): readonly number[] {
  const wanted = text.toLowerCase();
  if (wanted === '') return [];
  return drawing.boxes
    .map((box, i) => ({ box, i }))
    .filter(({ box }) => `${classOf(box.node)}.${box.node.name}`.toLowerCase().includes(wanted))
    .sort((a, b) => before(a.box, b.box))
    .map(({ i }) => i);
}

/**
 * The match to go to from box `from`, around the ends; null with none. `1` the next one, `-1` the
 * previous, `0` that box or the next (as the text is typed).
 */
export function matchFrom(
  drawing: Drawing,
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
