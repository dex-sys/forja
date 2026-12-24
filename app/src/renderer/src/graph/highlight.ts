// The colours of the code in a block of the flow graph (S2-17): the editor's grammar, read without
// an editor. A block is broken code, a piece of a method, which the grammar tolerates.
import { javaLanguage } from '@codemirror/lang-java';
import { highlightTree } from '@lezer/highlight';
import type { FlowView } from '@shared/flow';
import { grammar, smaliGrammar } from '../code/grammar';
import { smali } from '../code/smali-language';
import { codeLabel, EDITOR_SPECIALS, type Span } from '../ui/odd-chars';

/** A run of code of one colour; `className` is '' for plain text. */
export interface Segment {
  readonly text: string;
  readonly className: string;
}

/** `text` cut where the colour changes: the segments make the text, line breaks and all. */
export function highlight(text: string, view: FlowView): Segment[] {
  const parser = view === 'java' ? javaLanguage.parser : smali().parser;
  const out: Segment[] = [];
  let done = 0;
  const push = (to: number, className: string) => {
    if (to > done) out.push({ text: text.slice(done, to), className });
    done = Math.max(done, to);
  };
  highlightTree(
    parser.parse(text),
    view === 'java' ? grammar : [grammar, smaliGrammar],
    (from, to, className) => {
      push(from, '');
      push(to, className);
    },
  );
  push(text.length, '');
  return out;
}

/** The segments of each line of `text`. */
export function highlightLines(text: string, view: FlowView): Segment[][] {
  const lines: Segment[][] = [[]];
  for (const { text: run, className } of highlight(text, view)) {
    run.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== '') lines.at(-1)?.push({ text: part, className });
    });
  }
  return lines;
}

/** A control character has no glyph of its own: it is written by its code, as the editor does. */
export const visible = (text: string): string =>
  text.replace(/(?![\t\n])\p{Cc}/gu, (c) => codeLabel(c.charCodeAt(0)));

/**
 * Where OddName looks in a segment. In a name, any character that is not ASCII is marked (null:
 * the whole text). In a string or a comment only those that cannot be seen are, as in the editor.
 */
export function oddSpans({ text, className }: Segment): Span[] | null {
  if (!/tok-(?:string|comment)/.test(className)) return null;
  return [...text.matchAll(EDITOR_SPECIALS)].map((m) => [m.index, m.index + m[0].length]);
}
