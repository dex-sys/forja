import { StreamLanguage, type StreamParser, type StringStream } from '@codemirror/language';

/**
 * Forja's own smali grammar (S2-09, RF-30), for what the engine does not annotate: directives,
 * opcodes, registers, labels, literals and the classes and members outside the APK. The styles
 * are Lezer tag names; the editor maps them to the design system's tokens:
 *
 * - `meta`: directives (`.method`, `.end method`, `.line`), as Java's annotations;
 * - `keyword`: opcodes (`invoke-virtual`), and primitive types (`I`, `[B`), as in Java;
 * - `modifier`: access flags (`public`, `synthetic`, `constructor`), as Java's;
 * - `typeName`: class descriptors (`Ljava/lang/String;`);
 * - `variableName.function` and `propertyName`: methods and fields after `->`;
 * - `variableName`: registers (`v0`, `p1`), as locals and parameters;
 * - `labelName`: labels (`:cond_0`), coloured as constants;
 * - `number`, `string`, `lineComment`, `punctuation`, `bool`.
 */
export interface SmaliState {
  /** Reading a signature: 1 in its arguments, 2 when one type is left (a return or a field's). */
  sig: 0 | 1 | 2;
  /** Just after `->`: a member's name comes. */
  member: boolean;
}

const FLAGS: ReadonlySet<string> = new Set([
  'public',
  'private',
  'protected',
  'static',
  'final',
  'synchronized',
  'volatile',
  'bridge',
  'transient',
  'varargs',
  'native',
  'interface',
  'abstract',
  'strictfp',
  'synthetic',
  'annotation',
  'enum',
  'constructor',
  'declared-synchronized',
  // Annotation visibilities.
  'build',
  'runtime',
  'system',
]);

/** A part of its name with spaces is between backticks. */
const CLASS_DESCRIPTOR = /^\[*L(?:`[^`]*`|[^\s;:()[\]{},"'#`])+;/;
const PRIMITIVE = /^\[*[ZBSCIJFDV]/;
const DIRECTIVE = /^\.(?:end|restart)[ \t]+[a-z-]+|^\.[a-z][a-z-]*/;
/** The first word of an instruction; not an annotation's element (`value = {`). */
const OPCODE = /^[a-z][a-z0-9-]*(?:\/[a-z0-9-]+)*(?![\w/-])(?!\s*=)/;
const REGISTER = /^[vp]\d+\b/;
const NUMBER = /^-?(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)[LlSsTtFfDd]?\b/;
const LABEL = /^:[\p{L}\p{M}\p{N}_$-]+/u;
/** A name: anything up to what ends one (`<init>`, `access$000`, Kotlin's `-$$Nest$m`). */
const NAME = /^(?:`[^`]*`|[^\s(),:;{}"'#=[\]`]+)/;

/** Only spaces before the stream's position on its line. */
function lineStart(stream: StringStream): boolean {
  return /^\s*$/.test(stream.string.slice(0, stream.pos));
}

function literal(stream: StringStream, quote: string): string {
  stream.next();
  let escaped = false;
  for (let ch = stream.next(); ch !== undefined; ch = stream.next()) {
    if (ch === quote && !escaped) break;
    escaped = !escaped && ch === '\\';
  }
  return 'string';
}

/** One type of a signature: a class or a primitive (arrays of either). */
function type(stream: StringStream): string | null {
  if (stream.match(CLASS_DESCRIPTOR)) return 'typeName';
  if (stream.match(PRIMITIVE)) return 'keyword';
  return null;
}

export const smaliParser: StreamParser<SmaliState> = {
  name: 'smali',
  startState: () => ({ sig: 0, member: false }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (stream.sol()) {
      state.sig = 0;
      state.member = false;
    }
    if (stream.eatSpace()) return null;
    const ch = stream.peek() ?? '';

    if (state.sig !== 0) {
      if (ch === ')' && state.sig === 1) {
        stream.next();
        state.sig = 2;
        return 'punctuation';
      }
      const style = type(stream);
      if (style) {
        if (state.sig === 2) state.sig = 0;
        return style;
      }
      state.sig = 0;
    }

    if (ch === '#') {
      stream.skipToEnd();
      return 'lineComment';
    }
    if (ch === '"' || ch === "'") return literal(stream, ch);

    if (state.member) {
      state.member = false;
      if (stream.match(NAME)) {
        if (stream.peek() === '(') return 'variableName.function';
        if (stream.peek() === ':') return 'propertyName';
        return null;
      }
    }
    if (stream.match('->')) {
      const next = stream.peek();
      state.member = next !== undefined && !/\s/.test(next);
      return 'punctuation';
    }
    if (ch === '(') {
      stream.next();
      state.sig = 1;
      return 'punctuation';
    }
    if (ch === ':') {
      // `:cond_0` starts a word; `name:I` is a field's type.
      const before = stream.string.charAt(stream.pos - 1);
      if ((stream.pos === 0 || /[\s{,]/.test(before)) && stream.match(LABEL)) return 'labelName';
      stream.next();
      state.sig = 2;
      return 'punctuation';
    }
    if (ch === '.' && lineStart(stream) && stream.match(DIRECTIVE)) return 'meta';

    if (stream.match(CLASS_DESCRIPTOR)) return 'typeName';
    if (stream.match(REGISTER)) return 'variableName';
    if (stream.match(NUMBER)) return 'number';
    if (stream.match(/^\[+[ZBSCIJFDV](?![\w$])/)) return 'keyword';
    if (stream.match(/^[[\]{}(),=]|^\.\./)) return 'punctuation';

    if (lineStart(stream) && stream.match(OPCODE)) return 'keyword';
    const name = stream.match(NAME);
    if (name && typeof name === 'object') {
      const word = name[0];
      if (stream.peek() === '(') return 'variableName.function';
      if (stream.peek() === ':') return 'propertyName';
      if (FLAGS.has(word)) return 'modifier';
      if (word === 'true' || word === 'false') return 'bool';
      if (word === 'null') return 'null';
      return null;
    }
    stream.next();
    return null;
  },
};

const language = StreamLanguage.define(smaliParser);

/** Smali, for CodeMirror. */
export function smali(): StreamLanguage<SmaliState> {
  return language;
}
