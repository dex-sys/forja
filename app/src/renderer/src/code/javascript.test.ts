import { getIndentation } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { highlightTree } from '@lezer/highlight';
import { parser } from '@lezer/javascript';
import { describe, expect, it } from 'vitest';
import { grammar } from './grammar';
import { javascript, scriptGrammar } from './javascript';

/** The classes each piece of text gets. */
function colours(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  highlightTree(parser.parse(code), [grammar, scriptGrammar], (from, to, classes) => {
    out[code.slice(from, to)] = classes;
  });
  return out;
}

describe('JavaScript', () => {
  it('has the colours of the code', () => {
    const found = colours(
      'const c = Java.use("a.B"); // note\nc.m.implementation = function () { return 12; };\nlet t = `x${1.5}`; /re/g;',
    );
    expect(found).toMatchObject({
      const: 'tok-keyword',
      use: 'tok-method',
      '"a.B"': 'tok-string',
      '// note': 'tok-comment',
      implementation: 'tok-field',
      return: 'tok-keyword',
      '12': 'tok-number',
      '1.5': 'tok-number',
      '/re/g': 'tok-string',
    });
  });

  it.each([
    ['function f() {\n', 2],
    ['Java.perform(function () {\n', 2],
    ['Java.perform(function () {\n  a();\n});\n', 0],
    ['const o = {\n', 2],
    ['if (a) {\n  b();\n', 2],
    ['call(\n', 2],
    ['switch (a) {\n  case 1:\n', 4],
  ])('indents the line after %j by %d', (code, columns) => {
    const state = EditorState.create({ doc: code, extensions: [javascript()] });
    expect(getIndentation(state, code.length)).toBe(columns);
  });
});
