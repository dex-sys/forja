// What is written in the terminal (S5-10), read before it goes anywhere. Pure.

/** Those that begin a line: what is inside a function is not seen from outside it. */
const DECLARES = /^(?:const|let|var|class|(?:async\s+)?function\*?)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)/gmu;
/** Names joined by dots, at the end: `Process.enumerateM`. */
const NAMES = /(?:[\p{ID_Start}$_][\p{ID_Continue}$]*\??\.)*(?:[\p{ID_Start}$_][\p{ID_Continue}$]*)?$/u;

export const declaredIn = (source: string): string[] =>
  [...source.matchAll(DECLARES)].flatMap(([, name]) => name ?? []);

/** Longer than any names somebody writes: it is looked for from each letter. */
const MAX_NAMES = 1_000;

/** What is being written up to the caret: where to look, and how it begins. Null: nothing to complete. */
export function wantedName(before: string): { readonly path: string[]; readonly start: string } | null {
  const end = before.slice(-MAX_NAMES);
  const [found = ''] = NAMES.exec(end) ?? [];
  // After what is worked out, `f().` or `1.`, only running it would tell what there is.
  const rest = before.slice(0, before.length - found.length);
  if (found === '' || found.length === MAX_NAMES || (/[.\p{ID_Continue}$]$/u.test(rest) && !rest.endsWith('...'))) return null;
  const path = found.replaceAll('?.', '.').split('.');
  const start = path.pop() ?? '';
  return { path, start };
}

type Read<T> = { readonly value: T } | { readonly refused: string };

export function jsonOf(text: string): Read<unknown> {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { refused: 'It has to be JSON: {"type": "go", "n": 1}' };
  }
}

/** Those of a call, as they are written between its brackets. */
export function argumentsOf(text: string): Read<readonly unknown[]> {
  const read = jsonOf(`[${text}]`);
  return 'value' in read
    ? { value: read.value as unknown[] }
    : { refused: 'The arguments have to be JSON, with commas between them: "alice", 7, [1, 2]' };
}
