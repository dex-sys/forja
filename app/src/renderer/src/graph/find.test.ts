import { describe, expect, it } from 'vitest';
import { findBoxes, matchFrom, tracedName } from './find';
import { edge, node, result } from './fixtures';
import { ALL } from './filter';
import { buildDrawing } from './model';

// o -> Beta, Alpha -> last
const drawing = buildDrawing(
  result(
    [
      node('o', { origin: true }),
      node('beta'),
      node('alpha', { owner: 'Owner', packageName: 'com.Shop' }),
      node('last'),
    ],
    [edge(0, 1), edge(0, 2), edge(1, 3)],
  ),
  ALL,
);
const names = (text: string) => findBoxes(drawing, text, tracedName).map((i) => drawing.boxes[i]?.node.name);

describe('find in the graph', () => {
  it('matches the name, the class and the package, in any case', () => {
    expect(names('BET')).toEqual(['beta']);
    expect(names('owner.al')).toEqual(['alpha']);
    expect(names('com.shop.owner.alpha')).toEqual(['alpha']);
    expect(names('zzz')).toEqual([]);
    expect(names('')).toEqual([]);
  });

  it('goes by column and then top to bottom', () => {
    const all = findBoxes(drawing, 'a', tracedName).map((i) => drawing.boxes[i]);
    const places = all.map((b) => [b?.x ?? 0, b?.y ?? 0]);
    expect(places).toEqual([...places].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0)));
  });

  it('steps from the selected box, around the ends', () => {
    const all = findBoxes(drawing, 'a', tracedName);
    const [one, two, three] = [all[0] ?? -1, all[1] ?? -1, all[2] ?? -1];
    expect(all).toHaveLength(4);
    // As typed: the selected one stays while it matches.
    expect(matchFrom(drawing, all, two, 0)).toBe(two);
    expect(matchFrom(drawing, all, two, 1)).toBe(three);
    expect(matchFrom(drawing, all, two, -1)).toBe(one);
    expect(matchFrom(drawing, all, one, -1)).toBe(all[3]);
    expect(matchFrom(drawing, all, all[3] ?? -1, 1)).toBe(one);
    // From a box that does not match: the next one after it.
    expect(matchFrom(drawing, [three], drawing.origin, 0)).toBe(three);
    expect(matchFrom(drawing, [], drawing.origin, 1)).toBeNull();
  });
});
