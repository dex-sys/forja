import { MAX_CODE_POINTS } from '@shared/code';
import { Methods, type CharacterName, type CharactersResult } from '@shared/protocol';
import type { TreeEngine } from './tree-service';

/** `code:characters` takes 1 to MAX_CODE_POINTS Unicode code points. */
export function parseCharactersArgs(args: readonly unknown[]): [number[]] {
  const [points] = args;
  if (
    args.length !== 1 ||
    !Array.isArray(points) ||
    points.length === 0 ||
    points.length > MAX_CODE_POINTS ||
    !points.every((p) => Number.isInteger(p) && (p as number) >= 0 && (p as number) <= 0x10ffff)
  ) {
    throw new Error('Expected a list of code points');
  }
  return [points as number[]];
}

/** The Unicode names of some characters (S2-21), from the engine; no project is needed. */
export async function characterNames(
  engine: TreeEngine,
  codePoints: readonly number[],
): Promise<readonly CharacterName[]> {
  const result = await engine.request<CharactersResult>(
    Methods.textCharacters,
    { codePoints },
    new AbortController().signal,
  );
  return result.characters;
}
