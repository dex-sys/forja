import { StringStream } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { smaliParser, type SmaliState } from './smali-language';

/** The tokens of each line with their style, blanks left out, as CodeMirror reads them. */
function tokens(code: string): [string, string | null][] {
  const state: SmaliState = smaliParser.startState?.(4) ?? { sig: 0, member: false };
  const out: [string, string | null][] = [];
  for (const line of code.split('\n')) {
    const stream = new StringStream(line, 4, 4);
    while (!stream.eol()) {
      const style = smaliParser.token(stream, state);
      const text = stream.current();
      if (text.trim() !== '') out.push([text, style]);
      stream.start = stream.pos;
    }
  }
  return out;
}

/** Just the styles of the tokens whose text is in `texts`, in order. */
function styled(code: string, ...texts: string[]): (string | null)[] {
  const all = tokens(code);
  return texts.map((t) => {
    const found = all.find(([text]) => text === t);
    return found ? found[1] : 'missing';
  });
}

describe('smali grammar (S2-09)', () => {
  it('reads a method declaration: directive, flags, name and signature', () => {
    expect(tokens('.method public static run(IJLe/F;[[Lg/H;)Li/J;')).toEqual([
      ['.method', 'meta'],
      ['public', 'modifier'],
      ['static', 'modifier'],
      ['run', 'variableName.function'],
      ['(', 'punctuation'],
      ['I', 'keyword'],
      ['J', 'keyword'],
      ['Le/F;', 'typeName'],
      ['[[Lg/H;', 'typeName'],
      [')', 'punctuation'],
      ['Li/J;', 'typeName'],
    ]);
  });

  it('reads instructions: opcode, registers, the class, and the member after ->', () => {
    expect(tokens('    invoke-direct {p0, v1}, Lb6;-><init>(Z)V')).toEqual([
      ['invoke-direct', 'keyword'],
      ['{', 'punctuation'],
      ['p0', 'variableName'],
      [',', 'punctuation'],
      ['v1', 'variableName'],
      ['}', 'punctuation'],
      [',', 'punctuation'],
      ['Lb6;', 'typeName'],
      ['->', 'punctuation'],
      ['<init>', 'variableName.function'],
      ['(', 'punctuation'],
      ['Z', 'keyword'],
      [')', 'punctuation'],
      ['V', 'keyword'],
    ]);
    expect(styled('    iget-object v0, p0, La/B;->name:[Ljava/lang/String;', 'name', ':', '[Ljava/lang/String;'))
      .toEqual(['propertyName', 'punctuation', 'typeName']);
  });

  it('reads a label with letters outside ASCII whole (S2-21)', () => {
    expect(tokens('goto :\u00e9t\u00e9_0')).toContainEqual([':\u00e9t\u00e9_0', 'labelName']);
  });

  it('reads names with spaces, between backticks, whole (#199)', () => {
    const line = 'invoke-static {}, Lcom/`a b`/`C D`;->`two words`(L`E F`;)V';
    expect(tokens(line)).toEqual(
      expect.arrayContaining([
        ['Lcom/`a b`/`C D`;', 'typeName'],
        ['`two words`', 'variableName.function'],
        ['L`E F`;', 'typeName'],
      ]),
    );
  });

  it('reads a field declaration with its value', () => {
    expect(tokens('.field public static final synthetic t1:I = 0x7f0b0012')).toEqual([
      ['.field', 'meta'],
      ['public', 'modifier'],
      ['static', 'modifier'],
      ['final', 'modifier'],
      ['synthetic', 'modifier'],
      ['t1', 'propertyName'],
      [':', 'punctuation'],
      ['I', 'keyword'],
      ['=', 'punctuation'],
      ['0x7f0b0012', 'number'],
    ]);
  });

  it('tells labels from types, and a switch arrow from a member', () => {
    expect(tokens('    if-eqz v0, :cond_0')).toContainEqual([':cond_0', 'labelName']);
    expect(tokens(':goto_1')).toEqual([[':goto_1', 'labelName']]);
    expect(tokens('    .catch Ljava/lang/Exception; {:try_start_0 .. :try_end_0} :catch_0')).toEqual([
      ['.catch', 'meta'],
      ['Ljava/lang/Exception;', 'typeName'],
      ['{', 'punctuation'],
      [':try_start_0', 'labelName'],
      ['..', 'punctuation'],
      [':try_end_0', 'labelName'],
      ['}', 'punctuation'],
      [':catch_0', 'labelName'],
    ]);
    expect(tokens('        0x1 -> :sswitch_0')).toEqual([
      ['0x1', 'number'],
      ['->', 'punctuation'],
      [':sswitch_0', 'labelName'],
    ]);
  });

  it('keeps strings, comments and numbers whole', () => {
    expect(tokens('    const-string v0, "a \\" Lb/C; # d" # Le/F;')).toEqual([
      ['const-string', 'keyword'],
      ['v0', 'variableName'],
      [',', 'punctuation'],
      ['"a \\" Lb/C; # d"', 'string'],
      ['# Le/F;', 'lineComment'],
    ]);
    expect(styled('    const-wide v2, -0x1L', '-0x1L')).toEqual(['number']);
    expect(styled('    new-array v0, v1, [B', '[B')).toEqual(['keyword']);
    expect(tokens('###### Class a.B (a.B)')).toEqual([['###### Class a.B (a.B)', 'lineComment']]);
  });

  it('reads directives, the two-word ends included, and annotation elements as no opcode', () => {
    expect(tokens('.end method')).toEqual([['.end method', 'meta']]);
    expect(styled('    .line 12', '.line', '12')).toEqual(['meta', 'number']);
    expect(styled('.annotation system Ldalvik/annotation/Signature;', 'system')).toEqual([
      'modifier',
    ]);
    expect(styled('    value = {', 'value')).toEqual([null]);
    expect(styled('    accessFlags = 0x19', 'accessFlags')).toEqual([null]);
  });

  it('starts each line afresh: a signature cut short does not run on', () => {
    expect(tokens('.method a(\nLb/C;')).toContainEqual(['Lb/C;', 'typeName']);
    expect(tokens('    return-void\nI')).toEqual([
      ['return-void', 'keyword'],
      ['I', null],
    ]);
  });
});
