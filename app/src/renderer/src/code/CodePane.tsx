import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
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

/** The tree row an element is in (its key), if any. */
const rowOf = (element: Element | null) =>
  element?.closest('[role=row]')?.getAttribute('data-key') ?? null;

/** Where the focus was when a class was opened: an element, and the tree row it was in. */
interface FocusFrom {
  readonly element: Element | null;
  readonly row: string | null;
}

const focusFromNow = (): FocusFrom => {
  const element = document.activeElement;
  return { element, row: rowOf(element) };
};

/**
 * Whether the user left the focus where it was. The tree may rebuild the focused row by itself
 * (a filter answer arriving, say): a new element for the same row is the focus left in place.
 */
function focusUntouched(from: FocusFrom): boolean {
  const now = document.activeElement;
  if (now === from.element || now === null || now === document.body) return true;
  return from.row !== null && !from.element?.isConnected && rowOf(now) === from.row;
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
 * Opening a class moves the focus here once its code, or the reason there is none, is on screen
 * (S1-14). If the user moved the focus while it decompiled, it stays where they put it.
 */
export function CodePane({ node, opening, onLeave }: CodePaneProps) {
  const code = useClassCode(node);
  const ready = useDocument(code.shown);
  const view = useRef<CodeViewHandle>(null);
  const failureBox = useRef<HTMLDivElement>(null);

  // Where the focus was when the class was opened (or retried), until it is on screen.
  const focusFrom = useRef<FocusFrom | null>(null);
  const seenOpening = useRef(opening);
  const arrived = node && !code.pending && code.shown?.node === node ? code.shown : null;
  useEffect(() => {
    if (opening !== seenOpening.current) {
      seenOpening.current = opening;
      focusFrom.current = focusFromNow();
    }
    const from = focusFrom.current;
    if (!from || !arrived) return;
    focusFrom.current = null;
    if (!focusUntouched(from)) return;
    if ('error' in arrived) failureBox.current?.querySelector('button')?.focus();
    else view.current?.focus();
  }, [opening, arrived]);

  // Esc goes back to the tree, unless something inside used it first: the search panel closing,
  // or the code dropping its selection.
  const onKeyDown = (e: KeyboardEvent) => {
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
            focusFrom.current = focusFromNow();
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
    <section className={cx(styles.pane)} aria-label={strings.code.region} onKeyDown={onKeyDown}>
      <Crumbs node={onScreen} names={names} />
      <div className={cx(styles.body)}>{body}</div>
    </section>
  );
}
