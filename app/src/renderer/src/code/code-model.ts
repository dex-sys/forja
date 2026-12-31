import type { AnnotationKind, CodeAnnotation, NoteAnchor, UsagePlace } from '@shared/protocol';
import { codeNames } from '../ui/odd-chars';

/** A run of code and the classes that colour it. */
export interface CodeMark {
  readonly from: number;
  readonly to: number;
  readonly className: string;
}

/** Semantic classes (design system §2, "Sintaxis"): one per kind of symbol. */
const KIND_CLASS: Readonly<Record<AnnotationKind, string>> = {
  package: 'tok-package',
  class: 'tok-type',
  method: 'tok-method',
  field: 'tok-field',
  constant: 'tok-constant',
  local: 'tok-local',
};

/** A declaration is drawn heavier (`isDecl` in jadx's metadata). */
export const DECLARATION_CLASS = 'tok-decl';

/** jadx annotates these keywords (a constructor call, an anonymous class, a package-info): they stay keywords. */
const KEYWORDS: ReadonlySet<string> = new Set(['this', 'super', 'new', 'package']);

/**
 * The semantic colouring of the code, from jadx's annotations: a field is a field where it is
 * declared and wherever it is used, whatever the grammar thinks. Annotations of an unknown kind
 * (a newer engine) or out of bounds are left to the grammar.
 */
export function semanticMarks(code: string, annotations: readonly CodeAnnotation[]): CodeMark[] {
  const out: CodeMark[] = [];
  for (const [from, to, kind, , declaration] of annotations) {
    const base = (KIND_CLASS as Partial<Record<string, string>>)[kind];
    if (!base || from < 0 || to <= from || to > code.length) continue;
    if (KEYWORDS.has(code.slice(from, to))) continue;
    out.push({ from, to, className: declaration ? `${base} ${DECLARATION_CLASS}` : base });
  }
  return out;
}

/** jadx's warnings in the code, as block or line comments: `/* JADX WARN: … *\/`. */
const JADX_WARNING =
  /\/\*\s*JADX (?:WARN|WARNING|ERROR)\b[\s\S]*?\*\/|\/\/\s*JADX (?:WARN|WARNING|ERROR)\b[^\n]*/g;

/** Where jadx warns about its own output: worth seeing, so they get their own colour. */
export function jadxWarnings(code: string): CodeMark[] {
  return [...code.matchAll(JADX_WARNING)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    className: 'tok-jadx-warning',
  }));
}

/** `package a.b;` and `import a.b.C;` lines: the qualified name after the keyword. */
const HEADER_LINE =
  /^(?:package|import)[ \t]+(static[ \t]+)?([\p{L}\p{M}\p{N}_$]+(?:\.[\p{L}\p{M}\p{N}_$*]+)*)[ \t]*;/gmu;

/**
 * The package and import lines, coloured as the tree is: packages grey, classes in straw. jadx
 * only annotates the classes of the APK; this covers the rest (`android.content.Context`) and is
 * drawn beneath the annotations. A segment is a class if it is the last one or starts with a
 * capital (`Outer.Inner`); the last one of a static import is a member, left as it is.
 */
export function headerMarks(code: string): CodeMark[] {
  const out: CodeMark[] = [];
  for (const m of code.matchAll(HEADER_LINE)) {
    const isPackage = m[0].startsWith('package');
    const isStatic = m[1] !== undefined;
    const name = m[2] ?? '';
    const segments = name.split('.');
    let at = m.index + m[0].indexOf(name, isPackage ? 7 : 6);
    segments.forEach((segment, i) => {
      const last = i === segments.length - 1;
      const kind = isPackage
        ? 'tok-package'
        : last && isStatic
          ? null
          : segment === '*'
            ? null
            : last || /^\p{Lu}/u.test(segment)
              ? 'tok-type'
              : 'tok-package';
      if (kind) out.push({ from: at, to: at + segment.length, className: kind });
      at += segment.length + 1;
    });
  }
  return out;
}

/** Spaces per indentation level in jadx's output. */
export const INDENT_UNIT = 4;

/**
 * Indentation level of each line, for the guides. A blank line takes the lower level of the
 * lines around it, so the guides of a block run through its blank lines.
 */
export function indentLevels(code: string, unit = INDENT_UNIT): number[] {
  const levels = code.split('\n').map((line) => {
    if (line.trim() === '') return -1;
    let spaces = 0;
    while (line.charCodeAt(spaces) === 32) spaces++;
    return Math.floor(spaces / unit);
  });
  let previous = 0;
  for (let i = 0; i < levels.length; i++) {
    if ((levels[i] ?? 0) >= 0) {
      previous = levels[i] ?? 0;
      continue;
    }
    let end = i;
    while (end < levels.length && (levels[end] ?? 0) < 0) end++;
    const fill = Math.min(previous, levels[end] ?? 0);
    levels.fill(fill, i, end);
    i = end - 1;
  }
  return levels;
}

/** Where the class (or method, or field) `nodeId` is declared in the code, if it is. */
export function declarationOf(
  annotations: readonly CodeAnnotation[],
  nodeId: string,
): { readonly from: number; readonly to: number } | null {
  const found = annotations.find(([, , , id, declaration]) => declaration && id === nodeId);
  return found ? { from: found[0], to: found[1] } : null;
}

/**
 * The classes from the top-level one down to `classId`, by their names in the code (which may
 * be jadx's renames). An inner class id is its outer class id plus `$Inner`; a `$` that is part
 * of a name declares nothing and is skipped.
 */
export function classPath(
  code: string,
  annotations: readonly CodeAnnotation[],
  classId: string,
): string[] {
  const body = classId.endsWith(';') ? classId.slice(0, -1) : classId;
  const names: string[] = [];
  for (let at = body.indexOf('$'); ; at = body.indexOf('$', at + 1)) {
    const id = at < 0 ? classId : `${body.slice(0, at)};`;
    const decl = declarationOf(annotations, id);
    if (decl) names.push(writtenName(code, decl, id));
    if (at < 0) return names;
  }
}

/** The name of a class where the code declares it: a package-info does so on `package` (#201). */
export function writtenName(
  code: string,
  { from, to }: { readonly from: number; readonly to: number },
  classId: string,
): string {
  const name = code.slice(from, to);
  return name === 'package' ? classIdName(classId) : name;
}

/** The id that names `a` for good: a local's `nodeId` is its place in the code, its `renameId` not. */
export const symbolIdOf = (a: CodeAnnotation): string => a[5] ?? a[3];

/** Whether `id`, of a class or something of one, is of one of those top-level classes. */
export function isIn(id: string, tops: ReadonlySet<string>): boolean {
  const arrow = id.indexOf('->');
  const cls = arrow < 0 ? id : id.slice(0, arrow);
  if (tops.has(cls)) return true;
  for (let at = cls.indexOf('$'); at >= 0; at = cls.indexOf('$', at + 1)) {
    if (tops.has(`${cls.slice(0, at)};`)) return true;
  }
  return false;
}

/** What renaming at `a` renames (S3-01), and how the code writes it now. */
export interface RenameTarget {
  readonly node: string;
  readonly name: string;
  readonly kind: AnnotationKind;
}

/**
 * The symbol to rename at `a`, or null: a package, a keyword, or a local the engine cannot tie a
 * name to. A constructor is its class.
 */
export function renameTargetOf(code: string, a: CodeAnnotation): RenameTarget | null {
  const [from, to, kind, nodeId] = a;
  if (kind === 'package' || KEYWORDS.has(code.slice(from, to))) return null;
  if (kind === 'local') {
    return a[5] === undefined ? null : { node: a[5], name: code.slice(from, to), kind };
  }
  const constructed = /^(.*)-><(?:cl)?init>\(/.exec(nodeId)?.[1];
  if (constructed !== undefined) {
    const written = code.slice(from, to);
    const name = written.startsWith('<') ? classIdName(constructed) : written;
    return { node: constructed, name, kind: 'class' };
  }
  return { node: nodeId, name: nameOf(code, a), kind };
}

/** Code and its symbols, sorted by where they start. */
interface Annotated {
  readonly code: string;
  readonly annotations: readonly CodeAnnotation[];
}

/**
 * A place by the symbol it is in, after or before in its line, which finds it again in the code a rename changed
 * (S3-01, #196): counted from the end, so an added import changes nothing.
 */
export interface SymbolAnchor {
  readonly id: string;
  /** The times the symbol is written again after this one. */
  readonly after: number;
  /** Characters from the symbol's start, before it or in it (`inside`), else from its end. */
  readonly delta: number;
  readonly inside: boolean;
}

/**
 * The anchor of `pos`: the symbol it is in or after in its line, else the next one of that line,
 * as jadx says above a declaration what it was called; else the last one before; null with none.
 */
export function anchorOf({ code, annotations }: Annotated, pos: number): SymbolAnchor | null {
  let at = -1;
  for (let lo = 0, hi = annotations.length - 1; lo <= hi; ) {
    const mid = (lo + hi) >> 1;
    if ((annotations[mid]?.[0] ?? 0) <= pos) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  // A local without a rename id is named by its place, which in other code is another's.
  const nameless = (a: CodeAnnotation | undefined) => a?.[2] === 'local' && a[5] === undefined;
  let next = at + 1;
  while (nameless(annotations[at])) at--;
  while (nameless(annotations[next])) next++;
  const lineStart = pos === 0 ? 0 : code.lastIndexOf('\n', pos - 1) + 1;
  const lineEnd = code.indexOf('\n', pos);
  const following = annotations[next];
  if (
    (annotations[at]?.[1] ?? -1) < lineStart &&
    following &&
    (lineEnd < 0 || following[0] <= lineEnd)
  ) {
    at = next;
  }
  const mine = annotations[at];
  if (!mine) return null;
  const id = symbolIdOf(mine);
  let after = 0;
  for (let i = at + 1; i < annotations.length; i++) {
    const a = annotations[i];
    if (a && symbolIdOf(a) === id) after++;
  }
  const [from, to] = mine;
  const inside = pos <= to;
  return { id, after, delta: pos - (inside ? from : to), inside };
}

/** Where an anchor is in `next`, or null if its symbol is not there any more. */
export function anchoredIn(next: Annotated, anchor: SymbolAnchor): number | null {
  const same = next.annotations.filter((a) => symbolIdOf(a) === anchor.id);
  const found = same[same.length - 1 - anchor.after];
  if (!found) return null;
  const [from, to] = found;
  const pos = anchor.inside ? from + Math.min(anchor.delta, to - from) : to + anchor.delta;
  return Math.max(0, Math.min(pos, next.code.length));
}

/**
 * Where the caret at `pos` of the old code goes in the new one (S3-01): by its symbol, else the
 * same line and column.
 */
export function carry(old: Annotated, next: Annotated, pos: number): number {
  const anchor = anchorOf(old, pos);
  const found = anchor && anchoredIn(next, anchor);
  if (found !== null) return found;
  let line = 1;
  let start = 0;
  for (let i = old.code.indexOf('\n'); i >= 0 && i < pos; i = old.code.indexOf('\n', i + 1)) {
    line++;
    start = i + 1;
  }
  return offsetOf(next.code, { line, column: pos - start + 1 });
}

/**
 * The symbol at `pos`, if any: the annotation whose name holds it, its end included, so the caret
 * just after a name still counts. `annotations` are sorted by their start (the engine's order).
 */
export function annotationAt(
  annotations: readonly CodeAnnotation[],
  pos: number,
): CodeAnnotation | null {
  // The last annotation starting at or before pos.
  let lo = 0;
  let hi = annotations.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((annotations[mid]?.[0] ?? 0) <= pos) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  // A name ending at pos and another starting there (`a.b`, never `ab`): the one starting wins,
  // so the caret at the start of a name goes to that name.
  for (let i = found; i >= 0 && i >= found - 1; i--) {
    const a = annotations[i];
    if (a && a[0] <= pos && pos <= a[1]) return a;
  }
  return null;
}

/** Where a symbol leads: its declaration, in this code or in the class that holds it. */
export interface Definition {
  /** The symbol's id: a class, a member (`Lcom/a/B;->run()V`) or a local of this code. */
  readonly nodeId: string;
  /** The class to open for it; null for a local, declared in the code on screen. */
  readonly classId: string | null;
  /** The symbol's name as written here, for messages. */
  readonly name: string;
}

/**
 * Where going to the definition of `a` leads, or null: a declaration is already there, and a
 * package is not in the code (the tree shows it).
 */
export function definitionOf(code: string, a: CodeAnnotation): Definition | null {
  const [from, to, kind, nodeId, declaration] = a;
  if (declaration || kind === 'package' || KEYWORDS.has(code.slice(from, to))) return null;
  const name = nameOf(code, a);
  if (kind === 'local') return { nodeId, classId: null, name };
  const arrow = nodeId.indexOf('->');
  return { nodeId, classId: arrow < 0 ? nodeId : nodeId.slice(0, arrow), name };
}

/**
 * The name a symbol goes by: as written, but for a class named with its package (in the
 * Manifest, S2-10: `com.a.Main`, `.Main`), its simple name.
 */
function nameOf(code: string, [from, to, kind, nodeId]: CodeAnnotation): string {
  const name = code.slice(from, to);
  return kind === 'class' && (name.includes('.') || name === 'package') ? classIdName(nodeId) : name;
}

/** A class's simple name from its id: `Lcom/a/Outer$Inner;` → `Outer$Inner`. */
export function classIdName(classId: string): string {
  const body = classId.endsWith(';') ? classId.slice(0, -1) : classId;
  return body.slice(body.lastIndexOf('/') + 1).replace(/^L/, '');
}

/** Where the code jumps to when it opens: a definition's declaration, or a usage (S2-04). */
/**
 * How the code was scrolled (S2-03): the first position of the line at the top of the view, and
 * where that line started, in pixels from the view's top (less than none if it is cut off there).
 */
export interface ScrollSpot {
  readonly line: number;
  readonly offset: number;
  /** How far the code was scrolled to the right, in pixels (#196). */
  readonly left?: number;
}

/** The two views of a class (S2-09, RF-30): jadx's Java, or the smali of its dex. */
export type CodeViewKind = 'java' | 'smali';

/** A place in the code: the caret, and the scroll to give back if the user had been there. */
export interface CodeSpot {
  readonly at: number;
  readonly scroll?: ScrollSpot;
  /** The view `at` is in (S2-09): an offset means nothing in the other one. Java if absent. */
  readonly view?: CodeViewKind;
  /** What a search saw at `at` (S2-07): the code shown may differ, see resolvePlace. */
  readonly expect?: ExpectedPlace;
  /** `at` as a line and a column, as the project file keeps it (S3-02). */
  readonly position?: Position;
  /** The first line in sight, from 1, as the project file keeps it (S3-03). */
  readonly top?: number;
  /** What `at` and the first line in sight are by, for code that a rename changes (#196). */
  readonly anchor?: SymbolAnchor;
  readonly topAnchor?: SymbolAnchor;
  /**
   * Of other code than the one shown now, or read from the project file: the anchors say where,
   * else `position` and `top`, and `at` and `scroll.line` nothing.
   */
  readonly restored?: boolean;
  /**
   * The note or bookmark whose line this is, until its code is seen: `at` is of the code there was
   * when it was gone to, and a rename may have moved it since (#212).
   */
  readonly mark?: NoteAnchor;
}

/** Both from 1. */
export interface Position {
  readonly line: number;
  readonly column: number;
}

/**
 * A place kept in Java whose code is another now (S3-01): found by its symbol, else by its line
 * and column, as one read from the project file. That of a note or a bookmark whose code was never
 * seen, by asking for its line again (#212).
 */
export function staleSpot(target: CodeTarget): CodeTarget {
  if (!('at' in target) || (target.view ?? 'java') !== 'java') return target;
  if (!target.position && !target.mark) return target;
  return { ...target, restored: true };
}

/** The offset of a position in `code`, kept inside it: the code may have changed since. */
export function offsetOf(code: string, { line, column }: Position): number {
  let from = 0;
  for (let n = 1; n < line; n++) {
    const next = code.indexOf('\n', from);
    if (next < 0) break;
    from = next + 1;
  }
  const end = code.indexOf('\n', from);
  return Math.min(from + column - 1, end < 0 ? code.length : end);
}

/** Where to show a place: the caret, the scroll, and the column the caret had with that scroll. */
export interface RevealedSpot {
  readonly from: number;
  readonly scroll?: ScrollSpot | undefined;
  readonly column?: number | undefined;
}

/**
 * How far to the right to scroll once the caret has gone from `was` to `now`, all in pixels: as far
 * as before, but a caret that was in sight stays there (#196).
 */
export function scrollLeftFor(left: number, was: number, now: number, width: number): number {
  if (was === now || was < left || was > left + width) return left;
  return Math.max(0, now - width, Math.min(left, now));
}

/** Where to show a place in the code; a search's is looked for again (S2-07). */
export function revealSpot(
  doc: Annotated,
  spot: CodeSpot,
): RevealedSpot {
  const { code } = doc;
  const column = spot.position?.column;
  const anchored = (anchor: SymbolAnchor | undefined) =>
    spot.restored && anchor ? anchoredIn(doc, anchor) : null;
  const at =
    anchored(spot.anchor) ??
    (spot.restored && spot.position ? offsetOf(code, spot.position) : spot.at);
  const from = spot.expect ? resolvePlace(code, at, spot.expect) : at;
  if (!spot.restored || spot.top === undefined) return { from, scroll: spot.scroll, column };
  const top = anchored(spot.topAnchor);
  const line =
    top === null
      ? offsetOf(code, { line: spot.top, column: 1 })
      : code.lastIndexOf('\n', top - 1) + 1;
  return { from, scroll: { offset: 0, ...spot.scroll, line }, column };
}

/** A line as a search saw it (UsagePlace): its text without indentation and the match in it. */
export interface ExpectedPlace {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

/**
 * Where a search's match is in `code`. Decompiling a class again can move or merge its
 * declarations (about one class in ten), so the offset is only trusted if the same line is still
 * there; else the nearest line with that text, else the nearest occurrence of the match, else the
 * offset itself, kept inside the code.
 */
export function resolvePlace(code: string, at: number, expect: ExpectedPlace): number {
  const { text, from } = expect;
  const match = text.slice(from, expect.to);
  const clamped = Math.max(0, Math.min(at, code.length));
  if (match === '') return clamped;
  // A line the engine cut around the match is only part of its line.
  const cut = text.length >= MAX_PLACE_TEXT;
  const isLine = (start: number) => {
    if (cut) return true;
    for (let i = start - 1; i >= 0 && code[i] !== '\n'; i--) if (!/\s/.test(code.charAt(i))) return false;
    for (let i = start + text.length; i < code.length && code[i] !== '\n'; i++) {
      if (!/\s/.test(code.charAt(i))) return false;
    }
    return true;
  };
  if (code.startsWith(match, at) && code.startsWith(text, at - from) && isLine(at - from)) return at;
  const lines: number[] = [];
  for (let i = code.indexOf(text); i >= 0; i = code.indexOf(text, i + 1)) {
    if (isLine(i)) lines.push(i + from);
  }
  const found =
    lines.length > 0
      ? lines
      : [code.indexOf(match, clamped), code.lastIndexOf(match, clamped)].filter((i) => i >= 0);
  const nearer = (best: number, pos: number) => (Math.abs(pos - at) < Math.abs(best - at) ? pos : best);
  return found.length > 0 ? found.reduce(nearer) : clamped;
}

export type CodeTarget = Definition | CodeSpot;

/** The view a target needs: a spot, its own; a definition is in both (null). */
export function viewOfTarget(target: CodeTarget | null): CodeViewKind | null {
  return target && 'at' in target ? (target.view ?? 'java') : null;
}

/** A symbol to find the usages of (S2-04). */
export interface UsageTarget {
  readonly nodeId: string;
  /** Its name as written where the search started. */
  readonly name: string;
  readonly kind: AnnotationKind;
}

/**
 * What finding the usages of `a` searches for, or null: a package is not used in the code (the
 * tree shows it), and `this`, `super` and `new` are keywords. A declaration counts: its usages
 * are the point.
 */
export function usageTargetOf(code: string, a: CodeAnnotation): UsageTarget | null {
  const [from, to, kind] = a;
  if (kind === 'package' || KEYWORDS.has(code.slice(from, to))) return null;
  return { nodeId: symbolIdOf(a), name: nameOf(code, a), kind };
}

/** A value to trace (S3-16), as `trace/start` takes it, and its name for the tab. */
export interface TraceSymbol {
  /** Absent for a call with no annotation. */
  readonly nodeId?: string;
  /** Where its annotation, or the call's name, starts. */
  readonly start: number;
  readonly name: string;
}

/**
 * Whether there is a value to trace at `a` (S3-16): a local, a field, or what a call returns.
 * Only in Java: smali has no annotations for its registers.
 */
export function canTrace(a: CodeAnnotation | null, view: string): boolean {
  if (view !== 'java' || !a) return false;
  const [, , kind, nodeId, declaration] = a;
  if (kind === 'local' || kind === 'field' || kind === 'constant') return true;
  return kind === 'method' && !declaration && !nodeId.endsWith(')V');
}

/** Words that may stand before a "(" and are not a call. */
const NOT_CALLS: ReadonlySet<string> = new Set(
  (
    'abstract assert boolean break byte case catch char class const continue default do double ' +
    'else enum extends final finally float for goto if implements import instanceof int ' +
    'interface long native new package private protected public return short static strictfp ' +
    'super switch synchronized this throw throws transient try void volatile while'
  ).split(' '),
);

/** Comments and literals first, so nothing is looked for inside them; then words. */
const JAVA_TOKENS =
  /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|[\w$\u0080-\uffff]+/g;

/** `new a.b.` before a name: what follows is a constructor. */
const AFTER_NEW = /(?:^|[^\w$])new\s+(?:[\w$\u0080-\uffff]+\s*\.\s*)*$/;

/**
 * The call of a method the code does not annotate (one outside the APK, `getDeviceId()`) whose
 * name holds `pos`, its end included: an identifier with a "(" right after it, that is not a
 * keyword, not a constructor or an annotation, and not inside a comment or a literal.
 */
export function externalCallAt(
  code: string,
  pos: number,
): { readonly start: number; readonly end: number; readonly name: string } | null {
  for (const { 0: name, index: start } of code.matchAll(JAVA_TOKENS)) {
    const end = start + name.length;
    if (start > pos) return null;
    if (pos > end || code[end] !== '(') continue;
    if (/^["'/\d]/.test(name) || NOT_CALLS.has(name) || code[start - 1] === '@') return null;
    const line = code.slice(startOfLine(code, start), start);
    return AFTER_NEW.test(line) ? null : { start, end, name };
  }
  return null;
}

/** `new a.B(` and `new a.B<C>(`: with the class's name, and what comes before it. */
const CONSTRUCTION =
  /(?<![\w$.\u0080-\uffff])(new\s+(?:[\w$\u0080-\uffff]+\.)*)([\w$\u0080-\uffff]+)(?:<[^;(){}]{0,2000}>)?\(/g;

/** `a.B::new`, a constructor named without calling it. */
const CONSTRUCTOR_REFERENCE =
  /(?<![\w$.\u0080-\uffff])((?:[\w$\u0080-\uffff]+\.)*)([\w$\u0080-\uffff]+)::new(?![\w$\u0080-\uffff])/g;

/**
 * The `new Name(…)` or `Name::new` whose class is at `pos`, its package and outer classes included: a
 * constructor, whether the class is of the APK or not. Not in a comment or a literal. `word` is where
 * all of it starts: the `new`, or the name.
 */
export function constructionAt(
  code: string,
  pos: number,
): { readonly word: number; readonly start: number; readonly end: number; readonly name: string } | null {
  const from = startOfLine(code, pos);
  const to = code.indexOf('\n', pos);
  const line = code.slice(from, to < 0 ? undefined : to);
  for (const found of [...line.matchAll(CONSTRUCTION), ...line.matchAll(CONSTRUCTOR_REFERENCE)]) {
    const [, before = '', name = ''] = found;
    const word = from + found.index;
    const start = word + before.length;
    const end = start + name.length;
    if (word > pos || pos > end || pos < word + (/^new\s+/.exec(before)?.[0].length ?? 0)) {
      continue;
    }
    for (const { 0: token, index } of code.matchAll(JAVA_TOKENS)) {
      if (index > word) return null; // inside the comment or literal before
      if (index === word) return /^["'/]/.test(token) ? null : { word, start, end, name };
    }
  }
  return null;
}

/**
 * `invoke-virtual {v0, p1}, Ljava/lang/String;->concat(`: what a smali line calls. A name with spaces
 * is between backticks.
 */
const SMALI_CALL = /^\s*invoke-\S+ \{[^}]*\}, (?:`[^`]*`|[^\s"`])+?->(?:`([^`]+)`|([^\s("`]+))\(/;

/** The same in smali: the name in an `invoke` line, where the code does not annotate it. */
export function externalSmaliCallAt(
  code: string,
  pos: number,
): { readonly start: number; readonly end: number; readonly name: string } | null {
  const from = startOfLine(code, pos);
  const to = code.indexOf('\n', pos);
  const found = SMALI_CALL.exec(code.slice(from, to < 0 ? undefined : to));
  const quoted = found?.[1];
  const name = quoted ?? found?.[2];
  if (!found || name === undefined) return null;
  const end = from + found[0].length - (quoted === undefined ? 1 : 2);
  const start = end - name.length;
  return pos >= start && pos <= end ? { start, end, name } : null;
}

/** The value to trace at `pos`: `a`'s, or, where the code has no annotation, an external call's. */
export function traceSymbolOf(
  code: string,
  a: CodeAnnotation | null,
  view: string,
  pos: number,
): TraceSymbol | null {
  if (!a) {
    const call = view === 'java' ? externalCallAt(code, pos) : null;
    return call && { start: call.start, name: call.name };
  }
  if (!canTrace(a, view)) return null;
  const [start, end, , nodeId] = a;
  return { nodeId, start, name: code.slice(start, end) };
}

/** A method to show the flow graph of (S2-17). */
export interface MethodSymbol {
  readonly nodeId: string;
  /** Its name and its class's, as the code writes them: from the APK. */
  readonly name: string;
  readonly owner: string;
  /** The place asked about is in its own code, and not in a call to it. */
  readonly inside: boolean;
}

/** A line of a Java class that declares a class: not one that only opens an anonymous one. */
const CLASS_HEADER = /(?:^|\s)(?:class|interface|@interface|enum|record)\s/;

/**
 * Where the line of `pos` starts. At 0 there is nothing before to look at: lastIndexOf() takes a
 * negative place for the first one, and in a text that starts with a line break, as jadx writes a
 * package-info, a walk up the lines would stay on the second for ever.
 */
function startOfLine(code: string, pos: number): number {
  return pos <= 0 ? 0 : code.lastIndexOf('\n', pos - 1) + 1;
}

/**
 * The first declaration `pick` takes on the caret's line of jadx's Java or on a line above that is
 * around it: indented less than all those seen. `pick` gets the declarations of the line and the
 * line without its indentation, and says null to stop.
 */
function aroundJava(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
  pick: (list: readonly CodeAnnotation[], line: string) => CodeAnnotation | null | undefined,
): CodeAnnotation | null {
  const decls = declarationsByLine(code, annotations);
  let start = startOfLine(code, pos);
  // Lines indented this much or more are beside the caret's, not around it.
  let limit = Infinity;
  for (let caretLine = true; ; caretLine = false) {
    let at = start;
    while (code.charCodeAt(at) === 32) at++;
    const spaces = at - start;
    const first = code.charAt(at);
    const blank = first === '\n' || first === '';
    if (!blank && (caretLine || spaces < limit)) {
      const end = code.indexOf('\n', at);
      const line = code.slice(at, end < 0 ? code.length : end);
      const found = pick(decls.get(start) ?? [], line);
      if (found !== undefined) return found;
      // A closing brace is inside what it closes, whose header is at its own depth.
      limit = caretLine && first === '}' ? spaces + 1 : spaces;
    }
    if (start === 0) return null;
    start = startOfLine(code, start - 1);
  }
}

/** The class declared on a line that is a class's header. */
const classOnHeader = (list: readonly CodeAnnotation[], line: string) =>
  CLASS_HEADER.test(line) ? list.find((a) => a[2] === 'class') : undefined;

/** The method declaration whose body holds `pos` in jadx's Java, up to the class around it. */
function methodBodyJava(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
): CodeAnnotation | null {
  return aroundJava(code, annotations, pos, (list, line) => {
    const method = list.find((a) => a[2] === 'method');
    return method ?? (classOnHeader(list, line) ? null : undefined);
  });
}

/** The `.class` declaration of the smali `pos` is in. */
function classOfSmali(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
): CodeAnnotation | null {
  const decls = declarationsByLine(code, annotations);
  for (let start = startOfLine(code, pos); ; ) {
    if (code.startsWith('.class', start)) {
      const found = decls.get(start)?.find((a) => a[2] === 'class');
      if (found) return found;
    }
    if (start === 0) return null;
    start = startOfLine(code, start - 1);
  }
}

/**
 * The method a flow graph is shown of (S2-17): the one named at `pos`, or else the one whose body
 * `pos` is in. Null elsewhere: fields, class headers, a static initialiser of the Java (it has no
 * name to choose), and text files.
 */
export function methodAt(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
  view: string,
): MethodSymbol | null {
  if (view !== 'java' && view !== 'smali') return null;
  const named = annotationAt(annotations, pos);
  let found = named?.[2] === 'method' ? named : null;
  if (!found && view === 'java') found = methodBodyJava(code, annotations, pos);
  if (!found && view === 'smali') {
    const around = enclosingSmali(code, annotations, pos);
    found = around?.[2] === 'method' ? around : null;
  }
  if (!found) return null;
  const [from, to, , nodeId] = found;
  const arrow = nodeId.indexOf('->');
  if (arrow < 0) return null;
  const classId = nodeId.slice(0, arrow);
  const declared = view === 'java' ? declarationOf(annotations, classId) : null;
  const owner = declared ? code.slice(declared.from, declared.to) : classIdName(classId);
  let name = code.slice(from, to);
  // `this(…)` and `super(…)` are calls of a constructor, named by its class.
  if (KEYWORDS.has(name)) name = classIdName(classId);
  return { nodeId, name, owner, inside: found !== named || found[4] };
}

/** A class to show the calls of (S2-18). */
export interface ClassSymbol {
  readonly classId: string;
  /** As the code writes it: from the APK. */
  readonly name: string;
  /** The id of its method the caret or pointer is in, to start there. */
  readonly method: string | null;
}

/**
 * The class a calls graph is shown of (S2-18): the one named at `pos` (a `new` names it too), or
 * else the innermost one `pos` is in; out of all of them, as when a class was just opened, the one
 * of the file. Only a class around has a method to start in: asked of a
 * name, the graph is of that class and not of where the name is.
 */
export function classAt(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
  view: string,
): ClassSymbol | null {
  if (view !== 'java' && view !== 'smali') return null;
  const named = annotationAt(annotations, pos);
  if (named) {
    const [from, to, kind, nodeId, declaration] = named;
    if (kind === 'class') return { classId: nodeId, name: nameOf(code, named), method: null };
    const made = nodeId.indexOf('-><init>(');
    const written = code.slice(from, to);
    if (kind === 'method' && !declaration && made >= 0 && !KEYWORDS.has(written)) {
      return { classId: nodeId.slice(0, made), name: written, method: null };
    }
  }
  const around =
    view === 'java'
      ? // Any class declared on a line around: an anonymous one has no `class` header.
        aroundJava(code, annotations, pos, (list) => list.find((a) => a[2] === 'class'))
      : classOfSmali(code, annotations, pos);
  if (!around) {
    const top = annotations.find(([, , kind, , declaration]) => kind === 'class' && declaration);
    return top ? { classId: top[3], name: nameOf(code, top), method: null } : null;
  }
  const classId = around[3];
  const method = methodAt(code, annotations, pos, view)?.nodeId;
  return {
    classId,
    name: view === 'java' ? nameOf(code, around) : classIdName(classId),
    method: method?.startsWith(`${classId}->`) ? method : null,
  };
}

/** A line is cut around the name past this many characters (as the engine does). */
const MAX_PLACE_TEXT = 240;

/**
 * Where `nodeId` is named in `code`, declarations left out, like the engine's node/usagesIn: for
 * a local, which lives in the code on screen and is searched there.
 */
export function placesOf(
  code: string,
  annotations: readonly CodeAnnotation[],
  nodeId: string,
): UsagePlace[] {
  const out: UsagePlace[] = [];
  // From the whole code, as the engine does: a line alone does not say it is in a comment.
  const odd = codeNames(code, 'java');
  let line = 1;
  let counted = 0;
  for (const a of annotations) {
    const [start, end, , , declaration] = a;
    if (declaration || symbolIdOf(a) !== nodeId) continue;
    for (let i = code.indexOf('\n', counted); i >= 0 && i < start; i = code.indexOf('\n', i + 1)) {
      line++;
      counted = i + 1;
    }
    const lineStart = startOfLine(code, start);
    const nl = code.indexOf('\n', end);
    let from = lineStart;
    while (from < start && /\s/.test(code.charAt(from))) from++;
    let to = nl < 0 ? code.length : nl;
    while (to > end && /\s/.test(code.charAt(to - 1))) to--;
    if (to - from > MAX_PLACE_TEXT) {
      from = Math.max(from, start - Math.floor((MAX_PLACE_TEXT - (end - start)) / 3));
      to = Math.min(to, from + Math.max(MAX_PLACE_TEXT, end - from));
    }
    const oddNames = odd
      .filter(([a, b]) => b > from && a < to)
      .map(([a, b]) => ({ start: Math.max(a, from) - from, end: Math.min(b, to) - from }));
    out.push({
      start,
      end,
      line,
      text: code.slice(from, to),
      from: start - from,
      to: end - from,
      ...(oddNames.length > 0 && { oddNames }),
    });
  }
  return out;
}

/** What a class, method or field declaration is: what the views have in common (S2-09). */
const MEMBER_KINDS: ReadonlySet<string> = new Set(['class', 'method', 'field', 'constant']);

/** The class, method and field declarations of the code, by the start of their line. */
function declarationsByLine(
  code: string,
  annotations: readonly CodeAnnotation[],
): Map<number, CodeAnnotation[]> {
  const byLine = new Map<number, CodeAnnotation[]>();
  for (const a of annotations) {
    if (!a[4] || !MEMBER_KINDS.has(a[2])) continue;
    const line = startOfLine(code, a[0]);
    const list = byLine.get(line);
    if (list) list.push(a);
    else byLine.set(line, [a]);
  }
  return byLine;
}

/** The declaration on a line nearest `pos` from the left, or else its first. */
function onLine(list: readonly CodeAnnotation[], pos: number): CodeAnnotation | null {
  return list.filter((a) => a[0] <= pos).at(-1) ?? list[0] ?? null;
}

/**
 * The innermost class, method or field whose declaration holds `pos` in jadx's Java (S2-09): the
 * one declared on its line, or the nearest one above whose body it is in. jadx indents every
 * body one level deeper than its declaration and closes it on a line of its own, at the
 * declaration's level; that closing line counts as inside. Null outside any (the imports).
 */
export function enclosingJava(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
): CodeAnnotation | null {
  const decls = declarationsByLine(code, annotations);
  let start = startOfLine(code, pos);
  const here = decls.get(start);
  if (here) return onLine(here, pos);
  const indent = (from: number) => {
    let i = from;
    while (code.charCodeAt(i) === 32) i++;
    return { spaces: i - from, text: code.charAt(i) };
  };
  // Declarations at this many spaces or more cannot hold the caret.
  const first = indent(start);
  let limit = first.text === '\n' || first.text === '' ? Infinity : first.spaces;
  if (first.text === '}') limit++;
  while (start > 0) {
    start = startOfLine(code, start - 1);
    const line = indent(start);
    if (line.text === '\n' || line.text === '') continue; // blank
    const list = line.spaces < limit ? decls.get(start) : undefined;
    if (list) return onLine(list, Infinity);
    limit = Math.min(limit, line.spaces);
  }
  return null;
}

/**
 * The method, field or class whose declaration holds `pos` in smali (S2-09): the `.method` above
 * it, unless its `.end method` comes first; the `.field` of its own line; else the `.class`
 * whose block it is in. Null before the first class.
 */
export function enclosingSmali(
  code: string,
  annotations: readonly CodeAnnotation[],
  pos: number,
): CodeAnnotation | null {
  const decls = declarationsByLine(code, annotations);
  let start = startOfLine(code, pos);
  let outside = false;
  for (let caretLine = true; ; caretLine = false) {
    let at = start;
    while (code.charCodeAt(at) === 32) at++;
    const declared = decls.get(start);
    if (code.startsWith('.class', at) && declared) return onLine(declared, Infinity);
    if (code.startsWith('.end method', at) && !caretLine) outside = true;
    else if (code.startsWith('.method', at) && !outside && declared) return onLine(declared, Infinity);
    else if (code.startsWith('.field', at) && caretLine && declared) return onLine(declared, Infinity);
    if (start === 0) return null;
    start = startOfLine(code, start - 1);
  }
}

/** The member or class `a` declares, as somewhere to go in the other view (S2-09). */
export function definitionOfDeclaration(code: string, a: CodeAnnotation): Definition {
  const [from, to, , nodeId] = a;
  const arrow = nodeId.indexOf('->');
  return {
    nodeId,
    classId: arrow < 0 ? nodeId : nodeId.slice(0, arrow),
    name: code.slice(from, to),
  };
}

/**
 * The classes from the top-level one down to `classId` in smali (S2-09), named by their part of
 * the id (smali names them by their descriptors): `Lcom/a/Outer$Inner;` → Outer, Inner. As in
 * classPath, a `$` that declares no class is part of a name.
 */
export function smaliClassPath(annotations: readonly CodeAnnotation[], classId: string): string[] {
  const body = classId.endsWith(';') ? classId.slice(0, -1) : classId;
  let from = Math.max(body.lastIndexOf('/') + 1, body.startsWith('L') ? 1 : 0);
  const names: string[] = [];
  for (let at = body.indexOf('$', from); ; at = body.indexOf('$', at + 1)) {
    const end = at < 0 ? body.length : at;
    const id = at < 0 ? classId : `${body.slice(0, at)};`;
    if (declarationOf(annotations, id)) {
      names.push(body.slice(from, end));
      from = end + 1;
    }
    if (at < 0) return names;
  }
}

/**
 * The classes whose code this is (S2-01): the top-level class `classId` and the classes declared
 * in its Java. The smali also holds classes jadx only moves in (synthetic lambdas, top-level in
 * the dex), so in smali it is the top-level class alone (S2-09).
 */
export function declaredClasses(
  view: CodeViewKind,
  classId: string,
  annotations: readonly CodeAnnotation[],
): string[] {
  if (view === 'smali') return [classId];
  return annotations
    .filter(([, , kind, , declaration]) => kind === 'class' && declaration)
    .map(([, , , id]) => id);
}
