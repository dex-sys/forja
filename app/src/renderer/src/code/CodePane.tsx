import { ArrowLeft, ArrowRight, ChevronRight, TriangleAlert } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type Ref,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import type { TreeNode } from '@shared/protocol';
import { packageName } from '../format';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import type { CodeDocument } from './code-editor';
import {
  classIdName,
  classPath,
  declarationOf,
  placesOf,
  type CodeTarget,
  type Definition,
  type UsageTarget,
} from './code-model';
import type { UsagesRequest } from './usages';
import styles from './CodePane.module.css';
import { CodeView, type CodeViewHandle } from './CodeView';
import type { Visit } from './history';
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

/** Back and forward through the jumps (S2-03), with their shortcuts in the tooltips. */
function HistoryNav({ history }: { readonly history: HistoryButtons }) {
  return (
    <div className={cx(styles.history)} role="group" aria-label={strings.code.history}>
      <IconButton
        label={strings.code.back}
        shortcut={['Alt', '←']}
        isDisabled={!history.canGoBack}
        onPress={history.onBack}
      >
        <ArrowLeft {...iconProps} />
      </IconButton>
      <IconButton
        label={strings.code.forward}
        shortcut={['Alt', '→']}
        isDisabled={!history.canGoForward}
        onPress={history.onForward}
      >
        <ArrowRight {...iconProps} />
      </IconButton>
    </div>
  );
}

/** Why a class has no code, with "Try again". Going away, it hands its focus to the pane. */
function FailureBox({
  name,
  error,
  canRetry,
  onRetry,
  boxRef,
}: {
  readonly name: string;
  readonly error: string;
  readonly canRetry: boolean;
  readonly onRetry: () => void;
  readonly boxRef: RefObject<HTMLDivElement | null>;
}) {
  useHandOffFocus(boxRef);
  return (
    <div ref={boxRef} className={cx(styles.status)} role="alert">
      <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
      <p className={cx(styles.statusTitle)}>{strings.code.failed(name)}</p>
      <p className={cx(styles.hint)}>{error}</p>
      <Button isDisabled={!canRetry} onPress={onRetry}>
        {strings.code.retry}
      </Button>
    </div>
  );
}

/**
 * The code of a class that arrived, ready for the editor, and where to show it: `target`'s
 * declaration when a definition opened it, else the class's own.
 */
function useDocument(shown: ShownCode | null) {
  return useMemo(() => {
    if (!shown || !('result' in shown)) return null;
    const { node, result, target } = shown;
    const names = classPath(result.code, result.annotations, node.id);
    const doc: CodeDocument = {
      code: result.code,
      annotations: result.annotations,
      label: strings.code.label(names.at(-1) ?? node.name),
    };
    // An inner class shares its top-level class's code: show it where it is declared.
    const ownReveal = node.id === result.classId ? null : declarationOf(result.annotations, node.id);
    // A usage: where it is. A definition: where it is declared; jadx leaves some out (a
    // synthetic method, an inlined lambda): then the class, and a note that says so.
    if (target && 'at' in target) {
      const reveal = { from: target.at, scroll: target.scroll };
      return { node, result, names, doc, reveal, missing: null };
    }
    const targetReveal = target && declarationOf(result.annotations, target.nodeId);
    const missing = target !== null && !targetReveal ? target : null;
    return { node, result, names, doc, reveal: targetReveal ?? ownReveal, missing };
  }, [shown]);
}

interface CodePaneProps {
  readonly node: TreeNode | null;
  /** When a definition or a usage opened the class: where to show it (S2-02, S2-04). */
  readonly target: CodeTarget | null;
  /** Go to a definition in another class. */
  readonly onDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04). */
  readonly onFindUsages: (request: UsagesRequest) => void;
  /** How many times a class has been opened from the tree: each time, the focus comes here. */
  readonly opening: number;
  /** Esc in the pane: the focus goes back to the tree. */
  readonly onLeave: () => void;
  /** A jump within the code on screen (S2-03): the history counts it. */
  readonly onJump: (to: Visit<CodeTarget>) => void;
  /** Back and forward (S2-03), beside the crumbs. */
  readonly history: HistoryButtons;
  /**
   * The code of `node` arrived (S2-01): it is the top-level class `classId`, named `name`, and
   * declares the classes `declared` (itself and its inner classes).
   */
  readonly onArrive?: (
    node: TreeNode,
    classId: string,
    name: string,
    declared: readonly string[],
  ) => void;
  readonly ref?: Ref<CodePaneHandle>;
}

export interface HistoryButtons {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly onBack: () => void;
  readonly onForward: () => void;
}

export interface CodePaneHandle {
  /** The focus to the code, or to the pane while there is none (from the usages panel). */
  focus(): void;
  /** The class whose code is on screen, and where the user is in it (S2-03); null if none. */
  here(): Visit<CodeTarget> | null;
}

/**
 * The main area: the code of the class opened from the tree (S1-10). It keeps showing the last
 * class until the next one arrives; only a slow one replaces it with "Decompiling…".
 *
 * Opening a class moves the focus to this pane at once (S1-14). When a class arrives, the focus
 * goes into its code, or to "Try again", if the pane itself holds it, and only then: wherever
 * else the user put it meanwhile, by whatever means, it stays. Nothing guesses what they meant.
 */
export function CodePane({
  node,
  target,
  onDefinition,
  onFindUsages,
  opening,
  onLeave,
  onJump,
  history,
  onArrive,
  ref,
}: CodePaneProps) {
  // The target goes with the request for its class, so the class on screen keeps its own while
  // the next one loads.
  const code = useClassCode(node, target);
  const ready = useDocument(code.shown);
  const view = useRef<CodeViewHandle>(null);
  const failureBox = useRef<HTMLDivElement>(null);

  const pane = useRef<HTMLElement>(null);
  const readyRef = useRef(ready);
  const onArriveRef = useRef(onArrive);
  useLayoutEffect(() => {
    readyRef.current = ready;
    onArriveRef.current = onArrive;
  });
  useEffect(() => {
    if (!ready) return;
    const { node, result } = ready;
    const declared = result.annotations
      .filter(([, , kind, , declaration]) => kind === 'class' && declaration)
      .map(([, , , id]) => id);
    const top = declarationOf(result.annotations, result.classId);
    const name = top ? result.code.slice(top.from, top.to) : classIdName(result.classId);
    onArriveRef.current?.(node, result.classId, name, declared);
  }, [ready]);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        if (view.current) view.current.focus();
        else pane.current?.focus();
      },
      here: () => {
        const spot = view.current?.spot();
        const on = readyRef.current;
        return spot && on ? { node: on.node, target: spot } : null;
      },
    }),
    [],
  );
  // Opening or retrying: the pane holds the focus (it stays on screen) until the code is there.
  const takeFocus = () => {
    pane.current?.focus();
  };
  const seenOpening = useRef(opening);
  const arrived = node && !code.pending && code.shown?.node === node ? code.shown : null;
  useEffect(() => {
    if (opening !== seenOpening.current) {
      seenOpening.current = opening;
      takeFocus();
    }
    // On the pane itself: it took it when the class opened, got it back from the code or the
    // failure that went away (useHandOffFocus), or the user clicked "Decompiling…". Anywhere
    // else (in the old code, which keeps it through the new state; the tree; <body>), it stays.
    if (!arrived || document.activeElement !== pane.current) return;
    if ('error' in arrived) failureBox.current?.querySelector('button')?.focus();
    else view.current?.focus();
  }, [opening, arrived]);

  // Esc goes back to the tree, unless something inside used it first: the search panel closing,
  // or the code dropping its selection.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    // A held Esc: the first one did its job (it may have dropped the selection); the repeats
    // must not carry on into the tree.
    if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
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
      <FailureBox
        name={failure.node.name}
        error={failure.error}
        // While another request is on its way (a new class, or a retry), this failure is not
        // the one to retry: retry would ask again for that request's class.
        canRetry={code.pending === null}
        onRetry={() => {
          code.retry();
          takeFocus();
        }}
        boxRef={failureBox}
      />
    );
  } else if (ready) {
    body = (
      <>
        {ready.missing && (
          <p className={cx(styles.note)} role="status">
            {strings.code.notInCode(ready.missing.name)}
          </p>
        )}
        <CodeView
          ref={view}
          doc={ready.doc}
          reveal={ready.reveal}
          onDefinition={onDefinition}
          onJump={(at) => {
            onJump({ node: ready.node, target: { at } });
          }}
          onFindUsages={(usage: UsageTarget) => {
            // A local lives in this code: its usages are found here, not in the engine.
            const { result, names } = ready;
            const local =
              usage.kind === 'local'
                ? {
                    classNode: {
                      id: result.classId,
                      kind: 'class' as const,
                      name: names[0] ?? ready.node.name,
                      hasChildren: false,
                    },
                    places: placesOf(result.code, result.annotations, usage.nodeId),
                  }
                : null;
            onFindUsages({ target: usage, local });
          }}
        />
      </>
    );
  }

  const showingCode = !decompiling && !failure && ready !== null;
  return (
    <section
      ref={pane}
      // Focusable from code only: it holds the focus while a class decompiles (the ring shows
      // past SLOW_CODE_MS, see the CSS).
      tabIndex={-1}
      className={cx(styles.pane)}
      aria-label={strings.code.region}
      onKeyDown={onKeyDown}
      onClick={() => {
        // A click around the code (the crumbs, say) leaves the focus on the pane, where Esc
        // skips the search and the selection: it goes on to the editor. After the click, and
        // only if it selected nothing, so the crumbs can still be selected and copied.
        const plain = document.getSelection()?.isCollapsed ?? true;
        if (document.activeElement === pane.current && plain && showingCode) {
          view.current?.focus();
        }
      }}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <Crumbs node={onScreen} names={names} />
      </div>
      <div className={cx(styles.body)}>{body}</div>
    </section>
  );
}
