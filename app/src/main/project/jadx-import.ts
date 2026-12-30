// What the user reads before the names and comments of a jadx-gui project go in (RF-45).
import { basename } from 'node:path';
import type { ImportPlan, JadxProject } from '@shared/jadx-project';

/** Of those that are not imported, how many the question shows; "Copy the list" gives them all. */
const SHOWN = 10;
const MAX_ITEM = 200;

/** Text from a file, to show: nothing in it that hides or reorders what is read. */
export function shownPath(path: string, max = 1000): string {
  const shown = path
    .slice(0, max)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);
  // Each of those takes the place of eight: too many would push the buttons out of the screen.
  return short(shown, max);
}

/** Cut in the middle: a long id is at the start, and the name it was to have at the end. */
function short(text: string, max: number): string {
  if (text.length <= max) return text;
  const half = Math.floor((max - 1) / 2);
  return `${text.slice(0, half)}…${text.slice(-half)}`;
}

export interface ImportQuestion {
  readonly message: string;
  readonly detail: string;
  /** What will not be imported, all of it, to copy; null if nothing. */
  readonly list: string | null;
  /** There is something to import. */
  readonly some: boolean;
}

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

export const importedText = ({ names, notes }: Pick<ImportPlan, 'names' | 'notes'>) =>
  [names > 0 && plural(names, 'name', 'names'), notes > 0 && plural(notes, 'note', 'notes')]
    .filter(Boolean)
    .join(' and ');

export function importQuestion(
  plan: ImportPlan,
  { files }: Pick<JadxProject, 'files'>,
  apkPath: string,
): ImportQuestion {
  const { left, locals, same } = plan;
  const some = plan.names + plan.notes > 0;
  const item = (max: number) => (l: (typeof left)[number]) => `${shownPath(short(l.what, max), max)}: ${l.why}`;
  const total = left.reduce((n, l) => n + (l.count ?? 1), 0);
  const first = left.slice(0, SHOWN);
  const more = total - first.reduce((n, l) => n + (l.count ?? 1), 0);
  const open = basename(apkPath);
  const [madeFor] = files;
  const lines = [
    madeFor !== undefined &&
      !files.includes(open) &&
      `This project was made for ${shownPath(madeFor, MAX_ITEM)}; ${shownPath(open, MAX_ITEM)} is open.`,
    locals > 0 &&
      `${plural(locals, 'name is of a local variable', 'names are of local variables')}: another version of jadx may number ${locals === 1 ? 'it' : 'them'} differently.`,
    same > 0 && `${plural(same, 'is', 'are')} already in your project.`,
    total > 0 && `${String(total)} will not be imported:`,
    ...first.map(item(MAX_ITEM)),
    more > 0 && `and ${String(more)} more`,
    some && 'The APK is opened again. Ctrl+Z cannot undo this.',
  ];
  return {
    message: some ? `Import ${importedText(plan)}?` : 'There is nothing to import',
    detail: lines.filter((l) => l !== false).join('\n'),
    list: left.length ? `${left.map(item(5000)).join('\n')}\n` : null,
    some,
  };
}
