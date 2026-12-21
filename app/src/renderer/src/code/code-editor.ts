import { defaultKeymap } from '@codemirror/commands';
import { java } from '@codemirror/lang-java';
import { syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state';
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
} from './code-model';

/** Deepest indentation level with its own guide class; deeper lines draw this many. */
export const MAX_GUIDES = 24;

/**
 * Grammar colours (Lezer Java, or Forja's smali, S2-09), the fallback for what jadx does not
 * annotate: keywords, literals, comments, and the names of classes and methods outside the APK
 * (`Context`, `getInstance`). Classes only: the colours live in the theme, from the tokens. Smali
 * reuses Java's: opcodes and flags as keywords, directives as annotations, registers as locals,
 * labels as constants (design system §2).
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

/** What only smali has (S2-09): Java's code keeps its colours as they were. */
const smaliGrammar = tagHighlighter([
  { tag: t.meta, class: 'tok-annotation' },
  { tag: t.propertyName, class: 'tok-field' },
  { tag: t.labelName, class: 'tok-constant' },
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
    // Ctrl over a symbol that leads somewhere: it reads as a link (S2-02).
    '.cm-definition-link': {
      textDecoration: 'underline',
      textUnderlineOffset: '3px',
      cursor: 'pointer',
    },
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

/** What the code asks of the app around it (S2-02). */
export interface CodeActions {
  /** Go to where `definition` is declared: F12, Ctrl+click or the context menu. */
  readonly goToDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04): Shift+F12 or the context menu. */
  readonly findUsages: (target: UsageTarget) => void;
  /** Open the context menu at a point on screen, for the symbol there (or at the caret). */
  readonly openMenu: (menu: CodeMenuRequest) => void;
}

export interface CodeMenuRequest {
  /** Where the symbol leads; null when there is no symbol there, or it leads nowhere. */
  readonly definition: Definition | null;
  /** What finding usages searches for there; null when there is no symbol to search. */
  readonly usages: UsageTarget | null;
  /** Whether there is a selection to copy. */
  readonly canCopy: boolean;
  /** Where to open, in the window's coordinates. */
  readonly x: number;
  readonly y: number;
}

const hasSelection = (view: EditorView) => view.state.selection.ranges.some((r) => !r.empty);

/** Where the symbol at `pos` leads, if there is one and it leads somewhere. */
function definitionAtPos(doc: CodeDocument, pos: number): Definition | null {
  const a = annotationAt(doc.annotations, pos);
  return a ? definitionOf(doc.code, a) : null;
}

/** What finding usages at `pos` searches for, if anything. */
function usagesAtPos(doc: CodeDocument, pos: number): UsageTarget | null {
  const a = annotationAt(doc.annotations, pos);
  return a ? usageTargetOf(doc.code, a) : null;
}

/**
 * The symbol under the pointer, if it leads somewhere. The pointer must be on the name itself:
 * CodeMirror gives the nearest position for any point, the empty end of a line included.
 */
function annotationAtPoint(view: EditorView, doc: CodeDocument, x: number, y: number) {
  const pos = view.posAtCoords({ x, y });
  if (pos === null) return null;
  const a = annotationAt(doc.annotations, pos);
  if (!a) return null;
  const start = view.coordsAtPos(a[0], 1);
  const end = view.coordsAtPos(a[1], -1);
  if (!start || !end) return null;
  if (y < start.top || y > start.bottom || x < start.left || x > end.right) return null;
  return a;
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
      { key: 'Shift-F10', run: atCaret },
    ]),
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
  /** Java, or smali (S2-09). */
  readonly language: CodeViewKind;
}

/** A read-only editor state for one class: a new one for every class opened. */
export function codeState(doc: CodeDocument, actions: CodeActions): EditorState {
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
      doc.language === 'smali' ? [smali(), syntaxHighlighting(smaliGrammar)] : java(),
      syntaxHighlighting(grammar),
      // Package and import lines, and jadx's warnings, are Java's.
      doc.language === 'java' ? EditorView.decorations.of(marks(headerMarks(doc.code))) : [],
      // Higher precedence draws inside the grammar's marks, so jadx's colour wins.
      Prec.high(EditorView.decorations.of(marks(semanticMarks(doc.code, doc.annotations)))),
      doc.language === 'java'
        ? Prec.highest(EditorView.decorations.of(marks(jadxWarnings(doc.code))))
        : [],
      indentGuides(indentLevels(doc.code)),
      search({ top: true }),
      definitions(doc, actions),
      keymap.of([...searchKeymap, ...defaultKeymap]),
      phrases,
      theme,
    ],
  });
}
