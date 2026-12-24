import { describe, expect, it } from 'vitest';
import { findBoxes, matchFrom } from './find';
import { edge, layout, node, result } from './fixtures';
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
  layout,
);
const names = async (text: string) => {
  const drawn = await drawing;
  return findBoxes(drawn, text).map((i) => drawn.boxes[i]?.node.name);
};

describe('find in the graph', () => {
  it('matches the name, the class and the package, in any case', async () => {
    expect(await names('BET')).toEqual(['beta']);
    expect(await names('owner.al')).toEqual(['alpha']);
    expect(await names('com.shop.owner.alpha')).toEqual(['alpha']);
    expect(await names('zzz')).toEqual([]);
    expect(await names('')).toEqual([]);
  });

  it('goes by column and then top to bottom', async () => {
    const drawn = await drawing;
    const all = findBoxes(drawn, 'a').map((i) => drawn.boxes[i]);
    const places = all.map((b) => [b?.x ?? 0, b?.y ?? 0]);
    expect(places).toEqual([...places].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0)));
  });

  it('steps from the selected box, around the ends', async () => {
    const drawn = await drawing;
    const all = findBoxes(drawn, 'a');
    const [one, two, three] = [all[0] ?? -1, all[1] ?? -1, all[2] ?? -1];
    expect(all).toHaveLength(4);
    // As typed: the selected one stays while it matches.
    expect(matchFrom(drawn, all, two, 0)).toBe(two);
    expect(matchFrom(drawn, all, two, 1)).toBe(three);
    expect(matchFrom(drawn, all, two, -1)).toBe(one);
    expect(matchFrom(drawn, all, one, -1)).toBe(all[3]);
    expect(matchFrom(drawn, all, all[3] ?? -1, 1)).toBe(one);
    // From a box that does not match: the next one after it.
    expect(matchFrom(drawn, [three], drawn.origin, 0)).toBe(three);
    expect(matchFrom(drawn, [], drawn.origin, 1)).toBeNull();
  });
});
