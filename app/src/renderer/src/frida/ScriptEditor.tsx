// The editor of a script (S5-05): JavaScript, with the look of the code. What it says is the
// store's: each key goes there, and what comes from outside goes in as one more step to undo.
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { onCodeText } from '../ui/code-text';
import { selectionClass, theme } from '../code/code-editor';
import { javascript } from '../code/javascript';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { EDITOR_SPECIALS } from '../ui/odd-chars';
import { difference } from './difference';
import { plain, textOf, type ScriptsStore } from './scripts-store';
import styles from './Scripts.module.css';

const KEPT = { history: historyField };

export interface ScriptEditorHandle {
  focus(): void;
}

interface ScriptEditorProps {
  readonly ref?: Ref<ScriptEditorHandle>;
  readonly store: ScriptsStore;
  readonly id: string;
  readonly file: string;
  readonly text: string;
  readonly reveal: { readonly id: string; readonly at: number } | null;
  /** Esc. */
  readonly onLeave: () => void;
}

export function ScriptEditor({ ref, store, id, file, text, reveal, onLeave }: ScriptEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const leave = useRef(onLeave);
  useLayoutEffect(() => {
    leave.current = onLeave;
  });

  // One editor for each script: its undo is not of another.
  useLayoutEffect(() => {
    if (!host.current) return;
    // As the code's: in a shadow root its styles go where the CSP lets them.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const extensions = [
      theme,
      lineNumbers(),
      history(),
      drawSelection(),
      selectionClass,
      // A script may come from someone else: nothing in it is out of sight, nor beyond the edge.
      highlightSpecialChars({ specialChars: EDITOR_SPECIALS }),
      EditorView.lineWrapping,
      highlightActiveLine(),
      highlightActiveLineGutter(),
      bracketMatching(),
      indentOnInput(),
      javascript(),
      EditorView.contentAttributes.of(() => ({
        'aria-label': strings.scripts.editor(store.item(id)?.state.file ?? ''),
      })),
      keymap.of([
        {
          key: 'Escape',
          run: (v) => {
            if (!v.state.selection.main.empty || v.state.selection.ranges.length > 1) {
              v.dispatch({ selection: { anchor: v.state.selection.main.head } });
            } else leave.current();
            return true;
          },
        },
        ...historyKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) store.type(id, u.state.doc.toString());
      }),
    ];
    const kept = store.editors.get(id);
    const start = store.startOf(id);
    const state = kept
      ? EditorState.fromJSON(kept, { extensions }, KEPT)
      : EditorState.create({ doc: start, extensions });
    const created = new EditorView({ parent: root, root, state });
    const onBlur = () => void store.write(id);
    created.contentDOM.addEventListener('blur', onBlur);
    created.scrollDOM.addEventListener('focus', () => {
      created.focus();
    });
    view.current = created;
    const unsubscribe = onCodeText(() => {
      created.requestMeasure();
    });
    return () => {
      unsubscribe();
      if (store.item(id)) store.editors.set(id, created.state.toJSON(KEPT));
      created.destroy();
      view.current = null;
    };
  }, [store, id]);

  // Its name is asked for at each update.
  useEffect(() => {
    view.current?.dispatch({});
  }, [file]);

  // From another program, or a hook added: what is typed is what the store has already.
  useLayoutEffect(() => {
    const current = view.current;
    const item = store.item(id);
    const now = item ? textOf(item) : null;
    if (!current || now === null) return;
    const change = difference(current.state.doc.toString(), plain(now));
    if (change) current.dispatch({ changes: change });
  }, [store, id, text]);

  useEffect(() => {
    const current = view.current;
    if (!current || reveal?.id !== id) return;
    const at = Math.min(reveal.at, current.state.doc.length);
    current.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 40 }),
    });
    current.focus();
    store.revealed();
  }, [store, id, reveal]);

  useImperativeHandle(ref, () => ({
    focus: () => {
      view.current?.focus();
    },
  }));

  return <div ref={host} className={cx(styles.editor)} />;
}
