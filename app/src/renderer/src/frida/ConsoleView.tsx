// The console of the live session (S5-06): what the scripts say, hostile as it is, as text.
import { defaultKeymap } from '@codemirror/commands';
import { EditorState, type Range } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightSpecialChars,
  keymap,
  ViewPlugin,
  type DecorationSet,
} from '@codemirror/view';
import { ArrowDownToLine, Copy, Maximize2, Minimize2, Trash2, X } from 'lucide-react';
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { selectionClass, theme } from '../code/code-editor';
import { copyText } from '../code/copy-text';
import { formatCount } from '../format';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { onCodeText } from '../ui/code-text';
import { cx, iconProps } from '../ui/cx';
import { EDITOR_SPECIALS } from '../ui/odd-chars';
import { OddName } from '../ui/OddName';
import { TextField } from '../ui/TextField';
import type { ConsoleStore } from './console-store';
import { isFiltered, type LevelFilter } from './console-text';
import type { LiveStore } from './live-store';
import type { ScriptsStore } from './scripts-store';
import { TerminalInput } from './TerminalInput';
import styles from './Console.module.css';

const s = strings.frida.console;

const look = EditorView.theme({
  '&': { backgroundColor: 'var(--color-bg-sunken)' },
  '.cm-line': { padding: '0 var(--space-5)' },
  // Only the hours are at the edge: a line of the app that began there, after a break or by its length,
  // could pass for another of the console, also for one of Forja's. In the look: what is copied is as it was.
  '.cm-line.con-first, .cm-line.con-under': { paddingLeft: 'calc(var(--space-5) + 10ch)' },
  '.cm-line.con-first': { textIndent: '-10ch' },
  '.con-time': { color: 'var(--color-fg-muted)' },
  '.con-script': { color: 'var(--color-fg-muted)' },
  '.con-link': { color: 'var(--color-accent-text)', textDecoration: 'underline', cursor: 'pointer' },
  '.con-note, .con-debug': { color: 'var(--color-fg-muted)' },
  '.con-warning': { color: 'var(--color-warning)' },
  '.con-error': { color: 'var(--color-danger)' },
  '.con-prompt': { color: 'var(--color-accent-text)' },
  '.con-input': { color: 'var(--color-fg-strong)' },
  '.con-string': { color: 'var(--syntax-string)' },
  '.con-number': { color: 'var(--syntax-number)' },
});

/** From what is on screen to the end. */
const distance = ({ scrollHeight, scrollTop, clientHeight }: HTMLElement): number =>
  scrollHeight - scrollTop - clientHeight;

const FIRST = Decoration.line({ class: 'con-first' });
const UNDER = Decoration.line({ class: 'con-under' });

/** Only what is on screen: a console may have a hundred thousand lines. */
function colours(store: ConsoleStore) {
  const make = (view: EditorView): DecorationSet => {
    const marks: Range<Decoration>[] = [];
    let last = -1;
    let lastLine = -1;
    for (const { from, to } of view.visibleRanges) {
      for (const { from: start, shown } of store.between(from, to)) {
        const end = Math.min(to, start + shown.text.length);
        for (let at = Math.max(from, start); at <= end; ) {
          const line = view.state.doc.lineAt(at);
          // Two pieces of one long line on screen.
          if (line.from > lastLine) marks.push((line.from === start ? FIRST : UNDER).range(line.from));
          lastLine = Math.max(lastLine, line.from);
          at = line.to + 1;
        }
        if (start <= last) continue;
        last = start;
        for (const part of shown.parts) {
          if (part.kind === 'info' || part.from === part.to) continue;
          marks.push(Decoration.mark({ class: `con-${part.kind}` }).range(start + part.from, start + part.to));
        }
      }
    }
    return Decoration.set(marks, true);
  };
  return ViewPlugin.fromClass(
    class {
      marks: DecorationSet;
      constructor(view: EditorView) {
        this.marks = make(view);
      }
      update(update: { docChanged: boolean; viewportChanged: boolean; view: EditorView }) {
        if (update.docChanged || update.viewportChanged) this.marks = make(update.view);
      }
    },
    { decorations: (plugin) => plugin.marks },
  );
}

interface ConsoleViewProps {
  readonly live: LiveStore;
  readonly scripts: ScriptsStore;
  /** A line of a script, from what it said. */
  readonly onPlace: (script: string, line: number, column: number | null) => void;
  /** Esc in it. */
  readonly onLeave: () => void;
}

export function ConsoleView({ live, scripts, onPlace, onLeave }: ConsoleViewProps) {
  const store = live.console;
  const { filter, total, shown, gone, scripts: heard } = useSyncExternalStore(store.subscribe, store.snapshot);
  const { full, saved, live: now } = useSyncExternalStore(live.subscribe, live.snapshot);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [typed, setTyped] = useState(filter.text);
  const [copied, setCopied] = useState<string | null>(null);
  const wanted = useDeferredValue(typed);
  const act = useRef({ onPlace, onLeave });
  useLayoutEffect(() => {
    act.current = { onPlace, onLeave };
  });

  // "Clear" takes the filter off too.
  const [seen, setSeen] = useState(filter.text);
  if (seen !== filter.text) {
    setSeen(filter.text);
    if (filter.text === '') setTyped('');
  }
  useEffect(() => {
    if (wanted === store.snapshot().filter.text) return;
    const timer = setTimeout(() => {
      store.setFilter({ text: wanted });
    }, 150);
    return () => {
      clearTimeout(timer);
    };
  }, [store, wanted]);

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => {
      setCopied(null);
    }, 3000);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);

  useLayoutEffect(() => {
    if (!host.current) return;
    // As the code's: in a shadow root its styles go where the CSP lets them.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const goTo = (pos: number, onLink: boolean): boolean => {
      const found = store.at(pos);
      const { script, line, column } = found?.line ?? {};
      if (!found || !script || line == null) return false;
      const link = found.shown.parts.find((p) => p.kind === 'link');
      if (onLink && !(link && pos >= found.from + link.from && pos <= found.from + link.to)) return false;
      act.current.onPlace(script.id, line, column ?? null);
      return true;
    };
    const toEdge = (v: EditorView, anchor: number): boolean => {
      v.dispatch({ selection: { anchor }, scrollIntoView: true });
      return true;
    };
    // Who leaves the end is the user: with the wheel, the caret put elsewhere or the scrollbar. The
    // editor also moves by itself, as it learns how tall the lines are.
    let held = false;
    // It has been seen away from the end. Left just now, a late event still finds it there.
    let away = false;
    // Until it is there for some frames: each may find lines that are taller than it thought.
    let frame = 0;
    const settle = (still = 0) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const scroller = view.current?.scrollDOM;
        if (!scroller || !store.follow) return;
        const short = distance(scroller) > 1;
        if (short) scroller.scrollTop = scroller.scrollHeight;
        if (short || still < 5) settle(short ? 0 : still + 1);
      });
    };
    const release = () => {
      if (!held) return;
      held = false;
      store.follow = view.current !== null && distance(view.current.scrollDOM) < 8;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    const shown = store.show(root, [
      EditorState.readOnly.of(true),
      EditorView.lineWrapping,
      drawSelection(),
      selectionClass,
      highlightSpecialChars({ specialChars: EDITOR_SPECIALS }),
      EditorView.contentAttributes.of({
        'aria-label': s.label,
        'aria-readonly': 'true',
        // It is one already, but not all that read the page know it.
        tabindex: '0',
      }),
      // Over the look of the code.
      look,
      theme,
      colours(store),
      EditorView.domEventHandlers({
        beforeinput: (e) => {
          e.preventDefault();
          return true;
        },
        click: (e, v) => {
          const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
          return pos !== null && v.state.selection.main.empty && goTo(pos, true);
        },
      }),
      EditorView.domEventObservers({
        wheel: (e) => {
          if (e.deltaY < 0) store.follow = false;
        },
        pointerdown: () => {
          // Nothing moves under the pointer while it is down.
          held = true;
          store.follow = false;
        },
        // Back at the end: it is followed again.
        scroll: (_e, v) => {
          if (distance(v.scrollDOM) >= 8) away = !store.follow;
          else if (away && !held) {
            away = false;
            store.follow = true;
          }
        },
      }),
      keymap.of([
        { key: 'Enter', run: (v) => goTo(v.state.selection.main.head, false) },
        {
          key: 'Escape',
          run: (v) => {
            if (v.state.selection.main.empty) act.current.onLeave();
            else v.dispatch({ selection: { anchor: v.state.selection.main.head } });
            return true;
          },
        },
        // Theirs do nothing if the caret is there already, though what is looked at is not.
        { key: 'Mod-Home', run: (v) => toEdge(v, 0) },
        { key: 'Mod-End', run: (v) => toEdge(v, v.state.doc.length) },
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet && !u.docChanged && !held) {
          store.follow = u.state.doc.lineAt(u.state.selection.main.head).to === u.state.doc.length;
        }
        if (u.docChanged && store.follow) settle();
      }),
    ]);
    view.current = shown.view;
    // Its place got smaller, say: the end is still what is looked at.
    const resized = new ResizeObserver(() => {
      if (store.follow) settle();
    });
    resized.observe(host.current);
    const unsubscribe = onCodeText(() => {
      view.current?.requestMeasure();
    });
    return () => {
      unsubscribe();
      resized.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      view.current = null;
      shown.stop();
    };
  }, [store]);

  const copy = () => {
    const state = view.current?.state;
    const { from, to, empty } = state?.selection.main ?? { from: 0, to: 0, empty: true };
    const text = empty || !state ? store.doc.toString() : state.sliceDoc(from, to);
    setCopied(copyText(text) ? s.copied : s.notCopied);
  };

  const count = isFiltered(filter)
    ? s.some(formatCount(shown), formatCount(total))
    : total === 1
      ? s.oneLine
      : s.lines(formatCount(total));

  return (
    <section className={cx(styles.console)} aria-label={s.title}>
      <div className={cx(styles.head)}>
        <h2 className={cx(styles.title)}>{s.title}</h2>
        <span className={cx(styles.meta)}>
          {count}
          {gone > 0 && `, ${s.gone(formatCount(gone))}`}
        </span>
        <span className={cx(styles.said)} role="status">
          {copied}
        </span>
        <span className={cx(styles.grow)} />
        <div className={cx(styles.filter)}>
          <TextField
            label={s.filter}
            hideLabel
            placeholder={s.placeholder}
            value={typed}
            onChange={setTyped}
            spellCheck="false"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && typed !== '') setTyped('');
              else e.continuePropagation();
            }}
          />
        </div>
        <select
          className={cx(styles.pick)}
          aria-label={s.level}
          value={filter.level}
          onChange={(e) => {
            store.setFilter({ level: e.target.value as LevelFilter });
          }}
        >
          <option value="all">{s.allLevels}</option>
          <option value="warning">{s.warnings}</option>
          <option value="error">{s.errors}</option>
        </select>
        <select
          className={cx(styles.pick)}
          aria-label={s.script}
          value={filter.script ?? ''}
          disabled={heard.size === 0}
          onChange={(e) => {
            store.setFilter({ script: e.target.value || null });
          }}
        >
          <option value="">{s.allScripts}</option>
          {[...heard].map(([id, file]) => (
            <option key={id} value={id}>
              {file}
            </option>
          ))}
        </select>
        <IconButton label={s.copy} isDisabled={shown === 0} onPress={copy}>
          <Copy {...iconProps} />
        </IconButton>
        <IconButton label={s.save} isDisabled={total === 0} onPress={() => void live.save(scripts)}>
          <ArrowDownToLine {...iconProps} />
        </IconButton>
        <IconButton
          label={s.clear}
          isDisabled={total === 0}
          onPress={() => {
            live.clear();
          }}
        >
          <Trash2 {...iconProps} />
        </IconButton>
        <IconButton
          label={full ? s.notFull : s.full}
          onPress={() => {
            live.layout({ full: !full });
          }}
        >
          {full ? <Minimize2 {...iconProps} /> : <Maximize2 {...iconProps} />}
        </IconButton>
      </div>
      <div role="status">
        {saved && (
          <div className={cx(styles.saved)}>
            <span className={cx(styles.savedText)}>
              <OddName text={'file' in saved ? s.saved(saved.file) : s.notSaved(saved.failed)} />
            </span>
            {'file' in saved && (
              <Button
                variant="ghost"
                onPress={() => {
                  live.showSaved();
                }}
              >
                {s.show}
              </Button>
            )}
            <IconButton
              label={s.dismiss}
              onPress={() => {
                live.forgetSaved();
              }}
            >
              <X {...iconProps} />
            </IconButton>
          </div>
        )}
      </div>
      <div ref={host} className={cx(styles.text)} />
      {now.session.state === 'attached' && (
        <TerminalInput store={live.terminal} app={now.session.app} loaded={now.loaded} scripts={scripts} onLeave={onLeave} />
      )}
    </section>
  );
}
