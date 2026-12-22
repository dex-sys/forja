import { describe, expect, it, vi } from 'vitest';
import { Methods } from '@shared/protocol';
import { characterNames, parseCharactersArgs } from './characters-service';

describe('code:characters', () => {
  it('takes a short list of code points', () => {
    expect(parseCharactersArgs([[0x410, 0x10ffff]])).toEqual([[0x410, 0x10ffff]]);
  });

  it.each([
    [[]],
    [[[]]],
    [['a']],
    [[[1.5]]],
    [[[-1]]],
    [[[0x110000]]],
    [[['1']]],
    [[Array.from({ length: 65 }, () => 65)]],
    [[[65], 1]],
  ])('refuses %j', (args) => {
    expect(() => parseCharactersArgs(args)).toThrow();
  });

  it('asks the engine', async () => {
    const characters = [{ codePoint: 0x410, name: 'CYRILLIC CAPITAL LETTER A' }];
    const request = vi.fn(() => Promise.resolve({ characters }));
    const engine = { request } as unknown as Parameters<typeof characterNames>[0];
    await expect(characterNames(engine, [0x410])).resolves.toEqual(characters);
    expect(request).toHaveBeenCalledWith(
      Methods.textCharacters,
      { codePoints: [0x410] },
      expect.anything(),
    );
  });
});
