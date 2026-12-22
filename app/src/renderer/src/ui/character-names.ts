// The Unicode names of characters, from the engine, kept once asked (S2-21).

const known = new Map<number, string>();

type Ask = (points: number[]) => Promise<readonly { codePoint: number; name: string }[]>;

/** The names of `points` known by now; the rest are asked for, and `null` if that fails. */
export async function characterNames(
  points: readonly number[],
  ask: Ask,
): Promise<ReadonlyMap<number, string>> {
  const missing = points.filter((p) => !known.has(p));
  if (missing.length > 0) {
    try {
      for (const { codePoint, name } of await ask(missing)) known.set(codePoint, name);
    } catch {
      // No names (the engine is down, say): the code points alone say which they are.
    }
  }
  return known;
}
