import { defaultKeymap } from '@codemirror/commands';
import { javaLanguage } from '@codemirror/lang-java';
import { Language, syntaxHighlighting } from '@codemirror/language';
import { searchKeymap } from '@codemirror/search';
import { EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { tags as t, tagHighlighter } from '@lezer/highlight';
import type { CodeAnnotation, NodeDescription } from '@shared/protocol';
import { matchAt, matchesIn, NO_MATCHES, type Matches } from './find';
import { grammar, smaliGrammar } from './grammar';
import { KeptParser } from './kept-parser';
import { json, xml } from './markup-language';
import { smali } from './smali-language';
import {
  annotationAt,
  definitionOf,
  headerMarks,
  indentLevels,
  INDENT_UNIT,
  jadxWarnings,
  semanticMarks,
  type CodeMark,
  type CodeViewKind,
  type Definition,
  type UsageTarget,
  usageTargetOf,
  renameTargetOf,
  constructionAt,
  externalCallAt,
  externalSmaliCallAt,
  type TraceSymbol,
  traceSymbolOf,
  methodAt,
  type MethodSymbol,
  classAt,
  type ClassSymbol,
  type ScrollSpot,
} from './code-model';
import { bookmarkGutter, noteMarks, type PlacedNote } from './code-marks';
import { oddMarks } from './odd-marks';
import { symbolTip } from './symbol-tip';
import { matches } from '../shortcuts/shortcuts';
import { EDITOR_SPECIALS } from '../ui/odd-chars';
import { strings } from '../strings';

/** Deepest indentation level with its own guide class; deeper lines draw this many. */
export const MAX_GUIDES = 24;

/**
 * What only the APK's text files have (S2-10): elements as types, attributes as fields, the XML
 * declaration as an annotation, references to resources (`@string/app`) as constants.
 */
const markupGrammar = tagHighlighter([
  { tag: t.tagName, class: 'tok-type' },
  { tag: [t.attributeName, t.propertyName], class: 'tok-field' },
  { tag: t.attributeValue, class: 'tok-string' },
  { tag: t.atom, class: 'tok-constant' },
  { tag: t.meta, class: 'tok-annotation' },
  { tag: t.angleBracket, class: 'tok-punctuation' },
]);

/**
 * The annotations' colours. In the code a symbol is a token of its own. In a text file (S2-10) a
 * class is part of a longer token, an attribute's value, and CodeMirror splits the string's mark
 * inside the class's: `cm-ref` lets the class's colour reach the pieces (see the theme).
 */
function semanticLayer(doc: CodeDocument): Extension {
  const code = doc.language === 'java' || doc.language === 'smali';
  const list = semanticMarks(doc.code, doc.annotations);
  const own = code ? list : list.map((m) => ({ ...m, className: `${m.className} cm-ref` }));
  return Prec.high(EditorView.decorations.of(marks(own)));
}

const java = new Language(javaLanguage.data, new KeptParser(javaLanguage.parser), [], 'java');

/** The grammar of a document's language; plain text has none. */
function languageOf(language: DocumentLanguage): Extension {
  switch (language) {
    case 'java':
      return java.extension;
    case 'smali':
      return [smali(), syntaxHighlighting(smaliGrammar)];
    case 'xml':
      return [xml(), syntaxHighlighting(markupGrammar)];
    case 'json':
      return [json(), syntaxHighlighting(markupGrammar)];
    case 'plain':
      return [];
  }
}

function marks(list: readonly CodeMark[]): DecorationSet {
  return Decoration.set(
    list.map((m) => Decoration.mark({ class: m.className }).range(m.from, m.to)),
    true,
  );
}

/**
 * Indentation guides: each line gets a class for its level, and the theme draws a 1 px line at
 * the start of each level (a class, not a style attribute: the CSP allows no inline styles).
 * Only the lines in view are decorated.
 */
function indentGuides(levels: readonly number[]): Extension {
  const build = (view: EditorView): DecorationSet => {
    const out = [];
    for (const { from, to } of view.visibleRanges) {
      for (let pos = from; pos <= to; ) {
        const line = view.state.doc.lineAt(pos);
        const level = Math.min(levels[line.number - 1] ?? 0, MAX_GUIDES);
        if (level > 0) out.push(Decoration.line({ class: `cm-indent-${String(level)}` }).range(line.from));
        pos = line.to + 1;
      }
    }
    return Decoration.set(out);
  };
  return ViewPlugin.define(
    (view) => ({
      decorations: build(view),
      update(this: { decorations: DecorationSet }, u: ViewUpdate) {
        if (u.viewportChanged || u.docChanged) this.decorations = build(u.view);
      },
    }),
    { decorations: (p) => p.decorations },
  );
}

/** One guide per level, 1 px at the start of each level of INDENT_UNIT characters. */
function guideRules(): Record<string, Record<string, string>> {
  const rules: Record<string, Record<string, string>> = {};
  for (let level = 1; level <= MAX_GUIDES; level++) {
    rules[`.cm-line.cm-indent-${String(level)}::before`] = {
      width: `${String(level * INDENT_UNIT)}ch`,
    };
  }
  return rules;
}

/**
 * The selection is drawn under the text, so the active line's background, on top of it, would hide
 * a selection inside that line: the editor says it has one, and the line is not marked then.
 */
export const selectionClass = EditorView.editorAttributes.of((view) =>
  view.state.selection.ranges.some((r) => !r.empty) ? { class: 'cm-has-selection' } : null,
);

/** The look of the code (design system §2): everything from the tokens. */
export const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'var(--color-bg-editor)',
      color: 'var(--syntax-text)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-code)',
      fontSize: 'var(--code-size)',
      lineHeight: 'var(--code-line-height)',
      fontFeatureSettings: 'var(--code-ligatures)',
    },
    '.cm-content': { padding: 'var(--space-3) 0', caretColor: 'var(--syntax-caret)' },
    '.cm-line': { position: 'relative', padding: '0 var(--space-8) 0 0' },
    '.cm-line[class*="cm-indent-"]::before': {
      content: '""',
      position: 'absolute',
      left: '0',
      top: '0',
      bottom: '0',
      pointerEvents: 'none',
      backgroundImage: `repeating-linear-gradient(to right, var(--syntax-indent-guide) 0 1px, transparent 1px ${String(INDENT_UNIT)}ch)`,
    },
    ...guideRules(),
    '.cm-gutters': {
      backgroundColor: 'var(--color-bg-editor)',
      color: 'var(--syntax-line-number)',
      border: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 var(--space-5) 0 var(--space-7)',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-activeLine': { backgroundColor: 'var(--syntax-active-line)' },
    '&.cm-has-selection .cm-activeLine': { backgroundColor: 'transparent' },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--syntax-line-number-active)',
    },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--syntax-caret)' },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
      { backgroundColor: 'var(--syntax-selection)' },
    '.cm-content ::selection': { backgroundColor: 'transparent' },
    // The editor's scrollbar, in the shadow root, out of reach of the app's (base.css): the same
    // slim steel thumb, and a plain track for the find bar's marks (S2-08).
    '.cm-scroller::-webkit-scrollbar': { width: '12px', height: '12px' },
    '.cm-scroller::-webkit-scrollbar-track, .cm-scroller::-webkit-scrollbar-corner': {
      background: 'transparent',
    },
    '.cm-scroller::-webkit-scrollbar-thumb': {
      minHeight: '32px',
      background: 'var(--color-line-control)',
      backgroundClip: 'padding-box',
      border: '3px solid transparent',
      borderRadius: '6px',
    },
    '.cm-scroller::-webkit-scrollbar-thumb:hover': { backgroundColor: 'var(--color-fg-subtle)' },
    '.cm-scroller::-webkit-scrollbar-thumb:active': { backgroundColor: 'var(--color-fg-muted)' },
    '.cm-searchMatch': {
      backgroundColor: 'var(--syntax-match)',
      borderRadius: 'var(--radius-xs)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--syntax-match-current)',
      boxShadow: '0 0 0 1px var(--syntax-type)',
    },

    // Names with non-ASCII characters (S2-21): a wavy line under each of those characters.
    '.cm-odd': {
      textDecoration: 'underline wavy var(--color-odd-mark) 1px',
      textDecorationSkipInk: 'none',
      textUnderlineOffset: '3px',
    },
    '.cm-specialChar': { color: 'var(--color-odd-mark)' },

    // CodeMirror's own panels (go to line, Ctrl+Alt+G) on the app's surface.
    '.cm-panels': {
      backgroundColor: 'var(--color-bg-app)',
      color: 'var(--color-fg-default)',
      fontFamily: 'var(--font-ui)',
      fontSize: 'var(--size-sm)',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--color-line-subtle)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--color-line-subtle)' },
    // Go to line: the app's field and button, not the browser's.
    '.cm-dialog': { padding: 'var(--space-3) var(--space-10) var(--space-3) var(--space-5)' },
    '.cm-dialog label': { fontSize: 'inherit' },
    '.cm-dialog .cm-textfield, .cm-dialog .cm-button': {
      height: '26px',
      margin: '0 var(--space-3) 0 0',
      border: '1px solid var(--color-line-control)',
      borderRadius: 'var(--radius-sm)',
      fontSize: 'var(--size-sm)',
      verticalAlign: 'middle',
      outline: 'none',
    },
    '.cm-dialog .cm-textfield': {
      marginLeft: 'var(--space-3)',
      padding: '0 var(--space-4)',
      background: 'var(--color-bg-sunken)',
      color: 'var(--color-fg-strong)',
      fontFamily: 'var(--font-code)',
    },
    '.cm-dialog .cm-button': {
      padding: '0 var(--space-5)',
      background: 'var(--color-bg-raised)',
      color: 'var(--color-fg-default)',
      fontFamily: 'var(--font-ui)',
      cursor: 'pointer',
    },
    '.cm-dialog .cm-textfield:focus-visible, .cm-dialog .cm-button:focus-visible, .cm-dialog-close:focus-visible':
      { outline: 'var(--size-focus-width) solid var(--color-focus-ring)' },
    '.cm-dialog .cm-dialog-close': {
      top: 'var(--space-3)',
      right: 'var(--space-4)',
      color: 'var(--color-fg-muted)',
      fontSize: 'var(--size-md)',
      cursor: 'pointer',
    },

    // Syntax: semantic first (jadx), grammar where jadx says nothing.
    '.tok-keyword': { color: 'var(--syntax-keyword)' },
    '.tok-type': { color: 'var(--syntax-type)' },
    '.tok-method': { color: 'var(--syntax-method)' },
    '.tok-field': { color: 'var(--syntax-field)' },
    '.tok-constant': { color: 'var(--syntax-constant)' },
    // A class named inside a string of a text file (S2-10): the class's colour, not the string's.
    '.cm-ref .tok-string, .cm-ref .tok-constant': { color: 'inherit' },
    '.tok-local': { color: 'var(--syntax-text)' },
    '.tok-package': { color: 'var(--syntax-package)' },
    '.tok-number': { color: 'var(--syntax-number)' },
    '.tok-string': { color: 'var(--syntax-string)' },
    '.tok-comment': { color: 'var(--syntax-comment)', fontStyle: 'italic' },
    '.tok-jadx-warning, .tok-jadx-warning .tok-comment': {
      color: 'var(--syntax-jadx-warning)',
      fontStyle: 'italic',
    },
    '.tok-annotation': { color: 'var(--syntax-annotation)' },
    '.tok-punctuation': { color: 'var(--syntax-punctuation)' },
    '.tok-decl': { fontWeight: 'var(--weight-semibold)' },
    // A note (S3-05): the app's words over the code, unlike its comments in colour and font.
    '.cm-note': {
      marginLeft: '2ch',
      padding: '0 var(--space-3)',
      borderRadius: 'var(--radius-xs)',
      background: 'var(--color-accent-tint)',
      color: 'var(--color-fg-strong)',
      fontFamily: 'var(--font-ui)',
      fontSize: 'var(--size-sm)',
      // Another font on the same baseline would make its line taller than the rest.
      lineHeight: '1',
      whiteSpace: 'pre',
      cursor: 'pointer',
      userSelect: 'none',
    },
    '.cm-note-text': { unicodeBidi: 'isolate' },
    '.cm-note-icon': {
      width: '11px',
      height: '11px',
      marginRight: 'var(--space-3)',
      verticalAlign: '-1px',
      fill: 'none',
      stroke: 'var(--color-accent-text)',
      strokeWidth: '1.5',
    },
    '.cm-note-nearest .cm-note-icon': { strokeDasharray: '2.5 1.5' },
    '.cm-lineNumbers .cm-gutterElement.cm-has-note': { position: 'relative' },
    '.cm-lineNumbers .cm-gutterElement.cm-has-note::before': {
      content: '""',
      position: 'absolute',
      left: 'var(--space-3)',
      top: 'calc(50% - 3px)',
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: 'var(--color-accent-text)',
    },
    // A bookmark (S3-04): a flag in its own column, so it sits beside a note's dot.
    '.cm-bookmarks': { width: '14px', paddingLeft: 'var(--space-2)', cursor: 'pointer' },
    '.cm-bookmarks .cm-gutterElement': { display: 'flex', alignItems: 'center' },
    '.cm-bookmark': { display: 'flex' },
    '.cm-bookmark-icon': {
      width: '12px',
      height: '12px',
      fill: 'var(--color-accent-text)',
      stroke: 'var(--color-accent-text)',
      strokeWidth: '1.5',
      strokeLinejoin: 'round',
    },
    '.cm-bookmark-nearest .cm-bookmark-icon': { fill: 'none', strokeDasharray: '2.5 1.5' },
    // What a symbol is (S2-13): as the app's tooltips, without their shadow, which would darken
    // the very line it explains.
    '.cm-tooltip:has(.cm-symbol-tip)': {
      zIndex: '10',
      border: '1px solid var(--color-line-strong)',
      borderRadius: 'var(--radius-md)',
      backgroundColor: 'var(--color-bg-overlay)',
    },
    '.cm-symbol-tip': {
      boxSizing: 'border-box',
      maxWidth: 'min(640px, 90vw)',
      padding: 'var(--space-3) var(--space-5)',
      color: 'var(--color-fg-muted)',
      fontFamily: 'var(--font-code)',
      fontSize: 'var(--size-sm)',
      lineHeight: '1.5',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
    },
    '.cm-symbol-tip > div': { unicodeBidi: 'isolate' },
    '.cm-symbol-tip > div:first-child': { color: 'var(--color-fg-strong)' },
    // Ctrl over a symbol that leads somewhere: it reads as a link (S2-02).
    '.cm-definition-link': {
      textDecoration: 'underline',
      textUnderlineOffset: '3px',
      cursor: 'pointer',
    },
  },
  { dark: true },
);


/**
 * The code stays editable for its caret, selection and Ctrl+F, so the browser would still edit its
 * DOM before CodeMirror puts it back. Deleting a selection that way leaves style attributes on the
 * lines, which the CSP refuses. A read-only view takes no input at all: refuse it up front.
 */
const refuseInput = EditorView.domEventHandlers({
  beforeinput(event) {
    event.preventDefault();
    return true;
  },
});

/** What the code asks of the app around it (S2-02). */
/** A question to the engine about a symbol (S2-13). */
export interface SymbolRequest {
  /** null if it cannot say. */
  readonly found: Promise<NodeDescription | null>;
  /** The answer is not needed any more. */
  readonly stop: () => void;
}

export interface CodeActions {
  /** Go to where `definition` is declared: F12, Ctrl+click or the context menu. */
  readonly goToDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04): Shift+F12 or the context menu. */
  readonly findUsages: (target: UsageTarget) => void;
  /** Trace a value (S3-16): Ctrl+Shift+T or the context menu. */
  readonly trace: (symbol: TraceSymbol) => void;
  /** The flow graph of a method (S2-17): Space or the context menu. */
  readonly flow: (method: FlowTarget) => void;
  /** The calls of a class (S2-18): Ctrl+Shift+K or the context menu. */
  readonly calls: (target: ClassSymbol) => void;
  /** Rename the symbol at `pos` (S3-01): N, F2 or the context menu; it says why it cannot. */
  readonly rename: (pos: number) => void;
  /** The call graph of a method (S2-19): Ctrl+Shift+G or the context menu. */
  readonly callGraph: (target: CallGraphTarget) => void;
  readonly fridaHook: (target: CallGraphTarget) => void;
  /** What a class, method or field is (S2-13); asked to the engine. */
  readonly describe: (id: string) => SymbolRequest;
  /** Open the context menu at a point on screen, for the symbol there (or at the caret). */
  readonly openMenu: (menu: CodeMenuRequest) => void;
  /** Write or edit a note on the line of `pos` (S3-05): `;` or the context menu. */
  readonly note: (pos: number) => void;
  /** A note drawn in the code was clicked. */
  readonly openNote: (placed: PlacedNote) => void;
  /** Whether notes can be written in this code, and whether one is drawn on the line of `pos`. */
  readonly noteAt: (pos: number) => { readonly drawn: boolean } | null;
  /** Put a bookmark on the line of `pos`, or take it off (S3-04). */
  readonly bookmark: (pos: number) => void;
  /** As `noteAt`, for bookmarks. */
  readonly bookmarkAt: (pos: number) => { readonly drawn: boolean } | null;
  /** Esc in the code: close the find bar (S2-08). False if it was not open. */
  readonly closeFind: () => boolean;
  /** The selection moved, or the matches changed: the find bar counts again (S2-08). */
  readonly findMoved: (view: EditorView) => void;
  /** The caret or the selection moved (S3-02). */
  readonly caretMoved: () => void;
}

/** The matches of the find bar in this code (S2-08), set by the view around the editor. */
export const setFindMatches = StateEffect.define<Matches>();

export const findMatchesField = StateField.define<Matches>({
  create: () => NO_MATCHES,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setFindMatches)) return e.value;
    return value;
  },
});

const matchMark = Decoration.mark({ class: 'cm-searchMatch' });
const currentMatchMark = Decoration.mark({ class: 'cm-searchMatch cm-searchMatch-selected' });

/**
 * The find bar's matches in the code (S2-08): only those on screen are drawn, so ten thousand
 * cost what a screenful does. The one the selection is on stands out.
 */
function findMatchesInView(actions: CodeActions): Extension {
  const draw = (view: EditorView): DecorationSet => {
    const matches = view.state.field(findMatchesField);
    if (matches.ranges.length === 0) return Decoration.none;
    const { from, to } = view.state.selection.main;
    const current = matchAt(matches, from, to);
    const currentRange = current < 0 ? null : matches.ranges[current];
    const out = [];
    for (const visible of view.visibleRanges) {
      for (const range of matchesIn(matches, visible.from, visible.to)) {
        const mark = range === currentRange ? currentMatchMark : matchMark;
        out.push(mark.range(range[0], range[1]));
      }
    }
    return Decoration.set(out, true);
  };
  return [
    findMatchesField,
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = draw(view);
        }
        update(u: ViewUpdate) {
          const changed = u.startState.field(findMatchesField) !== u.state.field(findMatchesField);
          if (changed || u.selectionSet || u.viewportChanged) this.decorations = draw(u.view);
          if (changed || u.selectionSet) actions.findMoved(u.view);
        }
      },
      { decorations: (plugin) => plugin.decorations },
    ),
    // Esc closes the bar before it drops the selection (the match it is on).
    Prec.high(keymap.of([{ key: 'Escape', run: () => actions.closeFind() }])),
  ];
}

/**
 * CodeMirror's search keys, without the ones the find bar answers in the pane (Ctrl+F, F3, Esc):
 * go to line, select the next occurrence and the like stay.
 */
const editorSearchKeys = searchKeymap.filter(
  (binding) => !['Mod-f', 'F3', 'Mod-g', 'Escape'].includes(binding.key ?? ''),
);

export interface CodeMenuRequest {
  /** Where the symbol leads; null when there is no symbol there, or it leads nowhere. */
  readonly definition: Definition | null;
  /** What finding usages searches for there; null when there is no symbol to search. */
  readonly usages: UsageTarget | null;
  /** The value to trace there; null when there is none. */
  readonly trace: TraceSymbol | null;
  /** The method to show the flow graph of; null outside one. */
  readonly flow: FlowTarget | null;
  /** The class to show the calls of; null outside one. */
  readonly calls: ClassSymbol | null;
  /** The line a note would be written on; null where there are none. */
  readonly note: { readonly pos: number; readonly drawn: boolean } | null;
  /** The line a bookmark would be put on, likewise. */
  readonly bookmark: { readonly pos: number; readonly drawn: boolean } | null;
  /** Where "Rename…" acts; null where there is nothing to rename. */
  readonly rename: number | null;
  /** The method to show the call graph of; null outside one. */
  readonly callGraph: MethodSymbol | null;
  /** The method to copy the Frida hook of; null where there can be none. */
  readonly fridaHook: MethodSymbol | null;
  /** Whether there is a selection to copy. */
  readonly canCopy: boolean;
  /** Where to open, in the window's coordinates. */
  readonly x: number;
  readonly y: number;
}

const hasSelection = (view: EditorView) => view.state.selection.ranges.some((r) => !r.empty);

/** What the menu says of a mark on the line of `pos`, from `noteAt` or `bookmarkAt`. */
function markRequest(
  markAt: CodeActions['noteAt'],
  pos: number,
): { readonly pos: number; readonly drawn: boolean } | null {
  const at = markAt(pos);
  return at && { pos, drawn: at.drawn };
}

/** Where the symbol at `pos` leads, if there is one and it leads somewhere. */
function definitionAtPos(doc: CodeDocument, pos: number): Definition | null {
  const a = annotationAt(doc.annotations, pos);
  return a ? definitionOf(doc.code, a) : null;
}

/** Where renaming at `pos` renames something, if it does. */
function renamableAt(doc: CodeDocument, pos: number): number | null {
  if (doc.language !== 'java') return null;
  const a = annotationAt(doc.annotations, pos);
  return a && renameTargetOf(doc.code, a) ? pos : null;
}

/** What finding usages at `pos` searches for, if anything. */
function usagesAtPos(doc: CodeDocument, pos: number): UsageTarget | null {
  const a = annotationAt(doc.annotations, pos);
  return a ? usageTargetOf(doc.code, a) : null;
}

/** The value to trace at `pos`, if any. */
function traceAtPos(doc: CodeDocument, pos: number): TraceSymbol | null {
  return traceSymbolOf(doc.code, annotationAt(doc.annotations, pos), doc.language, pos);
}

/** A method's flow graph to show (S2-17), and the line it was asked for from. */
export interface FlowTarget extends MethodSymbol {
  /**
   * The first character of the line of the caret, or of the pointer, in this code; null for a
   * method named there, whose code is elsewhere.
   */
  readonly at: { readonly view: CodeViewKind; readonly pos: number | null };
}

/** The method at `pos`, or around it, if any. */
function flowAtPos(state: EditorState, doc: CodeDocument, pos: number): FlowTarget | null {
  const method = methodAt(doc.code, doc.annotations, pos, doc.language);
  if (!method || (doc.language !== 'java' && doc.language !== 'smali')) return null;
  const line = state.doc.lineAt(pos);
  const start = line.from + (line.text.length - line.text.trimStart().length);
  return { ...method, at: { view: doc.language, pos: method.inside ? start : null } };
}

/** A method to show the call graph of (S2-19), or why there is none to show. */
export type CallGraphTarget = MethodSymbol | { readonly refused: string; readonly name: string };

/** Why there is no method at a place: it calls one outside the APK, or one jadx does not say. */
interface NoMethod {
  readonly why: 'outside' | 'construction' | 'anonymous' | 'none';
  readonly name: string;
}

/** The method named at `pos`, or around it; null in what is not code. */
function calledAt(doc: CodeDocument, pos: number): MethodSymbol | NoMethod | null {
  if (doc.language !== 'java' && doc.language !== 'smali') return null;
  // A call is about that function, not about the method it is in.
  const named = annotationAt(doc.annotations, pos);
  if (doc.language === 'java' && named?.[2] !== 'method') {
    const made = constructionAt(doc.code, pos);
    if (made) {
      // jadx gives the class of a `new`, not which of its constructors.
      const ours = annotationAt(doc.annotations, made.start);
      // The `new` of an anonymous class declares it: what it calls is not of the class named.
      const anonymous = annotationAt(doc.annotations, made.word)?.[4] === true;
      const why = anonymous ? 'anonymous' : ours ? 'construction' : 'outside';
      return { why, name: made.name };
    }
  }
  const outside = named
    ? null
    : (doc.language === 'java' ? externalCallAt : externalSmaliCallAt)(doc.code, pos);
  if (outside) return { why: 'outside', name: outside.name };
  return methodAt(doc.code, doc.annotations, pos, doc.language) ?? { why: 'none', name: '' };
}

function callGraphAt(doc: CodeDocument, pos: number): CallGraphTarget | null {
  const target = calledAt(doc, pos);
  if (!target || !('why' in target)) return target;
  const { why, name } = target;
  const { outsideMethod, construction, noMethod } = strings.code;
  if (why === 'none') return { refused: noMethod, name };
  if (why === 'anonymous') return { refused: strings.code.anonymous(name), name };
  return { refused: why === 'outside' ? outsideMethod(name) : construction(name), name };
}

/**
 * The method a Frida hook is made for (S3-06), the one of the call graph; or why there is none.
 * That it is abstract or outside the APK, only the engine knows.
 */
function fridaHookAt(doc: CodeDocument, pos: number): CallGraphTarget | null {
  const target = calledAt(doc, pos);
  if (!target) return null;
  if ('why' in target) {
    const { why, name } = target;
    const { outside, construction, noMethod } = strings.code.hook;
    if (why === 'none') return { refused: noMethod, name };
    if (why === 'anonymous') return { refused: strings.code.anonymous(name), name };
    return { refused: why === 'outside' ? outside(name) : construction(name), name };
  }
  return target.nodeId.includes('-><clinit>(')
    ? { refused: strings.code.hook.staticInit, name: '' }
    : target;
}

const methodOnly = (target: CallGraphTarget | null) =>
  target && !('refused' in target) ? target : null;

/** What the actions on a symbol act on at the caret, for the menu bar (S2-23). */
export function symbolAtCaret(view: EditorView, doc: CodeDocument) {
  const head = view.state.selection.main.head;
  return {
    definition: definitionAtPos(doc, head),
    usages: usagesAtPos(doc, head),
    trace: traceAtPos(doc, head),
    flow: flowAtPos(view.state, doc, head),
    calls: classAt(doc.code, doc.annotations, head, doc.language),
    callGraph: callGraphAt(doc, head),
    fridaHook: methodOnly(fridaHookAt(doc, head)),
    // Also where there is nothing to rename: it says why.
    rename: doc.language === 'java' || doc.language === 'smali' ? head : null,
  };
}

/**
 * The symbol under the pointer, if it leads somewhere. The pointer must be on the name itself:
 * CodeMirror gives the nearest position for any point, the empty end of a line included.
 */
function annotationAtPoint(view: EditorView, doc: CodeDocument, x: number, y: number) {
  const pos = view.posAtCoords({ x, y });
  if (pos === null) return null;
  const a = annotationAt(doc.annotations, pos);
  return a && isOver(view, a[0], a[1], x, y) ? a : null;
}

/** Whether the point is on the text of [from, to). */
function isOver(view: EditorView, from: number, to: number, x: number, y: number): boolean {
  const start = view.coordsAtPos(from, 1);
  const end = view.coordsAtPos(to, -1);
  if (!start || !end) return false;
  return y >= start.top && y <= start.bottom && x >= start.left && x <= end.right;
}

/** The value to trace under the pointer: its annotation's, or an external call's. */
function traceAtPoint(view: EditorView, doc: CodeDocument, x: number, y: number) {
  const pos = view.posAtCoords({ x, y });
  if (pos === null) return null;
  const a = annotationAt(doc.annotations, pos);
  const range = a ? { start: a[0], end: a[1] } : externalCallAt(doc.code, pos);
  return range && isOver(view, range.start, range.end, x, y) ? traceAtPos(doc, pos) : null;
}

/** The symbol under the pointer, if it leads somewhere (see annotationAtPoint). */
function definitionAtPoint(
  view: EditorView,
  doc: CodeDocument,
  x: number,
  y: number,
): { readonly from: number; readonly to: number; readonly definition: Definition } | null {
  const a = annotationAtPoint(view, doc, x, y);
  const definition = a && definitionOf(doc.code, a);
  return a && definition ? { from: a[0], to: a[1], definition } : null;
}

/** The symbol under the pointer while Ctrl is held: underlined, like a link. */
const setLink = StateEffect.define<{ readonly from: number; readonly to: number } | null>();
const linkField = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setLink)) {
        value = e.value
          ? Decoration.set([Decoration.mark({ class: 'cm-definition-link' }).range(e.value.from, e.value.to)])
          : Decoration.none;
      }
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/**
 * Go to definition (S2-02): Ctrl+click and F12; Ctrl over a symbol underlines it. The context
 * menu (right click, Shift+F10 or the menu key) always opens, with what applies enabled.
 */
function definitions(doc: CodeDocument, actions: CodeActions): Extension {
  let pointer: { x: number; y: number } | null = null;
  let shown: { from: number; to: number } | null = null;
  const show = (view: EditorView, ctrl: boolean) => {
    const hit = ctrl && pointer ? definitionAtPoint(view, doc, pointer.x, pointer.y) : null;
    const next = hit && { from: hit.from, to: hit.to };
    if (next?.from === shown?.from && next?.to === shown?.to) return;
    shown = next;
    view.dispatch({ effects: setLink.of(next) });
  };
  const atCaret = (view: EditorView) => {
    const head = view.state.selection.main.head;
    // The caret may be scrolled out of sight (or out of the rendered lines): then the menu opens
    // at the top left of the visible code, never off screen.
    const seen = view.scrollDOM.getBoundingClientRect();
    const caret = view.coordsAtPos(head);
    const visible =
      caret !== null &&
      caret.top >= seen.top &&
      caret.bottom <= seen.bottom &&
      caret.left >= seen.left &&
      caret.left <= seen.right;
    const content = view.contentDOM.getBoundingClientRect();
    actions.openMenu({
      definition: definitionAtPos(doc, head),
      usages: usagesAtPos(doc, head),
      trace: traceAtPos(doc, head),
      flow: flowAtPos(view.state, doc, head),
      calls: classAt(doc.code, doc.annotations, head, doc.language),
      rename: renamableAt(doc, head),
      note: markRequest(actions.noteAt, head),
      bookmark: markRequest(actions.bookmarkAt, head),
      callGraph: methodOnly(callGraphAt(doc, head)),
      fridaHook: methodOnly(fridaHookAt(doc, head)),
      canCopy: hasSelection(view),
      x: visible ? caret.left : Math.max(seen.left, content.left),
      y: visible ? caret.bottom : seen.top,
    });
    return true;
  };
  return [
    linkField,
    keymap.of([
      {
        key: 'F12',
        run: (view) => {
          const definition = definitionAtPos(doc, view.state.selection.main.head);
          if (definition) actions.goToDefinition(definition);
          return true;
        },
      },
      {
        key: 'Shift-F12',
        run: (view) => {
          const target = usagesAtPos(doc, view.state.selection.main.head);
          if (target) actions.findUsages(target);
          return true;
        },
      },
      {
        key: 'Mod-Shift-t',
        run: (view) => {
          const symbol = traceAtPos(doc, view.state.selection.main.head);
          if (symbol) actions.trace(symbol);
          return true;
        },
      },
      {
        // As in IDA. Outside a method it does nothing, as before in a read-only view.
        key: 'Space',
        run: (view) => {
          const method = flowAtPos(view.state, doc, view.state.selection.main.head);
          if (method) actions.flow(method);
          return method !== null;
        },
      },
      {
        // Before the editor's own Ctrl+Shift+K, which deletes a line: ours goes first.
        key: 'Mod-Shift-k',
        run: (view) => {
          const head = view.state.selection.main.head;
          const target = classAt(doc.code, doc.annotations, head, doc.language);
          if (target) actions.calls(target);
          return target !== null;
        },
      },
      {
        // Where there is no method it says why.
        key: 'Mod-Shift-g',
        run: (view) => {
          const target = callGraphAt(doc, view.state.selection.main.head);
          if (target) actions.callGraph(target);
          return target !== null;
        },
      },
      {
        // Where there is no method it says why.
        key: 'Mod-Shift-h',
        run: (view) => {
          const target = fridaHookAt(doc, view.state.selection.main.head);
          if (target) actions.fridaHook(target);
          return target !== null;
        },
      },
      { key: 'Shift-F10', run: atCaret },
    ]),
    // ";", as in IDA: by the character typed, whatever keys give it.
    EditorView.domEventHandlers({
      keydown(e, view) {
        // Smali answers too: it says where renaming is done.
        const code = doc.language === 'java' || doc.language === 'smali';
        if (code && matches(e, 'rename')) {
          e.preventDefault();
          if (!e.repeat) actions.rename(view.state.selection.main.head);
          return true;
        }
        if (!matches(e, 'note') || !actions.noteAt(0)) return false;
        e.preventDefault();
        actions.note(view.state.selection.main.head);
        return true;
      },
    }),
    EditorView.domEventHandlers({
      keydown(e, view) {
        if (!matches(e, 'bookmark') || !actions.bookmarkAt(0)) return false;
        e.preventDefault();
        if (!e.repeat) actions.bookmark(view.state.selection.main.head);
        return true;
      },
    }),
    EditorView.domEventHandlers({
      mousemove(e, view) {
        pointer = { x: e.clientX, y: e.clientY };
        show(view, e.ctrlKey || e.metaKey);
      },
      mouseleave(_e, view) {
        pointer = null;
        show(view, false);
      },
      keydown(e, view) {
        if (e.key === 'Control' || e.key === 'Meta') show(view, true);
        return false;
      },
      keyup(e, view) {
        if (e.key === 'Control' || e.key === 'Meta') show(view, false);
        return false;
      },
      blur(_e, view) {
        show(view, false);
      },
      mousedown(e, view) {
        if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
        const hit = definitionAtPoint(view, doc, e.clientX, e.clientY);
        if (!hit) return false; // CodeMirror's own Ctrl+click
        e.preventDefault();
        show(view, false);
        actions.goToDefinition(hit.definition);
        return true;
      },
      contextmenu(e, view) {
        e.preventDefault();
        // The menu key fires it too, at a point of the browser's choosing: outside the text,
        // the menu opens at the caret, for the symbol there.
        const box = view.contentDOM.getBoundingClientRect();
        const inside =
          e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
        if (!inside || e.button !== 2) return atCaret(view);
        const a = annotationAtPoint(view, doc, e.clientX, e.clientY);
        actions.openMenu({
          definition: a && definitionOf(doc.code, a),
          usages: a && usageTargetOf(doc.code, a),
          rename: a ? renamableAt(doc, a[0]) : null,
          trace: traceAtPoint(view, doc, e.clientX, e.clientY),
          // The name under the pointer, or else the method around the point.
          flow: flowAtPos(
            view.state,
            doc,
            a ? a[0] : (view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? 0),
          ),
          calls: classAt(
            doc.code,
            doc.annotations,
            a ? a[0] : (view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? 0),
            doc.language,
          ),
          note: markRequest(
            actions.noteAt,
            view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head,
          ),
          bookmark: markRequest(
            actions.bookmarkAt,
            view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head,
          ),
          callGraph: methodOnly(
            callGraphAt(doc, a ? a[0] : (view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? 0)),
          ),
          fridaHook: methodOnly(
            fridaHookAt(doc, a ? a[0] : (view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? 0)),
          ),
          canCopy: hasSelection(view),
          x: e.clientX,
          y: e.clientY,
        });
        return true;
      },
    }),
  ];
}

export interface CodeDocument {
  readonly code: string;
  readonly annotations: readonly CodeAnnotation[];
  /** What a screen reader calls the code: `KeyStoreHelper.java`. */
  readonly label: string;
  /** Java, smali (S2-09), or a text file of the APK (S2-10). */
  readonly language: DocumentLanguage;
}

/** The languages the editor reads. */
export type DocumentLanguage = CodeViewKind | 'xml' | 'json' | 'plain';

/** Scrolls the code to a place kept before (S2-03): `restoreScroll` does it. */
export function scrollTo({ line, offset, left = 0 }: ScrollSpot) {
  return EditorView.scrollIntoView(line, { y: 'start', yMargin: offset, x: 'start', xMargin: left });
}

/**
 * Only `scrollTo` asks for the start of a line at the left: its margins are the scroll itself. By
 * itself the editor brings the start of the line into sight, and what was to the right goes (#196).
 */
const restoreScroll = EditorView.scrollHandler.of((view, range, { x, xMargin, yMargin }) => {
  if (x !== 'start') return false;
  const { scrollDOM } = view;
  const top = view.documentTop + view.lineBlockAt(range.head).top;
  scrollDOM.scrollTop += top - scrollDOM.getBoundingClientRect().top - yMargin;
  scrollDOM.scrollLeft = xMargin;
  return true;
});

/** A read-only editor state for one class: a new one for every class opened. */
export function codeState(doc: CodeDocument, actions: CodeActions): EditorState {
  return EditorState.create({
    doc: doc.code,
    extensions: [
      EditorState.readOnly.of(true),
      restoreScroll,
      EditorView.updateListener.of((update) => {
        if (update.selectionSet) actions.caretMoved();
      }),
      EditorState.phrases.of(strings.code.phrases),
      refuseInput,
      EditorView.contentAttributes.of({ 'aria-label': doc.label, 'aria-readonly': 'true' }),
      // Left of the numbers; files of the APK have no bookmarks.
      doc.language === 'java' || doc.language === 'smali'
        ? bookmarkGutter((pos) => {
            actions.bookmark(pos);
          })
        : [],
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      drawSelection(),
      selectionClass,
      // Characters that draw nothing or reorder the line, in a string or a comment too, show as a
      // dot with their code: what the code says is what is read.
      highlightSpecialChars({ specialChars: EDITOR_SPECIALS }),
      oddMarks(doc),
      languageOf(doc.language),
      syntaxHighlighting(grammar),
      // Package and import lines, and jadx's warnings, are Java's.
      doc.language === 'java' ? EditorView.decorations.of(marks(headerMarks(doc.code))) : [],
      // Higher precedence draws inside the grammar's marks, so jadx's colour wins.
      semanticLayer(doc),
      doc.language === 'java'
        ? Prec.highest(EditorView.decorations.of(marks(jadxWarnings(doc.code))))
        : [],
      indentGuides(indentLevels(doc.code)),
      definitions(doc, actions),
      doc.language === 'java' || doc.language === 'smali'
        ? symbolTip(doc, (id) => actions.describe(id))
        : [],
      noteMarks((placed) => {
        actions.openNote(placed);
      }),
      findMatchesInView(actions),
      keymap.of([...editorSearchKeys, ...defaultKeymap]),
      theme,
    ],
  });
}
