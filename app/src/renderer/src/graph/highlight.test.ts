import { describe, expect, it } from 'vitest';
import { highlight, highlightLines, oddSpans, visible } from './highlight';

const of = (text: string, view: 'java' | 'smali') =>
  highlight(text, view)
    .filter((s) => s.className !== '')
    .map((s) => `${s.text}:${s.className.replace(/tok-/g, '')}`);

describe('the colours of a block', () => {
  it('colours a piece of Java that is not a whole one', () => {
    const code = 'int total = 0;\n} else if (i < 2) {\nlog("a", call(true));';
    expect(of(code, 'java')).toEqual(
      expect.arrayContaining(['int:keyword', '0:number', 'else:keyword', 'if:keyword', '"a":string']),
    );
    expect(highlight(code, 'java').map((s) => s.text).join('')).toBe(code);
  });

  it('colours smali with the editor’s grammar', () => {
    const code = 'const-string v0, "hi"\ninvoke-static {v0}, La/B;->log(Ljava/lang/String;)V\n:goto_0';
    const found = of(code, 'smali');
    expect(found).toEqual(
      expect.arrayContaining(['const-string:keyword', '"hi":string', 'La/B;:type', 'log:method']),
    );
    expect(found).toContain(':goto_0:constant');
    expect(highlight(code, 'smali').map((s) => s.text).join('')).toBe(code);
  });

  it('keeps the text of code cut in the middle of a string or a comment', () => {
    for (const code of ['log("no end', '/* no end\nint a;', '}}}) else {', '', '\u202e']) {
      for (const view of ['java', 'smali'] as const) {
        expect(highlight(code, view).map((s) => s.text).join('')).toBe(code);
      }
    }
  });

  it('gives each line its own segments', () => {
    const lines = highlightLines('int a;\n/* one\ntwo */', 'java');
    expect(lines.map((l) => l.map((s) => s.text).join(''))).toEqual(['int a;', '/* one', 'two */']);
  });

  it('marks in a string only what cannot be seen, elsewhere all that is not ASCII', () => {
    expect(oddSpans({ text: '"café\u202e"', className: 'tok-string' })).toEqual([[5, 6]]);
    expect(oddSpans({ text: 'Mаin', className: 'tok-type' })).toBeNull();
    expect(visible('a\u0007b\tc')).toBe('aU+0007b\tc');
  });
});
