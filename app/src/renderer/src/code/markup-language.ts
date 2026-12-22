import { StreamLanguage, type StreamParser, type StringStream } from '@codemirror/language';

/**
 * Forja's own grammars for the APK's text files (S2-10): XML (the Manifest, layouts, the values
 * jadx makes from the table) and JSON. Small, as the smali one: they colour what a reader looks
 * for and nothing else. The styles are Lezer tag names; the editor maps them to the design
 * system's tokens:
 *
 * - `tagName`: an element's name (`activity`, `LinearLayout`), as a type;
 * - `attributeName`: an attribute's (`android:name`), as a field;
 * - `attributeValue`: its value; `atom` when it refers to a resource (`@string/app`, `?attr/x`);
 * - `meta`: the XML declaration, `<!DOCTYPE>`, as Java's annotations;
 * - `blockComment`, `angleBracket`, `atom` for entities (`&amp;`);
 * - in JSON, `propertyName` for keys, then `string`, `number`, `bool`, `null`, `punctuation`.
 */
export interface XmlState {
  /** Inside a construct that may span lines. */
  in: 'text' | 'tag' | 'comment' | 'cdata' | 'meta';
  /** Inside an attribute's value, and its quote. */
  quote: '"' | "'" | null;
  /** The value read so far is a reference to a resource. */
  reference: boolean;
}

const NAME = /^[\p{L}_:][\p{L}\p{M}\p{N}_.:·-]*/u;
const ENTITY = /^&(?:#\d+|#x[0-9a-fA-F]+|\w+);/;

/** Reads up to `end`, or the end of the line; true if `end` came. */
function until(stream: StringStream, end: string): boolean {
  const at = stream.string.indexOf(end, stream.pos);
  if (at < 0) {
    stream.skipToEnd();
    return false;
  }
  stream.pos = at + end.length;
  return true;
}

/** The rest of an attribute's value, its closing quote included if it comes on this line. */
function value(stream: StringStream, state: XmlState): string {
  const style = state.reference ? 'atom' : 'attributeValue';
  if (until(stream, state.quote ?? '"')) {
    state.quote = null;
    state.reference = false;
  }
  return style;
}

export const xmlParser: StreamParser<XmlState> = {
  name: 'xml',
  startState: () => ({ in: 'text', quote: null, reference: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    switch (state.in) {
      case 'comment':
        if (until(stream, '-->')) state.in = 'text';
        return 'blockComment';
      case 'cdata':
        if (until(stream, ']]>')) state.in = 'text';
        return 'string';
      case 'meta':
        if (until(stream, '>')) state.in = 'text';
        return 'meta';
      case 'tag':
        return tag(stream, state);
      case 'text':
        break;
    }
    if (stream.match('<!--')) {
      state.in = 'comment';
      if (until(stream, '-->')) state.in = 'text';
      return 'blockComment';
    }
    if (stream.match('<![CDATA[')) {
      state.in = 'cdata';
      if (until(stream, ']]>')) state.in = 'text';
      return 'string';
    }
    if (stream.match(/^<[?!]/)) {
      state.in = 'meta';
      if (until(stream, '>')) state.in = 'text';
      return 'meta';
    }
    if (stream.match(/^<\/?(?=[\p{L}_:])/u)) {
      state.in = 'tag';
      return 'angleBracket';
    }
    if (stream.match(ENTITY)) return 'atom';
    // Text up to the next tag or entity.
    if (!stream.match(/^[^<&]+/)) stream.next();
    return null;
  },
};

function tag(stream: StringStream, state: XmlState): string | null {
  if (state.quote) return value(stream, state);
  if (stream.eatSpace()) return null;
  if (stream.match(/^\/?>/)) {
    state.in = 'text';
    return 'angleBracket';
  }
  const ch = stream.peek();
  if (ch === '"' || ch === "'") {
    stream.next();
    state.quote = ch;
    const first = stream.peek();
    state.reference = first === '@' || first === '?';
    return value(stream, state);
  }
  if (ch === '=') {
    stream.next();
    return 'punctuation';
  }
  if (stream.match(NAME)) {
    // The first name after `<` is the element's.
    const before = stream.string.slice(0, stream.start).trimEnd();
    return before.endsWith('<') || before.endsWith('</') ? 'tagName' : 'attributeName';
  }
  stream.next();
  return null;
}

export interface JsonState {
  /** Inside a string that did not end on its line (JSON forbids it, but say what it is). */
  string: boolean;
}

const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;

function jsonString(stream: StringStream, state: JsonState): string {
  let escaped = false;
  for (let ch = stream.next(); ch !== undefined; ch = stream.next()) {
    if (ch === '"' && !escaped) {
      state.string = false;
      // A key is a string followed by a colon.
      return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
    }
    escaped = !escaped && ch === '\\';
  }
  state.string = true;
  return 'string';
}

export const jsonParser: StreamParser<JsonState> = {
  name: 'json',
  startState: () => ({ string: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (state.string) return jsonString(stream, state);
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === '"') {
      stream.next();
      return jsonString(stream, state);
    }
    if (stream.match(NUMBER)) return 'number';
    if (stream.match(/^(?:true|false)\b/)) return 'bool';
    if (stream.match(/^null\b/)) return 'null';
    if (stream.match(/^[{}[\]:,]/)) return 'punctuation';
    stream.next();
    return null;
  },
};

const xmlLanguage = StreamLanguage.define(xmlParser);
const jsonLanguage = StreamLanguage.define(jsonParser);

/** XML, for CodeMirror. */
export function xml(): StreamLanguage<XmlState> {
  return xmlLanguage;
}

/** JSON, for CodeMirror. */
export function json(): StreamLanguage<JsonState> {
  return jsonLanguage;
}
