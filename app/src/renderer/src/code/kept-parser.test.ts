import { javaLanguage } from '@codemirror/lang-java';
import { ensureSyntaxTree, Language, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { Parser, type Input, type PartialParse, type Tree, type TreeFragment } from '@lezer/common';
import { describe, expect, it } from 'vitest';
import { KeptParser } from './kept-parser';

/** Java's, counting how much of the text it goes through. */
class Counted extends Parser {
  steps = 0;
  override createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    const parse = javaLanguage.parser.createParse(input, fragments, ranges);
    const advance = parse.advance.bind(parse);
    parse.advance = () => {
      this.steps++;
      return advance();
    };
    return parse;
  }
}

/** Its nodes and where they are. */
function shape(tree: Tree | null): string {
  const nodes: string[] = [];
  tree?.iterate({ enter: (n) => void nodes.push(`${n.name} ${String(n.from)} ${String(n.to)}`) });
  return nodes.join('\n');
}

const code = (name: string) =>
  `class ${name} {\n${Array.from({ length: 4000 }, (_, i) => `  int f${String(i)}(int a) { return a + ${String(i)}; }\n`).join('')}}\n`;

function setUp() {
  const counted = new Counted();
  const language = new Language(javaLanguage.data, new KeptParser(counted), [], 'java');
  const open = (doc: string) => EditorState.create({ doc, extensions: [language.extension] });
  return { counted, open };
}

describe('the code read before', () => {
  it('is not read again in a new state, and is the same as read by Java’s own', () => {
    const { counted, open } = setUp();
    const doc = code('A');
    const first = ensureSyntaxTree(open(doc), doc.length, 60_000);
    expect(first?.length).toBe(doc.length);
    expect(shape(first)).toBe(shape(javaLanguage.parser.parse(doc)));
    const steps = counted.steps;
    expect(syntaxTree(open(doc))).toBe(first);
    expect(counted.steps).toBe(steps);
    // Another text is.
    ensureSyntaxTree(open(code('B')), 1000, 60_000);
    expect(counted.steps).toBeGreaterThan(steps);
  });

  it('goes on from where it was left', () => {
    const { counted, open } = setUp();
    const doc = code('A');
    const half = ensureSyntaxTree(open(doc), 60_000, 60_000);
    expect(half?.length).toBeLessThan(doc.length);
    const toHalf = counted.steps;
    const whole = ensureSyntaxTree(open(doc), doc.length, 60_000);
    expect(shape(whole)).toBe(shape(javaLanguage.parser.parse(doc)));
    const fresh = setUp();
    ensureSyntaxTree(fresh.open(doc), doc.length, 60_000);
    expect(counted.steps - toHalf).toBeLessThan(fresh.counted.steps * 0.8);
  });

  it('is only of the last texts', () => {
    const { counted, open } = setUp();
    const read = (name: string) => {
      const doc = `class ${name} {}`;
      ensureSyntaxTree(open(doc), doc.length, 60_000);
    };
    for (let i = 0; i < 13; i++) read(`C${String(i)}`);
    const steps = counted.steps;
    read('C12');
    expect(counted.steps).toBe(steps);
    read('C0');
    expect(counted.steps).toBeGreaterThan(steps);
    // One that is too long is not kept, and leaves the others.
    ensureSyntaxTree(open(`//${'x'.repeat(4_000_000)}`), 4_000_002, 60_000);
    const then = counted.steps;
    read('C0');
    expect(counted.steps).toBe(then);
  });
});
