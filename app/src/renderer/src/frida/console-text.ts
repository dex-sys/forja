// How a line of the console reads (S5-06), and where its parts are. Pure.
import type { ConsoleLevel, ConsoleLine } from '@shared/frida';
import { formatCount } from '../format';
import { strings } from '../strings';

const s = strings.frida.console;

export type PartKind = 'time' | 'script' | 'link' | 'prompt' | 'string' | 'number' | ConsoleLevel;

export const PROMPT = '❯';

export interface Part {
  readonly from: number;
  readonly to: number;
  readonly kind: PartKind;
}

const two = (n: number): string => String(n).padStart(2, '0');

let last = { second: NaN, text: '' };

/** The user's own time. Remembers the last one: thousands of lines come in the same second. */
export function timeOf(at: number): string {
  const second = Math.floor(at / 1000);
  if (second !== last.second) {
    const d = new Date(at);
    last = { second, text: `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` };
  }
  return last.text;
}

/** As far in as what comes after the hour. */
const UNDER = `\n${' '.repeat('00:00:00  '.length)}`;

export interface ShownLine {
  readonly text: string;
  readonly parts: readonly Part[];
}

/** `14:28:52  login.js:3  error  ReferenceError…`. Of a level in words, what the colour says too. */
export function shownLine({ at, level, script, text, more, line }: ConsoleLine): ShownLine {
  const parts: Part[] = [];
  let out = '';
  const add = (piece: string, kind: PartKind) => {
    parts.push({ from: out.length, to: out.length + piece.length, kind });
    out += piece;
  };
  add(timeOf(at), 'time');
  out += '  ';
  if (script) {
    // The name is of a file of the project: it has no line breaks.
    if (line === null) add(script.file, 'script');
    else add(`${script.file}:${String(line)}`, 'link');
    out += '  ';
  }
  if (level === 'input') {
    add(PROMPT, 'prompt');
    out += ' ';
  } else if (level !== 'info' && level !== 'note' && level !== 'value') {
    add(s.levels[level], level);
    out += '  ';
  }
  // One kind of line break, that of the editor: the places of the parts count on it.
  const plain = text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
  // The lines that follow the first one, marked or under it: one that began where the hours do could
  // pass for another of the console, also for one of Forja's.
  const said = plain.replaceAll('\n', level === 'input' ? '\n… ' : UNDER);
  add(more > 0 ? `${said}… ${s.more(formatCount(more))}` : said, level === 'value' ? valueKind(said) : level);
  return { text: out, parts };
}

/** As the code would have it. */
const valueKind = (text: string): PartKind =>
  text.startsWith('"') ? 'string' : /^-?(?:\d|Infinity|NaN)/.test(text) ? 'number' : 'value';

export type LevelFilter = 'all' | 'warning' | 'error';

export interface ConsoleFilter {
  readonly text: string;
  readonly level: LevelFilter;
  /** The script's id; null: all, and what Forja says. */
  readonly script: string | null;
}

export const NO_FILTER: ConsoleFilter = { text: '', level: 'all', script: null };

export const isFiltered = (f: ConsoleFilter): boolean =>
  f.text !== '' || f.level !== 'all' || f.script !== null;

/** Whether a line is shown. */
export function passes(filter: ConsoleFilter): (line: ConsoleLine) => boolean {
  const wanted = filter.text.toLowerCase();
  return ({ level, script, text }) =>
    (filter.level === 'all' || level === 'error' || level === filter.level) &&
    (filter.script === null || script?.id === filter.script) &&
    (wanted === '' ||
      text.toLowerCase().includes(wanted) ||
      (script?.file.toLowerCase().includes(wanted) ?? false));
}
