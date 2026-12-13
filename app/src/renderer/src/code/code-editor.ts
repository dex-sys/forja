import { defaultKeymap } from '@codemirror/commands';
import { java } from '@codemirror/lang-java';
import { syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { tags as t, tagHighlighter } from '@lezer/highlight';
import type { CodeAnnotation } from '@shared/protocol';
import { strings } from '../strings';
import {
  headerMarks,
  indentLevels,
  INDENT_UNIT,
  jadxWarnings,
  semanticMarks,
  type CodeMark,
} from './code-model';

/** Deepest indentation level with its own guide class; deeper lines draw this many. */
export const MAX_GUIDES = 24;

/**
 * Grammar colours (Lezer Java), the fallback for what jadx does not annotate: keywords,
 * literals, comments, and the names of classes and methods outside the APK (`Context`,
 * `getInstance`). Classes only: the colours live in the theme, from the tokens.
 */
const grammar = tagHighlighter([
  {
    tag: [
      t.keyword,
      t.modifier,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.self,
      t.null,
      t.bool,
      t.standard(t.typeName),
    ],
    class: 'tok-keyword',
  },
  { tag: t.typeName, class: 'tok-type' },
  { tag: t.function(t.variableName), class: 'tok-method' },
  { tag: [t.integer, t.float], class: 'tok-number' },
  { tag: [t.string, t.character], class: 'tok-string' },
  { tag: [t.lineComment, t.blockComment], class: 'tok-comment' },
  { tag: t.annotation, class: 'tok-annotation' },
  {
    tag: [
      t.arithmeticOperator,
      t.logicOperator,
      t.bitwiseOperator,
      t.compareOperator,
      t.definitionOperator,
      t.updateOperator,
      t.derefOperator,
      t.separator,
      t.paren,
      t.squareBracket,
      t.brace,
      t.punctuation,
    ],
    class: 'tok-punctuation',
  },
]);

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

/** The look of the code (design system §2): everything from the tokens. */
const theme = EditorView.theme(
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
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--syntax-line-number-active)',
    },
    '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--syntax-caret)' },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
      { backgroundColor: 'var(--syntax-selection)' },
    '.cm-content ::selection': { backgroundColor: 'transparent' },
    '.cm-searchMatch': {
      backgroundColor: 'var(--syntax-match)',
      borderRadius: 'var(--radius-xs)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--syntax-match-current)',
      boxShadow: '0 0 0 1px var(--syntax-type)',
    },

    // Ctrl+F: CodeMirror's search panel, in the style of the app's fields and buttons. Each rule
    // names .cm-panel.cm-search to outweigh the panel's own base theme.
    '.cm-panels': {
      backgroundColor: 'var(--color-bg-app)',
      color: 'var(--color-fg-default)',
      fontFamily: 'var(--font-ui)',
      fontSize: 'var(--size-sm)',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--color-line-subtle)' },
    '.cm-panel.cm-search': {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 'var(--space-3)',
      padding: 'var(--space-3) var(--space-8) var(--space-3) var(--space-5)',
      position: 'relative',
    },
    '.cm-panel.cm-search br': { display: 'none' },
    '.cm-panel.cm-search .cm-textfield': {
      height: 'var(--size-row)',
      minWidth: '220px',
      margin: '0',
      padding: '0 var(--space-4)',
      backgroundColor: 'var(--color-bg-sunken)',
      color: 'var(--color-fg-strong)',
      border: '1px solid var(--color-line-control)',
      borderRadius: 'var(--radius-sm)',
      fontFamily: 'var(--font-code)',
      fontSize: 'var(--size-sm)',
    },
    '.cm-panel.cm-search .cm-textfield:focus-visible': {
      outline: 'var(--size-focus-width) solid var(--color-focus-ring)',
      outlineOffset: '2px',
    },
    '.cm-panel.cm-search .cm-button': {
      height: 'var(--size-row)',
      margin: '0',
      padding: '0 var(--space-4)',
      backgroundImage: 'none',
      backgroundColor: 'var(--color-bg-raised)',
      color: 'var(--color-fg-default)',
      border: '1px solid var(--color-line-default)',
      borderRadius: 'var(--radius-sm)',
      fontFamily: 'var(--font-ui)',
      fontSize: 'var(--size-sm)',
    },
    '.cm-panel.cm-search .cm-button:hover': { backgroundColor: 'var(--color-bg-selected)' },
    '.cm-panel.cm-search .cm-button:focus-visible, .cm-panel.cm-search input[type=checkbox]:focus-visible, .cm-panel.cm-search button[name=close]:focus-visible':
      { outline: 'var(--size-focus-width) solid var(--color-focus-ring)', outlineOffset: '2px' },
    '.cm-panel.cm-search label': {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 'var(--space-2)',
      color: 'var(--color-fg-muted)',
      fontSize: 'var(--size-sm)',
    },
    '.cm-panel.cm-search input[type=checkbox]': { accentColor: 'var(--color-accent)', margin: '0' },
    '.cm-panel.cm-search button[name=close]': {
      position: 'absolute',
      top: '50%',
      right: 'var(--space-4)',
      transform: 'translateY(-50%)',
      width: 'var(--size-row)',
      height: 'var(--size-row)',
      padding: '0',
      color: 'var(--color-fg-muted)',
      fontSize: 'var(--size-lg)',
      borderRadius: 'var(--radius-sm)',
      cursor: 'pointer',
    },
    '.cm-panel.cm-search button[name=close]:hover': {
      backgroundColor: 'var(--color-bg-hover)',
      color: 'var(--color-fg-strong)',
    },

    // Syntax: semantic first (jadx), grammar where jadx says nothing.
    '.tok-keyword': { color: 'var(--syntax-keyword)' },
    '.tok-type': { color: 'var(--syntax-type)' },
    '.tok-method': { color: 'var(--syntax-method)' },
    '.tok-field': { color: 'var(--syntax-field)' },
    '.tok-constant': { color: 'var(--syntax-constant)' },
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
  },
  { dark: true },
);

/** The search panel's words, in the app's voice (sentence case). */
const phrases = EditorState.phrases.of(strings.code.search);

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

export interface CodeDocument {
  readonly code: string;
  readonly annotations: readonly CodeAnnotation[];
  /** What a screen reader calls the code: `KeyStoreHelper.java`. */
  readonly label: string;
}

/** A read-only editor state for one class: a new one for every class opened. */
export function codeState(doc: CodeDocument): EditorState {
  return EditorState.create({
    doc: doc.code,
    extensions: [
      EditorState.readOnly.of(true),
      refuseInput,
      EditorView.contentAttributes.of({ 'aria-label': doc.label, 'aria-readonly': 'true' }),
      lineNumbers(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      drawSelection(),
      java(),
      syntaxHighlighting(grammar),
      EditorView.decorations.of(marks(headerMarks(doc.code))),
      // Higher precedence draws inside the grammar's marks, so jadx's colour wins.
      Prec.high(EditorView.decorations.of(marks(semanticMarks(doc.code, doc.annotations)))),
      Prec.highest(EditorView.decorations.of(marks(jadxWarnings(doc.code)))),
      indentGuides(indentLevels(doc.code)),
      search({ top: true }),
      keymap.of([...searchKeymap, ...defaultKeymap]),
      phrases,
      theme,
    ],
  });
}
