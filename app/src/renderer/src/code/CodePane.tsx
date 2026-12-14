import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { TreeNode } from '@shared/protocol';
import { packageName } from '../format';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { isRestoringFocus } from '../ui/focus-restore';
import type { CodeDocument } from './code-editor';
import { classPath, declarationOf } from './code-model';
import styles from './CodePane.module.css';
import { CodeView, type CodeViewHandle } from './CodeView';
import { useClassCode, type ShownCode } from './useClassCode';

/** Where the class on screen lives: its package, then the classes down to it. */
function Crumbs({ node, names }: { readonly node: TreeNode; readonly names: readonly string[] }) {
  const parts = [packageName(node.id) || strings.workbench.defaultPackage, ...names];
  return (
    <nav className={cx(styles.crumbs)} aria-label={strings.code.location}>
      <ol className={cx(styles.path, 'ident')}>
        {parts.map((part, i) => (
          <li key={i} className={cx(styles.part, i === parts.length - 1 && styles.here)}>
            {i > 0 && <ChevronRight {...iconProps} size={12} className={cx(styles.sep)} />}
            <span className={cx(styles.name)}>{part}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Keys that do nothing by themselves: holding one is not the user doing something. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/** The code of a class that arrived, ready for the editor. */
function useDocument(shown: ShownCode | null) {
  return useMemo(() => {
    if (!shown || !('result' in shown)) return null;
    const { node, result } = shown;
    const names = classPath(result.code, result.annotations, node.id);
    const doc: CodeDocument = {
      code: result.code,
      annotations: result.annotations,
      label: strings.code.label(names.at(-1) ?? node.name),
    };
    // An inner class shares its top-level class's code: show it where it is declared.
    const reveal = node.id === result.classId ? null : declarationOf(result.annotations, node.id);
    return { node, names, doc, reveal };
  }, [shown]);
}

interface CodePaneProps {
  readonly node: TreeNode | null;
  /** How many times a class has been opened from the tree: each time, the focus comes here. */
  readonly opening: number;
  /** Esc in the pane: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

/**
 * The main area: the code of the class opened from the tree (S1-10). It keeps showing the last
 * class until the next one arrives; only a slow one replaces it with "Decompiling…".
 *
 * Opening a class moves the focus here once its code, or the reason there is none, is on screen
 * (S1-14), unless the user moved it meanwhile: a key, a click, or a focus move that is not the
 * app's own (a screen reader moves it without keys). Then it stays where they put it, except
 * nowhere (<body>) or already in this pane. The tree putting back a focus it lost by itself, when
 * it rebuilds the focused row, is not the user: the focus still follows the class.
 */
export function CodePane({ node, opening, onLeave }: CodePaneProps) {
  const code = useClassCode(node);
  const ready = useDocument(code.shown);
  const view = useRef<CodeViewHandle>(null);
  const failureBox = useRef<HTMLDivElement>(null);

  const pane = useRef<HTMLElement>(null);
  // A class opened (or retried) and not on screen yet; `moved` once the user moves the focus.
  const awaiting = useRef<{ moved: boolean } | null>(null);
  useEffect(() => {
    const userActs = (e: Event) => {
      if (!awaiting.current) return;
      if (e instanceof KeyboardEvent && (e.repeat || MODIFIERS.has(e.key))) return;
      if (e.type === 'focusin') {
        const into = e.target instanceof Node && pane.current?.contains(e.target) === true;
        if (into || isRestoringFocus()) return;
      }
      awaiting.current.moved = true;
    };
    const events = ['keydown', 'pointerdown', 'focusin'];
    for (const type of events) window.addEventListener(type, userActs, true);
    return () => {
      for (const type of events) window.removeEventListener(type, userActs, true);
    };
  }, []);
  const seenOpening = useRef(opening);
  const arrived = node && !code.pending && code.shown?.node === node ? code.shown : null;
  useEffect(() => {
    if (opening !== seenOpening.current) {
      seenOpening.current = opening;
      awaiting.current = { moved: false };
    }
    const wait = awaiting.current;
    if (!wait || !arrived) return;
    awaiting.current = null;
    const now = document.activeElement;
    const nowhere = now === null || now === document.body;
    if (wait.moved && !nowhere && !pane.current?.contains(now)) return;
    if ('error' in arrived) failureBox.current?.querySelector('button')?.focus();
    else view.current?.focus();
  }, [opening, arrived]);

  // Esc goes back to the tree, unless something inside used it first: the search panel closing,
  // or the code dropping its selection.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.defaultPrevented) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
  };

  if (!node) {
    return (
      <div className={cx(styles.empty)}>
        <p className={cx(styles.hint)}>{strings.workbench.placeholder}</p>
      </div>
    );
  }

  const decompiling = code.pending !== null && code.slow;
  const failure = !decompiling && code.shown && 'error' in code.shown ? code.shown : null;
  const onScreen = decompiling ? node : (code.shown?.node ?? node);
  const names = !decompiling && ready ? ready.names : [onScreen.name];

  let body;
  if (decompiling) {
    body = (
      <div className={cx(styles.status)} role="status">
        <p className={cx(styles.statusTitle)}>
          {strings.code.decompiling(node.name)}
        </p>
        <p className={cx(styles.hint)}>{strings.code.slowHint}</p>
      </div>
    );
  } else if (failure) {
    body = (
      <div ref={failureBox} className={cx(styles.status)} role="alert">
        <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
        <p className={cx(styles.statusTitle)}>{strings.code.failed(failure.node.name)}</p>
        <p className={cx(styles.hint)}>{failure.error}</p>
        <Button
          onPress={() => {
            awaiting.current = { moved: false };
            code.retry();
          }}
        >
          {strings.code.retry}
        </Button>
      </div>
    );
  } else if (ready) {
    body = <CodeView ref={view} doc={ready.doc} reveal={ready.reveal} />;
  }

  return (
    <section
      ref={pane}
      className={cx(styles.pane)}
      aria-label={strings.code.region}
      onKeyDown={onKeyDown}
    >
      <Crumbs node={onScreen} names={names} />
      <div className={cx(styles.body)}>{body}</div>
    </section>
  );
}
