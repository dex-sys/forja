import { StringStream, type StreamParser } from '@codemirror/language';
import { describe, expect, it } from 'vitest';
import { jsonParser, xmlParser } from './markup-language';

/** The tokens of each line with their style, blanks left out, as CodeMirror reads them. */
function tokens<S>(parser: StreamParser<S>, code: string): [string, string | null][] {
  const state = parser.startState?.(4) as S;
  const out: [string, string | null][] = [];
  for (const line of code.split('\n')) {
    const stream = new StringStream(line, 4, 4);
    while (!stream.eol()) {
      const style = parser.token(stream, state);
      const text = stream.current();
      if (text.trim() !== '') out.push([text, style]);
      stream.start = stream.pos;
    }
  }
  return out;
}

describe('XML grammar (S2-10)', () => {
  it('reads an element: its name, attributes and values', () => {
    expect(tokens(xmlParser, '<activity android:name=".Main" android:exported="true"/>')).toEqual([
      ['<', 'angleBracket'],
      ['activity', 'tagName'],
      ['android:name', 'attributeName'],
      ['=', 'punctuation'],
      ['".Main"', 'attributeValue'],
      ['android:exported', 'attributeName'],
      ['=', 'punctuation'],
      ['"true"', 'attributeValue'],
      ['/>', 'angleBracket'],
    ]);
  });

  it('reads element names outside ASCII whole (S2-21)', () => {
    const name = 'com.forja.Main\u0410ctivity\u{1D400}';
    expect(tokens(xmlParser, `<${name}></${name}><\u00e9/>`).filter(([, s]) => s === 'tagName')).toEqual([
      [name, 'tagName'],
      [name, 'tagName'],
      ['\u00e9', 'tagName'],
    ]);
  });

  it('marks references to resources, and entities in the text', () => {
    expect(tokens(xmlParser, '<string name="a" value="@string/app">A &amp; B</string>')).toEqual([
      ['<', 'angleBracket'],
      ['string', 'tagName'],
      ['name', 'attributeName'],
      ['=', 'punctuation'],
      ['"a"', 'attributeValue'],
      ['value', 'attributeName'],
      ['=', 'punctuation'],
      ['"@string/app"', 'atom'],
      ['>', 'angleBracket'],
      ['A ', null],
      ['&amp;', 'atom'],
      [' B', null],
      ['</', 'angleBracket'],
      ['string', 'tagName'],
      ['>', 'angleBracket'],
    ]);
  });

  it('carries tags, values and comments over lines, as jadx writes them', () => {
    const code = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<!-- a comment',
      '  over two lines -->',
      '<LinearLayout',
      '    android:id="@+id/root',
      'still" xmlns:a=\'x\'>',
    ].join('\n');
    expect(tokens(xmlParser, code)).toEqual([
      ['<?xml version="1.0" encoding="utf-8"?>', 'meta'],
      ['<!-- a comment', 'blockComment'],
      ['  over two lines -->', 'blockComment'],
      ['<', 'angleBracket'],
      ['LinearLayout', 'tagName'],
      ['android:id', 'attributeName'],
      ['=', 'punctuation'],
      ['"@+id/root', 'atom'],
      ['still"', 'atom'],
      ['xmlns:a', 'attributeName'],
      ['=', 'punctuation'],
      ["'x'", 'attributeValue'],
      ['>', 'angleBracket'],
    ]);
  });

  it('takes a lone < or & in the text for text', () => {
    expect(tokens(xmlParser, 'a < b && c')).toEqual([
      ['a ', null],
      ['<', null],
      [' b ', null],
      ['&', null],
      ['&', null],
      [' c', null],
    ]);
  });
});

describe('JSON grammar (S2-10)', () => {
  it('tells keys from values', () => {
    expect(tokens(jsonParser, '{"a": "b", "n": -1.5e3, "t": true, "z": null, "l": [1]}')).toEqual([
      ['{', 'punctuation'],
      ['"a"', 'propertyName'],
      [':', 'punctuation'],
      ['"b"', 'string'],
      [',', 'punctuation'],
      ['"n"', 'propertyName'],
      [':', 'punctuation'],
      ['-1.5e3', 'number'],
      [',', 'punctuation'],
      ['"t"', 'propertyName'],
      [':', 'punctuation'],
      ['true', 'bool'],
      [',', 'punctuation'],
      ['"z"', 'propertyName'],
      [':', 'punctuation'],
      ['null', 'null'],
      [',', 'punctuation'],
      ['"l"', 'propertyName'],
      [':', 'punctuation'],
      ['[', 'punctuation'],
      ['1', 'number'],
      [']', 'punctuation'],
      ['}', 'punctuation'],
    ]);
  });

  it('keeps escaped quotes inside a string', () => {
    expect(tokens(jsonParser, '["say \\"hi\\"" ]')).toEqual([
      ['[', 'punctuation'],
      ['"say \\"hi\\""', 'string'],
      [']', 'punctuation'],
    ]);
  });
});
