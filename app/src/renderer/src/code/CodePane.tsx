import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { TreeNode } from '@shared/protocol';
import { packageName } from '../format';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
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
 * Opening a class moves the focus to this pane at once (S1-14), and into the code, or to "Try
 * again", once that is on screen. Only where the focus is decides: if the user took it somewhere
 * else meanwhile, by whatever means, it stays there. Nothing guesses what the user meant.
 */
export function CodePane({ node, opening, onLeave }: CodePaneProps) {
  const code = useClassCode(node);
  const ready = useDocument(code.shown);
  const view = useRef<CodeViewHandle>(null);
  const failureBox = useRef<HTMLDivElement>(null);

  const pane = useRef<HTMLElement>(null);
  // A class opened (or retried) whose code is not on screen yet.
  const awaiting = useRef(false);
  // The focus left this pane because the element holding it was removed (the old code giving
  // way to "Decompiling…", say): still the pane's to give. A click on plain text elsewhere also
  // leaves it nowhere, but that is the user's doing, so only a removal counts. Native listeners:
  // React does not dispatch the blur of an element it is removing.
  const lostHere = useRef(false);
  useEffect(() => {
    let inPane = false;
    const onFocusIn = (e: FocusEvent) => {
      inPane = e.target instanceof Node && pane.current?.contains(e.target) === true;
      lostHere.current = false;
    };
    const onFocusOut = (e: FocusEvent) => {
      const { target } = e;
      if (e.relatedTarget !== null || !inPane || !(target instanceof Node)) return;
      // Chromium fires the blur before it detaches the element: look once it is done, and only
      // if nothing took the focus since.
      queueMicrotask(() => {
        const now = document.activeElement;
        if (!target.isConnected && (now === null || now === document.body)) lostHere.current = true;
      });
    };
    window.addEventListener('focusin', onFocusIn, true);
    window.addEventListener('focusout', onFocusOut, true);
    return () => {
      window.removeEventListener('focusin', onFocusIn, true);
      window.removeEventListener('focusout', onFocusOut, true);
    };
  }, []);
  // Opening or retrying: the pane holds the focus (it stays on screen) until the code is there.
  const takeFocus = () => {
    awaiting.current = true;
    pane.current?.focus();
  };
  const seenOpening = useRef(opening);
  const arrived = node && !code.pending && code.shown?.node === node ? code.shown : null;
  useEffect(() => {
    if (opening !== seenOpening.current) {
      seenOpening.current = opening;
      takeFocus();
    }
    if (!awaiting.current || !arrived) return;
    awaiting.current = false;
    const now = document.activeElement;
    const ours =
      pane.current?.contains(now) === true ||
      ((now === null || now === document.body) && lostHere.current);
    if (!ours) return;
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
            code.retry();
            takeFocus();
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
      // Focusable from code only: it holds the focus while a class decompiles (no ring, like
      // the editor: the design system's exception for the code, confirmed by the PO).
      tabIndex={-1}
      className={cx(styles.pane)}
      aria-label={strings.code.region}
      onKeyDown={onKeyDown}
    >
      <Crumbs node={onScreen} names={names} />
      <div className={cx(styles.body)}>{body}</div>
    </section>
  );
}
