// The tip with what a symbol is (S2-13): when the pointer rests on its name, or with I at the
// caret. CodeMirror keeps it while the pointer is on the name or in the tip.
import type { EditorState, Extension } from '@codemirror/state';
import {
  activateHover,
  closeHoverTooltips,
  EditorView,
  hoverTooltip,
  repositionTooltips,
  type Tooltip,
} from '@codemirror/view';
import type { CodeAnnotation } from '@shared/protocol';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { TIP_DELAY_MS } from '../ui/odd-tip';
import type { CodeActions, CodeDocument } from './code-editor';
import { annotationAt } from './code-model';
import { linesOf, localLines } from './symbol-info';

/** The symbol whose name has the character on that side of `pos`: at its ends, only inside it. */
function nameAt(doc: CodeDocument, pos: number, side: -1 | 1): CodeAnnotation | null {
  const a = annotationAt(doc.annotations, pos);
  if (!a || a[2] === 'package') return null;
  return pos === (side > 0 ? a[1] : a[0]) ? null : a;
}

const selected = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((r) => !r.empty && r.from < to && r.to > from);

/** How many tips are on screen. The editor is in a shadow root: the document cannot find them. */
let shown = 0;
export const symbolTipShown = (): boolean => shown > 0;

export function symbolTip(doc: CodeDocument, describe: CodeActions['describe']): Extension {
  /** The button is down, or was and the pointer has not moved since: selecting or clicking. */
  let pressed = false;
  /** While `I` opens it: the selection does not matter then. */
  let asking = false;
  /** The last tip was opened with I. */
  let byKeyOpen = false;

  /** `waiting` is what it says until `answer` comes. */
  const tip = (
    from: number,
    to: number,
    waiting: readonly string[],
    answer: Promise<readonly string[]> | null,
    stop?: () => void,
  ): Tooltip => {
    const byKey = asking;
    byKeyOpen = asking;
    return {
      pos: from,
      end: to,
      above: true,
      create: (view) => {
        const dom = document.createElement('div');
        dom.className = 'cm-symbol-tip';
        dom.setAttribute('role', 'tooltip');
        const paint = (lines: readonly string[]) => {
          dom.replaceChildren(
            ...lines.map((text) => {
              const row = document.createElement('div');
              row.textContent = text;
              return row;
            }),
          );
        };
        const say = (lines: readonly string[]) => {
          // The pointer's tip is not read: who listens to the code asks for it with I.
          if (byKey) view.dispatch({ effects: EditorView.announce.of(lines.join('. ')) });
        };
        paint(waiting);
        let live = true;
        let waits = answer !== null;
        if (answer) {
          void answer.then((lines) => {
            waits = false;
            if (!live) return;
            paint(lines);
            repositionTooltips(view);
            say(lines);
          });
        } else {
          // Not during the update that creates it.
          queueMicrotask(() => {
            if (live) say(waiting);
          });
        }
        // On the window: the focus may be anywhere, and Esc closes only the tip.
        const onKey = (e: KeyboardEvent) => {
          if (e.key !== 'Escape' || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
          e.preventDefault();
          e.stopPropagation();
          view.dispatch({ effects: closeHoverTooltips });
        };
        window.addEventListener('keydown', onKey, true);
        shown++;
        return {
          dom,
          destroy: () => {
            live = false;
            shown--;
            if (waits) stop?.();
            window.removeEventListener('keydown', onKey, true);
          },
        };
      },
    };
  };

  const hover = hoverTooltip(
    (view, pos, side) => {
      if (!asking && pressed) return null;
      const a = nameAt(doc, pos, side);
      if (!a) return asking ? tip(pos, pos, [strings.code.symbol.none], null) : null;
      const [from, to, kind, id] = a;
      if (!asking && selected(view.state, from, to)) return null;
      if (kind === 'local') {
        const lines = localLines(doc.code, doc.annotations, id);
        if (lines) return tip(from, to, lines, null);
        // With I there is always an answer.
        return asking
          ? tip(from, to, [doc.code.slice(from, to), strings.code.symbol.noDeclaration], null)
          : null;
      }
      const name = doc.code.slice(from, to);
      const { found, stop } = describe(id);
      const answer = found.then((node) => linesOf(name, id, node));
      return tip(from, to, linesOf(name, id, null).slice(0, 1), answer, stop);
    },
    { hideOnChange: true, hoverTime: TIP_DELAY_MS },
  );

  const close = (view: EditorView) => {
    if (view.state.field(hover.active).length > 0) view.dispatch({ effects: closeHoverTooltips });
  };

  return [
    hover,
    EditorView.domEventHandlers({
      mousedown(_e, view) {
        pressed = true;
        close(view);
        return false;
      },
      mousemove(e) {
        if (e.buttons === 0) pressed = false;
        return false;
      },
      keydown(e, view) {
        if (!matches(e, 'symbolInfo')) return false;
        e.preventDefault();
        if (e.repeat) return true;
        if (byKeyOpen && view.state.field(hover.active).length > 0) {
          close(view);
          return true;
        }
        const head = view.state.selection.main.head;
        const a = annotationAt(doc.annotations, head);
        // The caret may have been scrolled away, and the tip would open out of sight.
        view.dispatch({ effects: EditorView.scrollIntoView(head) });
        asking = true;
        try {
          activateHover(view, a ? a[0] : head, 1, { tooltip: hover, until: (tr) => !!tr.selection });
        } finally {
          asking = false;
        }
        return true;
      },
      blur(_e, view) {
        if (byKeyOpen) close(view);
        return false;
      },
    }),
  ];
}
