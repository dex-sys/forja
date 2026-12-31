import { ArrowLeft, ArrowRight, ChevronRight, TriangleAlert } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { ENGINE_STOPPED, NOT_IN_APK } from '@shared/project';
import type { ClassCodeResult, TreeNode } from '@shared/protocol';
import { engineStopped, useEngine } from '../engine/engine-life';
import { formatCount, packageName } from '../format';
import { keysOf, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { NamedIn, OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import type { CallGraphTarget, CodeDocument, SymbolRequest } from './code-editor';
import { copyText } from './copy-text';
import { fridaHook } from './frida-hook';
import { hookFile, type MadeHook } from '../frida/scripts-view';
import {
  classIdName,
  classPath,
  declarationOf,
  declaredClasses,
  definitionOfDeclaration,
  enclosingJava,
  enclosingSmali,
  annotationAt,
  placesOf,
  renameTargetOf,
  revealSpot,
  staleSpot,
  smaliClassPath,
  writtenName,
  type CodeTarget,
  type ClassSymbol,
  type MethodSymbol,
  type CodeViewKind,
  type Definition,
  type TraceSymbol,
  type UsageTarget,
} from './code-model';
import type { FlowTarget } from './code-editor';
import type { UsagesRequest } from './usages';
import { Progress } from '../ui/Progress';
import styles from './CodePane.module.css';
import { MAX_BOOKMARKS, type Bookmark, type Note } from '@shared/project-file';
import { MAX_SHOWN, type PlacedBookmark } from './code-marks';
import {
  CodeView,
  type CodeCommands,
  type CodeViewHandle,
  type FindStatus,
  type CodeNotes,
} from './CodeView';
import { memberName } from '../marks/names';
import type { MarksStore, SeenLine } from '../marks/store';
import { nextRequest, useMarkPlaces } from '../marks/useMarkPlaces';
import { anchorKey, markAt } from '../project/edits';
import { NO_FIND, seedOf, type FindSpec } from './find';
import { CodeFindBar, FIND_OPTION_KEYS } from './FindBar';
import type { Visit } from './history';
import { FileCard, ImageView, resourcePath } from './ResourceView';
import { HermesPane, type HermesPaneHandle } from '../table/HermesPane';
import type { HermesStore } from '../table/hermes-store';
import { tableLocaleOf } from '../table/table-model';
import { useClassCode, type ShownCode, type Stale } from './useClassCode';
import type { RenameRequest } from '../rename/RenameBox';

/**
 * Where the class on screen lives: its package, then the classes down to it. A file of the APK
 * (S2-10): its folders, then its name.
 */
function Crumbs({ node, names }: { readonly node: TreeNode; readonly names: readonly string[] }) {
  const parts =
    node.kind === 'file'
      ? resourcePath(node).split('/')
      : [packageName(node.id) || strings.workbench.defaultPackage, ...names];
  return (
    <nav
      className={cx(styles.crumbs)}
      aria-label={strings.code.location}
      // A double click selects a whole part, to copy it (S1-14). Explicitly: the click before it
      // gave the focus to the editor, which puts back its own selection (a match of the find
      // bar, say), and the browser's word selection would then lose to it.
      onDoubleClick={(e) => {
        const name = e.target instanceof Element ? e.target.closest('li')?.lastElementChild : null;
        if (name) document.getSelection()?.selectAllChildren(name);
      }}
    >
      <ol className={cx(styles.path, 'ident')}>
        {parts.map((part, i) => (
          <li key={i} className={cx(styles.part, i === parts.length - 1 && styles.here)}>
            {i > 0 && <ChevronRight {...iconProps} size={12} className={cx(styles.sep)} />}
            <span className={cx(styles.name)}>
              <OddName text={part} />
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Back and forward through the jumps (S2-03), with their shortcuts in the tooltips. */
export function HistoryNav({ history }: { readonly history: HistoryButtons }) {
  return (
    <div className={cx(styles.history)} role="group" aria-label={strings.code.history}>
      <IconButton
        label={strings.code.back}
        shortcut={keysOf('back')}
        isDisabled={!history.canGoBack}
        onPress={history.onBack}
      >
        <ArrowLeft {...iconProps} />
      </IconButton>
      <IconButton
        label={strings.code.forward}
        shortcut={keysOf('forward')}
        isDisabled={!history.canGoForward}
        onPress={history.onForward}
      >
        <ArrowRight {...iconProps} />
      </IconButton>
    </div>
  );
}

export const VIEW_OPTIONS = [
  { id: 'java', label: strings.code.view.java, hint: strings.code.view.showJava },
  { id: 'smali', label: strings.code.view.smali, hint: strings.code.view.showSmali },
] as const;

/** Why a class has no code, with "Try again". Going away, it hands its focus to the pane. */
function FailureBox({
  view,
  file,
  name,
  error,
  canRetry,
  onRetry,
  onClose,
  boxRef,
}: {
  readonly view: CodeViewKind;
  /** A file of the APK (S2-10): it is read, not decompiled. */
  readonly file: boolean;
  readonly name: string;
  readonly error: string;
  readonly canRetry: boolean;
  readonly onRetry: () => void;
  readonly onClose: () => void;
  readonly boxRef: RefObject<HTMLDivElement | null>;
}) {
  useHandOffFocus(boxRef);
  // Nothing wrong with the class: it is asked again when the engine is back (S3-11).
  if (error === ENGINE_STOPPED) {
    return (
      <div ref={boxRef} className={cx(styles.status)} role="status">
        <p className={cx(styles.statusTitle)}>{error}</p>
      </div>
    );
  }
  // Asking again would not bring it (S3-03).
  if (error === NOT_IN_APK) {
    return (
      <div ref={boxRef} className={cx(styles.status)} role="alert">
        <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
        <p className={cx(styles.statusTitle)}>{error}</p>
        {/* As "Try again": with another class on its way, the tab on show is not this one. */}
        <Button isDisabled={!canRetry} onPress={onClose}>
          {strings.code.closeTab}
        </Button>
      </div>
    );
  }
  return (
    <div ref={boxRef} className={cx(styles.status)} role="alert">
      <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
      <p className={cx(styles.statusTitle)}>
        <NamedIn
          sentence={
            file
              ? strings.code.failedFile(name)
              : view === 'smali'
                ? strings.code.failedSmali(name)
                : strings.code.failed(name)
          }
          name={name}
        />
      </p>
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
    const { node, result, target, view } = shown;
    const smali = view === 'smali';
    const names = smali
      ? smaliClassPath(result.annotations, node.id)
      : classPath(result.code, result.annotations, node.id);
    const name = names.at(-1) ?? node.name;
    const doc: CodeDocument = {
      code: result.code,
      annotations: result.annotations,
      label: smali ? strings.code.smaliLabel(name) : strings.code.label(name),
      language: view,
    };
    // An inner class shares its top-level class's code: show it where it is declared.
    const ownReveal = node.id === result.classId ? null : declarationOf(result.annotations, node.id);
    // The same code with other names: where the user is, not where it was asked for.
    if (shown.refresh) return { node, result, view, names, doc, reveal: 'keep' as const, missing: null };
    // A usage: where it is. A definition: where it is declared; jadx leaves some out (a
    // synthetic method, an inlined lambda): then the class, and a note that says so.
    if (target && 'at' in target) {
      // A place in the other view means nothing in this one (S2-09): the class instead.
      const same = (target.view ?? 'java') === view;
      const reveal = same ? revealSpot(result, target) : ownReveal;
      return { node, result, view, names, doc, reveal, missing: null };
    }
    const targetReveal = target && declarationOf(result.annotations, target.nodeId);
    const missing = target !== null && !targetReveal ? target : null;
    // Missing, its class instead: the one that declares it (switching views, S2-09), or this one.
    const classReveal =
      missing?.classId != null ? declarationOf(result.annotations, missing.classId) : null;
    const reveal = targetReveal ?? classReveal ?? ownReveal;
    return { node, result, view, names, doc, reveal, missing };
  }, [shown]);
}

/**
 * A file of the APK that arrived (S2-10): for its text, the document for the editor and where to
 * show it (a place in it, when the history comes back); its image or card otherwise.
 */
function useFile(shown: ShownCode | null) {
  return useMemo(() => {
    if (!shown || !('resource' in shown)) return null;
    const { node, resource, target } = shown;
    const doc: CodeDocument | null =
      resource.show === 'text' && resource.code != null
        ? {
            code: resource.code,
            annotations: resource.annotations,
            label: node.name,
            language: resource.language ?? 'plain',
          }
        : null;
    const reveal =
      target && 'at' in target
        ? revealSpot({ code: resource.code ?? '', annotations: resource.annotations }, target)
        : null;
    return { node, resource, doc, reveal };
  }, [shown]);
}

/** For the tip of a symbol (S2-13), asked each time: a rename leaves nothing old. */
const describeSymbol = (id: string): SymbolRequest => {
  const request = nextRequest();
  return {
    found: window.forja.notes.describe(request, [id]).then(
      (found) => found?.[0] ?? null,
      () => null, // stopped or failed: the tip says that there is no signature
    ),
    stop: () => void window.forja.notes.cancel(request),
  };
};

/** Resources have no symbols. */
const noSymbol = (): SymbolRequest => ({ found: Promise.resolve(null), stop: () => undefined });

const NO_NOTES: readonly Note[] = [];
const NO_BOOKMARKS: readonly Bookmark[] = [];
const noStore = () => () => undefined;

interface CodePaneProps {
  readonly node: TreeNode | null;
  /** Java or smali (S2-09): the tab's. */
  readonly view: CodeViewKind;
  /**
   * Show the other view (S2-09), at `target`: the declaration the caret was in, so the same
   * method stays in view, or the top when it was in none.
   */
  readonly onSwitchView: (view: CodeViewKind, target: CodeTarget) => void;
  /** When a definition or a usage opened the class: where to show it (S2-02, S2-04). */
  readonly target: CodeTarget | null;
  /** Go to a definition in another class. */
  readonly onDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04). */
  readonly onFindUsages: (request: UsagesRequest) => void;
  /** Trace a value of the code on screen, in `classId`'s Java (S3-16). */
  readonly onTrace: (symbol: TraceSymbol & { readonly classId: string }) => void;
  /** Show the flow graph of a method (S2-17). */
  readonly onFlow: (method: FlowTarget) => void;
  /** Show the calls of a class (S2-18). */
  readonly onCalls: (target: ClassSymbol) => void;
  /** Show the call graph of a method (S2-19). */
  readonly onCallGraph: (method: MethodSymbol) => void;
  /** Adds a hook to a script (S5-05); `say` tells why not. */
  readonly onAddHook: (hook: MadeHook, say: (text: string) => void) => void;
  /** How many times a class has been opened from the tree: each time, the focus comes here. */
  readonly opening: number;
  /** Esc in the pane: the focus goes back to the tree. */
  readonly onLeave: () => void;
  /** The project's notes and bookmarks (S3-05, S3-04). */
  readonly notes: MarksStore | null;
  /** Closes the tab of a class the APK does not have (S3-03). */
  readonly onClose: () => void;
  /** The caret moved (S3-02): cheap, as it is called for every move. */
  readonly onCaret?: () => void;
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
    name: string | null,
    declared: readonly string[],
  ) => void;
  /** Show the strings of a language as a table (S2-11). */
  readonly onShowTable: (locale: string) => void;
  /** The classes whose code a rename changed (S3-01). */
  readonly stale?: Stale | undefined;
  /** Open the box that renames a symbol (S3-01). */
  readonly onRename: (request: RenameRequest) => void;
  /** The code of a class on screen was brought up to date after a rename. */
  readonly onRefreshed?: (classId: string, code: ClassCodeResult) => void;
  /** The tables of a Hermes file (S3-14), kept by the app for the project. */
  readonly hermesOf: (nodeId: string) => HermesStore;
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
  /** Java ↔ smali (S2-09): Ctrl+Shift+S. */
  switchView(): void;
  /** The text selected in the code, '' if none (S2-07). */
  selectedText(): string;
  /** What the menu bar can do in the code now (S2-23). */
  commands(): PaneCommands;
  /** Whether a note is drawn on the caret's line (S3-05). */
  noteAtCaret(): boolean;
  /** Whether a bookmark is drawn on the caret's line (S3-04). */
  bookmarkAtCaret(): boolean;
}

export type PaneCommands = CodeCommands &
  Partial<Record<'find' | 'findNext' | 'findPrevious', () => void>>;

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
  view,
  onSwitchView,
  target,
  onDefinition,
  onFindUsages,
  onTrace,
  onFlow,
  onCalls,
  onCallGraph,
  onAddHook,
  onShowTable,
  stale,
  onRename,
  onRefreshed,
  hermesOf,
  opening,
  onLeave,
  notes: store,
  onCaret,
  onClose,
  onJump,
  history,
  onArrive,
  ref,
}: CodePaneProps) {
  // The target goes with the request for its class, so the class on screen keeps its own while
  // the next one loads.
  const code = useClassCode(node, view, target, stale);
  const engine = useEngine();
  const ready = useDocument(code.shown);
  const file = useFile(code.shown);
  const editor = useRef<CodeViewHandle>(null);
  const failureBox = useRef<HTMLDivElement>(null);
  // An image or a file's card (S2-10), which takes the focus where code would.
  const viewer = useRef<HTMLDivElement>(null);
  const isFile = node?.kind === 'file';

  const pane = useRef<HTMLElement>(null);
  // The text on screen, a class's or a file's: where the user is in it is a place to come back to.
  const text = ready ?? (file?.doc ? { node: file.node, view: 'java' as const } : null);
  const readyRef = useRef(text);
  const outdatedRef = useRef(code.outdated);
  const onArriveRef = useRef(onArrive);
  const onRefreshedRef = useRef(onRefreshed);
  // What switching views does, as of the latest render (S2-09), for the handle.
  const switchRef = useRef<() => void>(() => undefined);
  // Find and its steps, likewise (S2-23).
  const findRef = useRef<{ open: () => void; step: (dir: -1 | 1) => void }>(undefined);
  useLayoutEffect(() => {
    readyRef.current = text;
    outdatedRef.current = code.outdated;
    onArriveRef.current = onArrive;
    onRefreshedRef.current = onRefreshed;
  });
  useEffect(() => {
    if (!ready) return;
    const { node, result } = ready;
    const declared = declaredClasses(ready.view, result.classId, result.annotations);
    // The tab's name is the class's name in the Java; smali names it by its descriptor.
    const java = ready.view === 'java';
    const top = java ? declarationOf(result.annotations, result.classId) : null;
    const name = top
      ? writtenName(result.code, top, result.classId)
      : java
        ? classIdName(result.classId)
        : null;
    onArriveRef.current?.(node, result.classId, name, declared);
    if (ready.reveal === 'keep') onRefreshedRef.current?.(result.classId, result);
  }, [ready]);
  const hermesPane = useRef<HermesPaneHandle>(null);
  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        if (editor.current) editor.current.focus();
        else (viewer.current ?? pane.current)?.focus();
      },
      here: () => {
        const spot = editor.current?.spot();
        const on = readyRef.current;
        if (!spot || !on) return null;
        const target = { ...spot, view: on.view };
        // The new code is on its way: this place is of the old one (#196).
        return { node: on.node, target: outdatedRef.current ? staleSpot(target) : target };
      },
      switchView: () => {
        switchRef.current();
      },
      selectedText: () => editor.current?.selectedText() ?? '',
      noteAtCaret: () => editor.current?.noteAtCaret() ?? false,
      bookmarkAtCaret: () => editor.current?.bookmarkAtCaret() ?? false,
      commands: () => {
        // Without text on screen (loading, an image, a card) there is nothing to act on.
        if (!editor.current) return hermesPane.current?.commands() ?? {};
        return {
          ...editor.current.commands(),
          find: () => {
            findRef.current?.open();
          },
          findNext: () => {
            findRef.current?.step(1);
          },
          findPrevious: () => {
            findRef.current?.step(-1);
          },
        };
      },
    }),
    [],
  );
  // The notes and bookmarks on the class on screen (S3-05, S3-04).
  const saved = useSyncExternalStore(store?.subscribe ?? noStore, () => store?.snapshot());
  const shownClass = useMemo(
    () => (ready ? { classId: ready.result.classId, view: ready.view, doc: ready.doc } : null),
    [ready],
  );
  const { notes: placed, bookmarks: bookmarked } = useMarkPlaces(
    shownClass,
    saved?.edits.notes ?? NO_NOTES,
    saved?.edits.bookmarks ?? NO_BOOKMARKS,
  );
  // The bookmarks' panel shows the line of those whose code has been on screen.
  useEffect(() => {
    if (!store || !ready) return;
    const { code } = ready.result;
    const lines = new Map<string, SeenLine>();
    for (const { bookmark, start, exact } of bookmarked) {
      if (!exact) continue;
      const end = code.indexOf('\n', start);
      const text = code.slice(start, end < 0 ? code.length : end).slice(0, MAX_SHOWN * 2 + 1);
      lines.set(anchorKey(bookmark.node, bookmark.offset), { text, view: ready.view });
    }
    store.see(lines);
  }, [store, ready, bookmarked]);
  // A box outlives its store when the project's file is read again: it writes in the new one.
  const storeNow = useRef(store);
  useLayoutEffect(() => {
    storeNow.current = store;
  }, [store]);
  /**
   * What "Show call graph" or "Copy as Frida hook" say under the crumbs, for the code they were
   * asked in: why they did nothing, or that the hook is copied.
   */
  const [said, setSaid] = useState<{
    readonly text: string;
    readonly name: string;
    readonly doc: CodeDocument;
  } | null>(null);

  // What a press on a bookmark did, for a screen reader: the flag it draws says nothing there.
  const [heard, setHeard] = useState('');
  const flagsRef = useRef(bookmarked);
  useLayoutEffect(() => {
    flagsRef.current = bookmarked;
  }, [bookmarked]);
  const toggleBookmark = async (position: number, drawn: readonly PlacedBookmark[]) => {
    if (!store || !ready || !shownClass) return;
    const { doc, result } = ready;
    const lineOf = (at: number) => result.code.slice(0, at).split('\n').length;
    const line = lineOf(position);
    if (drawn.length > 0) {
      (storeNow.current ?? store).removeBookmark(...drawn.map((p) => p.bookmark.id));
      setHeard(strings.bookmarks.removed(line));
      return;
    }
    const say = (text: string) => {
      setSaid({ text, name: '', doc });
    };
    const { classId, view } = shownClass;
    let anchor;
    try {
      anchor = await window.forja.notes.anchor(nextRequest(), classId, view, position);
    } catch (e) {
      say(engineStopped(e) ? ENGINE_STOPPED : strings.bookmarks.notPut);
      return;
    }
    // Cancelled, or another APK is open by now.
    if (!anchor) return;
    const current = storeNow.current ?? store;
    // A closing brace, say, is of the statement before it: that one's flag is not this line's to
    // take off. One not drawn yet is of a press just before, which this one undoes.
    const there = markAt(current.snapshot().edits.bookmarks, anchor);
    const on = readyRef.current;
    const flag =
      there && on && 'doc' in on && on.doc === doc
        ? flagsRef.current.find((p) => p.bookmark.id === there.id)
        : undefined;
    if (flag && lineOf(flag.start) !== line) {
      say(strings.bookmarks.already(lineOf(flag.start)));
      return;
    }
    const done = current.toggleBookmark(anchor);
    if (done === 'full') say(strings.bookmarks.full(formatCount(MAX_BOOKMARKS)));
    else if (done === 'tooLong') say(strings.notes.tooLong);
    else {
      setSaid(null);
      setHeard(strings.bookmarks[done](line));
    }
  };
  const toggleRef = useRef(toggleBookmark);
  useLayoutEffect(() => {
    toggleRef.current = toggleBookmark;
  });
  const codeNotes = useMemo<CodeNotes | null>(
    () =>
      store && saved && shownClass
        ? {
            placed,
            bookmarks: bookmarked,
            toggleBookmark: (position, drawn) => void toggleRef.current(position, drawn),
            // A line that cannot be asked about is of its class: what is written has a place.
            anchorAt: async (position) => {
              const { classId, view } = shownClass;
              let stopped = false;
              const asked = window.forja.notes.anchor(nextRequest(), classId, view, position);
              const anchor = await asked.catch((e: unknown) => {
                stopped = engineStopped(e);
                return null;
              });
              return { anchor: anchor ?? { node: classId, offset: null }, stopped };
            },
            noteOn: (anchor) => markAt(store.snapshot().edits.notes, anchor),
            write: (target, text) => (storeNow.current ?? store).write(target, text),
            remove: (id) => {
              (storeNow.current ?? store).delete(id);
            },
            ready: engine.ready,
            sayStopped: () => {
              setSaid({ text: ENGINE_STOPPED, name: '', doc: shownClass.doc });
            },
            sayTooLong: () => {
              setSaid({ text: strings.notes.tooLong, name: '', doc: shownClass.doc });
            },
            member: (node) => {
              void store.describe([node]);
              return memberName(node, saved.names.get(node));
            },
          }
        : null,
    [store, saved, shownClass, placed, bookmarked, engine.ready],
  );

  // Find in the code (S2-08). It stays open, with its text and options, from class to class.
  // The last hook asked for: an earlier one that answers late is not copied.
  const hookAsked = useRef(0);
  /** Makes the hook of a method and gives it to `take`, or says why there is none. */
  const makeHook = (
    target: CallGraphTarget,
    doc: CodeDocument,
    failed: (name: string) => string,
    take: (hook: MadeHook, say: (text: string) => void) => void,
  ) => {
    const asked = ++hookAsked.current;
    const say = (text: string, name = target.name) => {
      setSaid({ text, name, doc });
    };
    if ('refused' in target) {
      say(target.refused);
      return;
    }
    setSaid(null);
    // Another class, tab or APK on screen by now: the clipboard is left as it is.
    const stale = () => {
      const on = readyRef.current;
      return asked !== hookAsked.current || !on || !('doc' in on) || on.doc !== doc;
    };
    window.forja.code.signature(target.nodeId).then(
      (signature) => {
        if (signature === null || stale()) return;
        const { name } = target;
        if (signature === 'unknown') say(strings.code.hook.outside(name));
        else if (signature.isStaticInit) say(strings.code.hook.staticInit);
        else if (signature.isAbstract) say(strings.code.hook.abstract(name));
        else if (signature.hiddenParams) {
          say(strings.code.hook.hiddenParams(target.owner), target.owner);
        } else {
          const file = hookFile(signature.className, signature.isConstructor ? 'new' : signature.name);
          take({ name, text: fridaHook(signature), file }, say);
        }
      },
      (e: unknown) => {
        if (!stale()) say(engineStopped(e) ? ENGINE_STOPPED : failed(target.name));
      },
    );
  };
  const copyHook = (target: CallGraphTarget, doc: CodeDocument) => {
    const { copied, failed } = strings.code.hook;
    makeHook(target, doc, failed, ({ name, text }, say) => {
      say(copyText(text) ? copied(name) : failed(name));
    });
  };

  const [find, setFind] = useState<{
    readonly open: boolean;
    readonly spec: FindSpec;
    /** Where the selection goes as the bar opens: see CodeView's findOpenStep. */
    readonly openStep: -1 | 0 | 1;
  }>({ open: false, spec: NO_FIND, openStep: 0 });
  const [findStatus, setFindStatus] = useState<FindStatus | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const focusFind = useRef(false);
  useEffect(() => {
    if (!focusFind.current || !findInput.current) return;
    focusFind.current = false;
    findInput.current.focus();
    findInput.current.select();
  });
  const openFind = () => {
    const { spec } = find;
    // The selection a search made (a match of it) keeps the text it was found by: a regex, say.
    const keep = find.open || editor.current?.selectionIsMatch(spec) === true;
    // An image or a card has no text to find in (S2-10).
    if (!editor.current && file && !file.doc) return;
    const seed = keep ? spec.search : seedOf(editor.current?.selectedText() ?? '', spec.search, spec.regexp);
    setFind({ open: true, spec: seed === spec.search ? spec : { ...spec, search: seed }, openStep: 0 });
    focusFind.current = true;
  };
  const stepFind = (dir: -1 | 1) => {
    // F3 with the bar closed opens it, and goes the same way with the last text.
    if (find.open) editor.current?.findStep(dir);
    else if (find.spec.search === '') openFind();
    else setFind({ ...find, open: true, openStep: dir });
  };
  const closeFind = () => {
    if (!find.open) return false;
    // From the bar, the focus goes back to the code, at the match it selected.
    const inBar = findInput.current?.closest('[role=search]')?.contains(document.activeElement);
    setFind({ ...find, open: false });
    if (inBar) {
      if (editor.current) editor.current.focus();
      else (viewer.current ?? pane.current)?.focus();
    }
    return true;
  };

  useLayoutEffect(() => {
    findRef.current = { open: openFind, step: stepFind };
  });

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
    else (editor.current ?? viewer.current)?.focus();
  }, [opening, arrived]);

  // Java ↔ smali (S2-09): the other view, at the declaration the caret is in, so the same method
  // stays in view. With nothing of this class on screen yet (loading, or it failed: smali is the
  // way to read a class jadx cannot decompile), at the class.
  const switchView = (to: CodeViewKind) => {
    // A file of the APK has one view (S2-10).
    if (!node || to === view || node.kind === 'file') return;
    const on = ready?.node === node && !code.pending ? ready : null;
    if (!on) {
      onSwitchView(to, { nodeId: node.id, classId: node.id, name: node.name });
      return;
    }
    const { code: text, annotations } = on.result;
    const at = editor.current?.spot()?.at ?? 0;
    const around =
      on.view === 'smali' ? enclosingSmali(text, annotations, at) : enclosingJava(text, annotations, at);
    onSwitchView(to, around ? definitionOfDeclaration(text, around) : { at: 0, view: to });
  };
  useLayoutEffect(() => {
    switchRef.current = () => {
      switchView(view === 'java' ? 'smali' : 'java');
    };
  });

  // Esc goes back to the tree, unless something inside used it first: the search panel closing,
  // or the code dropping its selection.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (findKey(e)) {
      e.preventDefault();
      return;
    }
    // A held Esc: the first one did its job (it may have dropped the selection); the repeats
    // must not carry on into the tree.
    if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
  };

  // Ctrl+F, F3 and Shift+F3, and Alt+C, W and R for the options while the bar is open (S2-08).
  function findKey(e: ReactKeyboardEvent): boolean {
    if (e.nativeEvent.defaultPrevented || e.metaKey) return false;
    const key = e.key.toLowerCase();
    if (matches(e, 'find')) {
      openFind();
      return true;
    }
    const previous = matches(e, 'findPrevious');
    if (previous || matches(e, 'findNext')) {
      stepFind(previous ? -1 : 1);
      return true;
    }
    const option = FIND_OPTION_KEYS[key];
    if (find.open && option && e.altKey && !e.ctrlKey && !e.shiftKey) {
      setFind({ ...find, spec: { ...find.spec, [option]: !find.spec[option] } });
      return true;
    }
    return false;
  }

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
  // An image or a card: the find bar has no text to look in, and waits for the next text.
  const noText = !decompiling && !failure && file !== null && file.doc === null;

  // A file of strings (S2-11) can be shown as a table, from its bar and its menu.
  const tableLocale = isFile ? tableLocaleOf(onScreen.id) : null;
  const showTable =
    tableLocale === null
      ? undefined
      : () => {
          onShowTable(tableLocale);
        };

  let body;
  if (decompiling) {
    body = (
      <div className={cx(styles.status)}>
        <div role="status">
        <p className={cx(styles.statusTitle)}>
          <NamedIn
            sentence={
              isFile
                ? strings.code.reading(node.name)
                : view === 'smali'
                  ? strings.code.disassembling(node.name)
                  : strings.code.decompiling(node.name)
            }
            name={node.name}
          />
        </p>
        <p className={cx(styles.hint)}>{isFile ? strings.code.slowFileHint : strings.code.slowHint}</p>
        </div>
        {/* Out of what is announced: it changes all the time. */}
        {!isFile && view === 'java' && (
          <div className={cx(styles.progress)}>
            <Progress label={strings.code.progress} value={code.whole} since={code.since} />
          </div>
        )}
      </div>
    );
  } else if (failure) {
    body = (
      <FailureBox
        view={failure.view}
        file={failure.node.kind === 'file'}
        name={failure.node.name}
        error={failure.error}
        // While another request is on its way (a new class, or a retry), this failure is not
        // the one to retry: retry would ask again for that request's class.
        canRetry={code.pending === null}
        onRetry={() => {
          code.retry();
          takeFocus();
        }}
        onClose={onClose}
        boxRef={failureBox}
      />
    );
  } else if (ready) {
    body = (
      <>
        {ready.missing && (
          <p className={cx(styles.note)} role="status">
            <NamedIn
              sentence={
                ready.view === 'smali'
                  ? strings.code.notInSmali(ready.missing.name)
                  : strings.code.notInCode(ready.missing.name)
              }
              name={ready.missing.name}
            />
          </p>
        )}
        {said?.doc === ready.doc && (
          <p className={cx(styles.note)} role="status">
            {said.name ? <NamedIn sentence={said.text} name={said.name} /> : said.text}
          </p>
        )}
        <p className="visually-hidden" role="status">
          {heard}
        </p>
        <CodeView
            notes={codeNotes}
          ref={editor}
          onCaret={() => {
            // What was said was about where the caret was.
            setSaid(null);
            onCaret?.();
          }}
          doc={ready.doc}
          reveal={ready.reveal}
          busy={
            code.refreshing
              ? () => {
                  setSaid({ text: strings.rename.updating, name: '', doc: ready.doc });
                }
              : undefined
          }
          onRename={(pos, rect) => {
            const { doc, view } = ready;
            const say = (text: string) => {
              setSaid({ text, name: '', doc });
            };
            if (view === 'smali') {
              say(strings.rename.inJava);
              return;
            }
            const a = annotationAt(doc.annotations, pos);
            const found = a && renameTargetOf(doc.code, a);
            if (!found) {
              say(a?.[2] === 'package' ? strings.rename.noPackages : strings.rename.noName);
              return;
            }
            setSaid(null);
            onRename({ ...found, rect, back: () => editor.current?.focus() });
          }}
          onDefinition={onDefinition}
          onJump={(at) => {
            onJump({ node: ready.node, target: { at, view: ready.view } });
          }}
          find={find.open ? find.spec : null}
          findOpenStep={find.openStep}
          onFindStatus={setFindStatus}
          onCloseFind={closeFind}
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
          onTrace={(symbol) => {
            onTrace({ ...symbol, classId: ready.result.classId });
          }}
          onFlow={onFlow}
          onCalls={onCalls}
          onCallGraph={(target) => {
            if ('refused' in target) {
              setSaid({ text: target.refused, name: target.name, doc: ready.doc });
            } else {
              setSaid(null);
              onCallGraph(target);
            }
          }}
          onFridaHook={(target) => {
            copyHook(target, ready.doc);
          }}
          onAddHook={(target) => {
            makeHook(target, ready.doc, strings.code.hook.notAdded, onAddHook);
          }}
          describe={describeSymbol}
        />
      </>
    );
  } else if (file?.doc) {
    const { doc, reveal } = file;
    body = (
      <CodeView
            notes={null}
        ref={editor}
        onCaret={onCaret}
        onShowTable={showTable}
        doc={doc}
        reveal={reveal}
        onDefinition={onDefinition}
        onJump={(at) => {
          onJump({ node: file.node, target: { at, view: 'java' } });
        }}
        find={find.open ? find.spec : null}
        findOpenStep={find.openStep}
        onFindStatus={setFindStatus}
        onCloseFind={closeFind}
        // The Manifest names classes (S2-10): their usages are the engine's to find.
        onFindUsages={(usage: UsageTarget) => {
          onFindUsages({ target: usage, local: null });
        }}
        // A file of the APK has no values to trace: the editor never offers it there.
        onTrace={() => undefined}
        onFlow={() => undefined}
        onCalls={() => undefined}
        onCallGraph={() => undefined}
        onFridaHook={() => undefined}
        onAddHook={() => undefined}
        describe={noSymbol}
        onRename={() => undefined}
      />
    );
  } else if (file?.resource.show === 'hermes') {
    body = (
      <HermesPane
        key={file.resource.nodeId}
        ref={hermesPane}
        store={hermesOf(file.resource.nodeId)}
        viewRef={viewer}
      />
    );
  } else if (file) {
    body =
      file.resource.show === 'image' ? (
        // Its own state for each image: the last one's size must not stay on the next.
        <ImageView key={file.resource.nodeId} node={file.node} resource={file.resource} viewRef={viewer} />
      ) : (
        <FileCard node={file.node} resource={file.resource} viewRef={viewer} />
      );
  }

  const showingCode = !decompiling && !failure && text !== null;
  return (
    <section
      ref={pane}
      // Focusable from code only: it holds the focus while a class decompiles (the ring shows
      // past SLOW_CODE_MS, see the CSS).
      tabIndex={-1}
      className={cx(styles.pane)}
      data-area="main"
      data-code
      aria-label={strings.code.region}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        // A click around the code (the crumbs, say) leaves the focus on the pane, where Esc
        // skips the search and the selection: it goes on to the editor. After the click, and
        // only if it selected nothing, so the crumbs can still be selected and copied. Not the
        // second click of a double click: the focused editor would put its own selection back
        // over the part the double click selects.
        const plain = document.getSelection()?.isCollapsed ?? true;
        if (document.activeElement === pane.current && plain && showingCode && e.detail < 2) {
          editor.current?.focus();
        }
      }}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <Crumbs node={onScreen} names={names} />
        {showTable && (
          <div className={cx(styles.views)}>
            <Button onPress={showTable}>{strings.table.showAsTable}</Button>
          </div>
        )}
        {!isFile && (
          <div className={cx(styles.views)}>
            <Segmented
              label={strings.code.view.label}
              options={VIEW_OPTIONS}
              selected={view}
              onChange={switchView}
              shortcut={keysOf('switchView')}
            />
          </div>
        )}
      </div>
      <div className={cx(styles.body)}>
        {find.open && !noText && (
          <CodeFindBar
            spec={find.spec}
            status={showingCode ? findStatus : null}
            onChange={(spec) => {
              setFind({ ...find, spec });
            }}
            onStep={(dir) => {
              editor.current?.findStep(dir);
            }}
            onClose={closeFind}
            inputRef={findInput}
          />
        )}
        {body}
      </div>
    </section>
  );
}
