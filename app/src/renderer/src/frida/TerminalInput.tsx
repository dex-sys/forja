// Where the user talks to the app (S5-10): JavaScript, a function of a script or a message. Only what
// is written here and confirmed with Enter goes to it.
import { defaultKeymap, history, historyKeymap, insertNewlineAndIndent } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightSpecialChars, keymap, placeholder } from '@codemirror/view';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LoadedScript } from '@shared/frida';
import { selectionClass, theme } from '../code/code-editor';
import { javascript } from '../code/javascript';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { onCodeText } from '../ui/code-text';
import { cx } from '../ui/cx';
import { Kbd, Shortcut } from '../ui/Kbd';
import { EDITOR_SPECIALS } from '../ui/odd-chars';
import { PROMPT } from './console-text';
import type { ScriptsStore } from './scripts-store';
import { common, MODES, type Mode, type TerminalStore } from './terminal-store';
import styles from './Terminal.module.css';

const s = strings.frida.terminal;

const look = EditorView.theme({
  '&': { backgroundColor: 'transparent' },
  '.cm-scroller': { maxHeight: '132px' },
  '.cm-content': { padding: '0' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--color-fg-muted)' },
});

const HINTS = { run: s.placeholder, call: s.argsPlaceholder, post: s.messagePlaceholder };

interface Choice {
  readonly names: readonly string[];
  readonly at: number;
  /** Where the name begins, and where it goes on screen. */
  readonly from: number;
  readonly left: number;
}

interface TerminalInputProps {
  readonly store: TerminalStore;
  readonly app: string;
  readonly loaded: readonly LoadedScript[];
  readonly scripts: ScriptsStore;
  /** Esc in it. */
  readonly onLeave: () => void;
}

export function TerminalInput({ store, app, loaded, scripts: scriptsStore, onLeave }: TerminalInputProps) {
  const { mode, place, functions, chosen, waiting, refused, back } = useSyncExternalStore(store.subscribe, store.snapshot);
  const { items } = useSyncExternalStore(scriptsStore.subscribe, scriptsStore.snapshot);
  const fileOf = (id: string) => items.find((i) => i.state.id === id)?.state.file ?? id;
  // One that is going in again does not say what it has: the chosen one is there all the same.
  const some = functions
    .map(({ script, names }) => ({ script, names: names ?? (chosen?.script === script ? [chosen.name] : []) }))
    .filter((f) => f.names.length > 0);
  return (
    <div className={cx(styles.terminal)}>
      <div className={cx(styles.bar)}>
        <select
          className={cx(styles.pick)}
          aria-label={s.mode}
          value={mode}
          onChange={(e) => {
            store.setMode(e.target.value as Mode);
          }}
        >
          {MODES.map((m) => (
            <option key={m} value={m}>
              {s.modes[m]}
            </option>
          ))}
        </select>
        {mode === 'call' ? (
          <select
            className={cx(styles.pick)}
            aria-label={s.fn}
            value={chosen ? JSON.stringify([chosen.script, chosen.name]) : ''}
            onPointerEnter={() => void store.look()}
            onFocus={() => void store.look()}
            onChange={(e) => {
              const [script = '', name = ''] = JSON.parse(e.target.value) as string[];
              store.choose({ script, name });
            }}
          >
            {!chosen && <option value="">{some.length > 0 ? s.choose : s.noFunctions}</option>}
            {some.map(({ script, names }) => (
              <optgroup key={script} label={fileOf(script)}>
                {names.map((name) => (
                  <option key={name} value={JSON.stringify([script, name])}>
                    {name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        ) : (
          <select
            className={cx(styles.pick)}
            aria-label={s.place}
            value={place ?? ''}
            onChange={(e) => {
              store.setPlace(e.target.value || null);
            }}
          >
            <option value="">{mode === 'run' ? s.own : s.toOwn}</option>
            {loaded.map(({ id, busy }) => (
              <option key={id} value={id} disabled={busy}>
                {mode === 'run' ? s.inScript(fileOf(id)) : s.toScript(fileOf(id))}
              </option>
            ))}
          </select>
        )}
        <span className={cx(styles.said)} role="status" data-wrong={refused !== null || undefined}>
          {refused ?? (waiting && <span className={cx(styles.waiting)}>{s.waiting}</span>)}
        </span>
        {waiting ? (
          <span className={cx(styles.waiting)}>
            <Button
              variant="ghost"
              onPress={() => {
                store.giveUp();
              }}
            >
              {s.stop}
            </Button>
          </span>
        ) : (
          refused === null && (
            <span className={cx(styles.hints)} aria-hidden="true">
              {mode === 'run' && (
                <span>
                  <Kbd>Tab</Kbd> {s.hints.complete}
                </span>
              )}
              <span>
                <Kbd>↑</Kbd> {s.hints.history}
              </span>
              <span>
                <Shortcut keys={['Shift', 'Enter']} /> {s.hints.line}
              </span>
            </span>
          )
        )}
      </div>
      <Line
        key={mode}
        store={store}
        mode={mode}
        before={`${{ run: app, call: chosen?.name ?? s.fn, post: s.message }[mode]} ${PROMPT}`}
        back={back}
        onLeave={onLeave}
      />
    </div>
  );
}

interface LineProps {
  readonly store: TerminalStore;
  readonly mode: Mode;
  readonly before: string;
  readonly back: { readonly text: string } | null;
  readonly onLeave: () => void;
}

function Line({ store, mode, before, back, onLeave }: LineProps) {
  const host = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [none, setNone] = useState(false);
  const now = useRef({ choice, onLeave });
  useLayoutEffect(() => {
    now.current = { choice, onLeave };
  });

  const accept = (v: EditorView, name: string, from: number) => {
    v.dispatch({
      changes: { from, to: v.state.selection.main.head, insert: name },
      selection: { anchor: from + name.length },
      scrollIntoView: true,
    });
  };

  const complete = async (v: EditorView) => {
    const { head } = v.state.selection.main;
    const { doc } = v.state;
    const names = await store.names(v.state.sliceDoc(0, head));
    // What was written meanwhile is something else.
    if (view.current !== v || v.state.doc !== doc || v.state.selection.main.head !== head) return;
    const [first] = names;
    setNone(first === undefined);
    if (first === undefined) return;
    let from = head;
    while (from > 0 && /[\p{ID_Continue}$]/u.test(v.state.sliceDoc(from - 1, from))) from--;
    const start = names.length === 1 ? first : common(names);
    if (start.length > head - from) accept(v, start, from);
    if (names.length === 1) return;
    const at = v.coordsAtPos(from);
    const box = line.current?.getBoundingClientRect();
    setChoice({ names, at: 0, from, left: at && box ? Math.max(0, Math.min(at.left - box.left, box.width - 260)) : 0 });
  };

  useLayoutEffect(() => {
    if (!host.current) return;
    // As the code's: in a shadow root its styles go where the CSP lets them.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const step = (by: number) => {
      const { choice: open } = now.current;
      if (!open) return false;
      const all = open.names.length;
      setChoice({ ...open, at: (open.at + by + all) % all });
      return true;
    };
    const go = (v: EditorView, by: -1 | 1) => {
      if (step(by)) return true;
      const { doc, selection } = v.state;
      const at = doc.lineAt(selection.main.head).number;
      if (!selection.main.empty || at !== (by < 0 ? 1 : doc.lines)) return false;
      const text = store.move(by);
      if (text !== null) {
        v.dispatch({ changes: { from: 0, to: doc.length, insert: text }, selection: { anchor: text.length }, scrollIntoView: true });
      }
      return true;
    };
    const created = new EditorView({
      parent: root,
      root,
      state: EditorState.create({
        doc: store.text,
        selection: { anchor: store.text.length },
        extensions: [
          look,
          theme,
          history(),
          drawSelection(),
          selectionClass,
          // What is pasted may come from someone else.
          highlightSpecialChars({ specialChars: EDITOR_SPECIALS }),
          EditorView.lineWrapping,
          bracketMatching(),
          indentOnInput(),
          javascript(),
          placeholder(HINTS[mode]),
          EditorView.contentAttributes.of({ 'aria-label': s.label }),
          keymap.of([
            {
              key: 'Enter',
              run: (v) => {
                const { choice: open } = now.current;
                const name = open?.names[open.at];
                if (open && name !== undefined) accept(v, name, open.from);
                else if (store.submit(v.state.doc.toString())) {
                  v.dispatch({ changes: { from: 0, to: v.state.doc.length } });
                }
                return true;
              },
              shift: insertNewlineAndIndent,
            },
            {
              key: 'Tab',
              run: (v) => {
                if (step(1)) return true;
                const { head, empty } = v.state.selection.main;
                // With nothing to complete it goes on to what is next, as everywhere.
                if (mode !== 'run' || !empty || !/\S$/.test(v.state.sliceDoc(0, head))) return false;
                void complete(v);
                return true;
              },
              shift: () => step(-1),
            },
            { key: 'ArrowUp', run: (v) => go(v, -1) },
            { key: 'ArrowDown', run: (v) => go(v, 1) },
            {
              key: 'Ctrl-c',
              run: (v) => {
                if (!v.state.selection.main.empty) return false;
                if (store.snapshot().waiting) store.giveUp();
                else v.dispatch({ changes: { from: 0, to: v.state.doc.length } });
                return true;
              },
            },
            {
              key: 'Escape',
              run: (v) => {
                if (now.current.choice) setChoice(null);
                else if (!v.state.selection.main.empty) {
                  v.dispatch({ selection: { anchor: v.state.selection.main.head } });
                } else now.current.onLeave();
                return true;
              },
            },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) store.type(u.state.doc.toString());
            if (u.docChanged || u.selectionSet) {
              setChoice(null);
              setNone(false);
            }
          }),
          EditorView.domEventHandlers({
            blur: () => {
              setChoice(null);
            },
          }),
        ],
      }),
    });
    view.current = created;
    const unsubscribe = onCodeText(() => {
      created.requestMeasure();
    });
    return () => {
      unsubscribe();
      created.destroy();
      view.current = null;
    };
    // `complete` only uses what is in the refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, mode]);

  // Unless something else is being written.
  useLayoutEffect(() => {
    if (back && view.current?.state.doc.length === 0) {
      view.current.dispatch({ changes: { from: 0, insert: back.text }, selection: { anchor: back.text.length } });
    }
  }, [back]);

  const chosen = choice?.names[choice.at];
  return (
    <div ref={line} className={cx(styles.line)}>
      <span className={cx(styles.prompt)}>{before}</span>
      <div ref={host} className={cx(styles.input)} />
      {choice && (
        <ul className={cx(styles.names)} role="listbox" aria-label={s.completions} style={{ left: choice.left }}>
          {choice.names.map((name, i) => (
            <li
              key={name}
              role="option"
              aria-selected={i === choice.at}
              ref={i === choice.at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              // The editor keeps the focus.
              onPointerDown={(e) => {
                e.preventDefault();
                if (view.current) accept(view.current, name, choice.from);
              }}
            >
              {name}
            </li>
          ))}
        </ul>
      )}
      {/* The list is out of the editor, that has the focus: it is read out from here. */}
      <span className={cx(styles.unseen)} role="status">
        {choice && chosen !== undefined ? s.completion(chosen, choice.at + 1, choice.names.length) : none ? s.nothing : ''}
      </span>
    </div>
  );
}
