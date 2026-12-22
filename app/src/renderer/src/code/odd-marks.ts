// The marks of non-ASCII names in the editor (S2-21): only for what is in view.
import type { Extension, Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { isUnseen, oddCodePoints, writePoints, type Span } from '../ui/odd-chars';
import { hideTip, overTip, scheduleTip, scrolledTip } from '../ui/odd-tip';
import type { CodeDocument } from './code-editor';
import { firstFrom, oddNamesOf } from './odd-names';

const charMark = Decoration.mark({ class: 'cm-odd' });
// eslint-disable-next-line no-control-regex -- ASCII is exactly this range
const ODD_RUNS = /[^\x00-\x7f]+/g;

function draw(view: EditorView, names: readonly Span[]): DecorationSet {
  const out: Range<Decoration>[] = [];
  let next = 0;
  for (const visible of view.visibleRanges) {
    for (let i = Math.max(next, firstFrom(names, visible.from)); i < names.length; i++) {
      const [from, to] = names[i] ?? [0, 0];
      if (from > visible.to) break;
      next = i + 1;
      const name = view.state.sliceDoc(from, to);
      const points = writePoints(oddCodePoints(name));
      // The whole name answers the pointer; only the odd characters are underlined.
      out.push(Decoration.mark({ class: 'cm-odd-name', attributes: { 'data-odd': points } }).range(from, to));
      for (const m of name.matchAll(ODD_RUNS)) {
        // One that cannot be seen is drawn by highlightSpecialChars instead.
        if (Array.from(m[0]).every((c) => isUnseen(c))) continue;
        out.push(charMark.range(from + m.index, from + m.index + m[0].length));
      }
    }
  }
  return Decoration.set(out, true);
}

/** The caret resting in a marked name shows its tip, when the user moved it there by keys. */
function caretTip(view: EditorView, names: readonly Span[]) {
  const head = view.state.selection.main.head;
  const span = names[firstFrom(names, head)];
  if (!span || head < span[0]) {
    hideTip('caret');
    return;
  }
  scheduleTip('caret', span, () => {
    const at = view.dom.isConnected && view.hasFocus ? view.coordsAtPos(span[0], 1) : null;
    const points = oddCodePoints(view.state.sliceDoc(...span));
    return at && { points, anchor: at };
  });
}

const over = (e: PointerEvent) => {
  overTip(e.target instanceof Element ? e.target : null);
};

export function oddMarks(doc: CodeDocument): Extension {
  const names = oddNamesOf(doc);
  if (names.length === 0) return [];
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      // The editor is in a shadow root: neither its scroll nor the pointer moving inside it
      // reaches the document.
      constructor(private readonly view: EditorView) {
        this.decorations = draw(view, names);
        view.scrollDOM.addEventListener('scroll', scrolledTip, { passive: true });
        view.dom.addEventListener('pointerover', over, { passive: true });
      }
      update(u: ViewUpdate) {
        if (u.viewportChanged) this.decorations = draw(u.view, names);
        if (u.focusChanged && !u.view.hasFocus) hideTip('caret');
        const byUser = u.transactions.some((tr) => tr.isUserEvent('select'));
        const byPointer = u.transactions.some((tr) => tr.isUserEvent('select.pointer'));
        if (u.selectionSet && byUser && !byPointer) {
          // After the update: reading coordinates is not allowed inside it.
          queueMicrotask(() => {
            caretTip(this.view, names);
          });
        }
      }
      destroy() {
        this.view.scrollDOM.removeEventListener('scroll', scrolledTip);
        this.view.dom.removeEventListener('pointerover', over);
        hideTip('caret');
        hideTip('pointer');
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
