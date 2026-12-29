import { flushSync } from 'react-dom';
import { selectAll } from '@codemirror/commands';
import { gotoLine } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { matches } from '../shortcuts/shortcuts';
import { cx } from '../ui/cx';
import { deepActiveElement, focusBack } from '../ui/focus';
import { onCodeText } from '../ui/code-text';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import {
  codeState,
  scrollTo,
  findMatchesField,
  setFindMatches,
  symbolAtCaret,
  type CodeActions,
  type CallGraphTarget,
  type FlowTarget,
  type CodeDocument,
  type SymbolRequest,
} from './code-editor';
import {
  anchorOf,
  annotationAt,
  carry,
  declarationOf,
  type CodeSpot,
  type Definition,
  type RevealedSpot,
  type ScrollSpot,
  scrollLeftFor,
  type TraceSymbol,
  type UsageTarget,
  type ClassSymbol,
  type MethodSymbol,
} from './code-model';
import { isMarkNode, type Note } from '@shared/project-file';
import type { NoteAnchor } from '@shared/protocol';
import { onSaveDrafts } from '../marks/drafts';
import { NoteBox } from '../marks/NoteBox';
import type { NoteTarget } from '../marks/store';
import { setBookmarks, setNotes, type PlacedBookmark, type PlacedNote } from './code-marks';
import { CodeMenu, type CodeMenuState } from './CodeMenu';
import styles from './CodeView.module.css';
import { findMatches, findToward, isMatch, matchAt, NO_MATCHES, type FindSpec } from './find';

/** What the menu bar can do with the code as it is now (S2-23): absent is what it cannot. */
export type CodeCommands = Partial<
  Record<
    | 'copy'
    | 'selectAll'
    | 'goToLine'
    | 'definition'
    | 'usages'
    | 'trace'
    | 'flow'
    | 'calls'
    | 'callGraph'
    | 'fridaHook'
    | 'addHook'
    | 'note'
    | 'rename'
    | 'bookmark',
    () => void
  >
>;

/** The notes and bookmarks of the code on screen (S3-05, S3-04); none for a file of the APK. */
export interface CodeNotes {
  readonly placed: readonly PlacedNote[];
  readonly bookmarks: readonly PlacedBookmark[];
  /**
   * Takes off the bookmark `drawn` on the line of `pos`, or puts one there, or takes off the one
   * on what that line is.
   */
  readonly toggleBookmark: (pos: number, drawn: readonly PlacedBookmark[]) => void;
  /**
   * What a note on the line of `pos` is tied to; its class if that cannot be known now, and
   * `stopped` if it is because the engine went.
   */
  readonly anchorAt: (pos: number) => Promise<{ anchor: NoteAnchor; stopped: boolean }>;
  readonly noteOn: (anchor: NoteAnchor) => Note | undefined;
  /** Whether a note can be started on a line: only the engine knows what the line is. */
  readonly ready: boolean;
  /** Says that it cannot. */
  readonly sayStopped: () => void;
  /** Says that the name of what the line is on is too long to keep a note on it. */
  readonly sayTooLong: () => void;
  /** Writes a note, or a new one. False if there is no room for it. */
  readonly write: (target: NoteTarget, text: string) => boolean;
  readonly remove: (id: string) => void;
  /** How what `node` names is called. */
  readonly member: (node: string) => string;
}

/** The box of a note, open on a line. */
interface OpenBox {
  /** Where its line starts. */
  readonly pos: number;
  readonly anchor: NoteAnchor;
  readonly note: Note | null;
  /** As of the class it was opened in: a draft is kept when that one goes. */
  readonly notes: CodeNotes;
  /** What was typed before the box was there. */
  readonly typed: string;
}

/**
 * Keeps what is typed in the code while the engine says what a new box is on: it goes in the box,
 * and the code does not take it as its keys. `end` gives it, or `null` if Esc called the box off,
 * whether Enter ended it already, and whether the user went on to type somewhere else.
 */
function holdTyping(code: HTMLElement) {
  let typed: string | null = '';
  let entered = false;
  let left = false;
  const onKey = (e: KeyboardEvent) => {
    if (typed === null || entered || e.key === 'Control' || e.key === 'Shift') return;
    // A menu that asked for the box gives the focus to the page first, and then to the code.
    const to = e.composedPath();
    if (!to.includes(code) && to[0] !== document.body) {
      left ||= to.some((el) => el instanceof Element && el.matches('input, textarea'));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') typed = null;
    else if (e.key === 'Enter' && e.shiftKey) typed += '\n';
    // As in the box: with nothing typed there is nothing to end yet.
    else if (e.key === 'Enter' && typed.trim() !== '') entered = true;
    else if (e.key.length === 1) typed += e.key;
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  return {
    end: () => {
      window.removeEventListener('keydown', onKey, true);
      return { typed, entered, left };
    },
  };
}

export interface CodeViewHandle {
  focus(): void;
  commands(): CodeCommands;
  /** Where the caret is and how the code is scrolled (S2-03). */
  spot(): CodeSpot | null;
  /** Select the next (1), previous (-1) or nearest (0, as the text is typed) match (S2-08). */
  findStep(dir: -1 | 0 | 1): void;
  /** Whether a note is drawn on the caret's line (S3-05). */
  noteAtCaret(): boolean;
  /** Whether a bookmark is drawn on the caret's line (S3-04). */
  bookmarkAtCaret(): boolean;
  /** The selected text, for Ctrl+F to start from (S2-08). */
  selectedText(): string;
  /** Whether the selection is a match of `spec`: Ctrl+F then keeps the text it was found by. */
  selectionIsMatch(spec: FindSpec): boolean;
}

/** How the find bar's search went in this code (S2-08). */
export interface FindStatus {
  readonly total: number;
  /** The match the selection is on (0-based), or -1. */
  readonly current: number;
  readonly capped: boolean;
  readonly valid: boolean;
}

/** Where the matches are, as fractions of the code's lines, for the marks by the scrollbar. */
interface FindMarks {
  readonly at: readonly number[];
  readonly current: number | null;
  /** The editor's scroller, whose scrollbar they go by. */
  readonly scroller: HTMLElement;
}

/** At most this many marks by the scrollbar: more would be one solid bar. */
const MAX_MARKS = 1000;

interface CodeViewProps {
  readonly doc: CodeDocument;
  /**
   * Where to put the caret and scroll to (a declaration, centred); the top if null. With
   * `scroll`, the code is scrolled as it was (going back, S2-03).
   */
  /** `keep`: the same code with other names (S3-01): the caret and the scroll are carried. */
  readonly reveal: RevealedSpot | 'keep' | null;
  /** Rename what is at `pos` (S3-01); `rect` is where its name is on screen. */
  readonly onRename: (pos: number, rect: { readonly left: number; readonly bottom: number; readonly top: number }) => void;
  /** Given while the code is of before a rename: what needs its positions only says so. */
  readonly busy?: (() => void) | undefined;
  /** Go to a definition that is not in this code: its class has to open (S2-02). */
  readonly onDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04). */
  readonly onFindUsages: (target: UsageTarget) => void;
  /** Trace a value (S3-16). */
  readonly onTrace: (symbol: TraceSymbol) => void;
  /** Show the flow graph of a method (S2-17). */
  readonly onFlow: (method: FlowTarget) => void;
  /** Show the calls of a class (S2-18). */
  readonly onCalls: (target: ClassSymbol) => void;
  /** Show the call graph of a method, or say why not (S2-19). */
  readonly onCallGraph: (target: CallGraphTarget) => void;
  /** Copy the Frida hook of a method, or say why not (S3-06). */
  readonly onFridaHook: (target: CallGraphTarget) => void;
  /** Its hook to a script of the project (S5-05). */
  readonly onAddHook: (target: CallGraphTarget) => void;
  /** What a symbol is, for its tip (S2-13). */
  readonly describe: (id: string) => SymbolRequest;
  /** Show this file's strings as a table (S2-11); absent for any other code. */
  readonly onShowTable?: (() => void) | undefined;
  /** A jump within this code, about to happen (S2-03): `at` is where the caret goes. */
  readonly onJump: (at: number) => void;
  /** What the find bar looks for (S2-08); null while it is closed. */
  readonly find: FindSpec | null;
  /**
   * Where the selection goes when the bar opens: the nearest match (0, Ctrl+F), or the next or
   * previous one (F3 or Shift+F3 with the bar closed).
   */
  readonly findOpenStep: -1 | 0 | 1;
  /** How the search goes here: on each new code, search or move of the selection. */
  readonly onFindStatus: (status: FindStatus | null) => void;
  readonly notes: CodeNotes | null;
  /** The caret moved (S3-02). */
  readonly onCaret?: (() => void) | undefined;
  /** Esc in the code: close the find bar. False if it was not open. */
  readonly onCloseFind: () => boolean;
  readonly ref?: Ref<CodeViewHandle>;
}

/**
 * The read-only Java view (CodeMirror 6). This is the one frontier between React and the
 * editor (ADR-0002): React hands it a document, the editor owns everything inside.
 */
export function CodeView({
  doc,
  reveal,
  onDefinition,
  onShowTable,
  onFindUsages,
  onTrace,
  onFlow,
  onCalls,
  onCallGraph,
  onFridaHook,
  onAddHook,
  describe,
  onJump,
  find,
  findOpenStep,
  onFindStatus,
  onCloseFind,
  onCaret,
  notes,
  onRename,
  busy,
  ref,
}: CodeViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [menu, setMenu] = useState<
    | (CodeMenuState & {
        readonly definition: Definition | null;
        readonly usages: UsageTarget | null;
        readonly trace: TraceSymbol | null;
        readonly flow: FlowTarget | null;
        readonly calls: ClassSymbol | null;
        readonly notePos: number | null;
        readonly renamePos: number | null;
        readonly bookmarkPos: number | null;
        readonly callGraph: MethodSymbol | null;
        readonly fridaHook: MethodSymbol | null;
      })
    | null
  >(null);

  useEffect(() => {
    if (!host.current) return;
    // In a shadow root, CodeMirror's styles go in constructed style sheets, which the CSP
    // (style-src 'self') allows; on the document it would add <style> elements, which it blocks.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const created = new EditorView({ parent: root, root });
    // A click on the line numbers focuses CodeMirror's scroller, where its keys do not run (Esc
    // would skip the search and the selection): the focus goes on to the text.
    created.scrollDOM.addEventListener('focus', () => {
      created.focus();
    });
    // CodeMirror's dialog (go to line) gives the focus back only if `document.activeElement` is
    // inside it, which in a shadow root it never is: the caret takes it here.
    created.dom.addEventListener('focusout', (e) => {
      const left = e.target;
      if (!(left instanceof Element) || !left.closest('.cm-dialog') || e.relatedTarget) return;
      setTimeout(() => {
        if (!left.isConnected && !deepActiveElement()) created.focus();
      }, 0);
    });
    // Ctrl+Alt+G in the go-to-line box, where the editor's keys do not run: it selects the number.
    created.dom.addEventListener('keydown', (e) => {
      const inBox = e.target instanceof Element && e.target.closest('.cm-goto-line');
      if (!inBox || !matches(e, 'goToLine')) return;
      e.preventDefault();
      gotoLine(created);
    });
    view.current = created;
    // Settings (S3-07): the editor measures its lines again, or clicks would land on others.
    const unsubscribe = onCodeText(() => {
      created.requestMeasure();
    });
    return () => {
      unsubscribe();
      created.destroy();
      view.current = null;
    };
  }, []);

  useHandOffFocus(host);

  // The editor's state lives as long as its document; what it calls must be the latest.
  // With what the find bar looks for (S2-08), for the effects and the editor's callbacks.
  const latest = useRef({
    doc,
    onDefinition,
    onFindUsages,
    onTrace,
    onFlow,
    onCalls,
    onCallGraph,
    onFridaHook,
    onAddHook,
    describe,
    onJump,
    onFindStatus,
    onCloseFind,
    onCaret,
    find,
    findOpenStep,
    notes,
    onRename,
    busy,
  });
  useLayoutEffect(() => {
    latest.current = {
      doc,
      onDefinition,
      onFindUsages,
      onTrace,
      onFlow,
      onCalls,
      onCallGraph,
      onFridaHook,
      onAddHook,
      describe,
      onJump,
      onFindStatus,
      onCloseFind,
      onCaret,
      find,
      findOpenStep,
      notes,
      onRename,
      busy,
    };
  });
  /** Whether what was asked has to wait for the new code; says so. */
  const waits = () => {
    latest.current.busy?.();
    return latest.current.busy !== undefined;
  };

  // The note being written (S3-05).
  const [box, setBox] = useState<OpenBox | null>(null);
  const boxEl = useRef<HTMLDivElement>(null);
  const writing = useRef<{ box: OpenBox; draft: string } | null>(null);
  /** A box asked for and not yet there. */
  const coming = useRef(false);
  const openBox = (next: OpenBox) => {
    writing.current = { box: next, draft: (next.note?.text ?? '') + next.typed };
    setBox(next);
  };
  const closeBox = () => {
    writing.current = null;
    setBox(null);
  };
  const dirty = () => {
    const now = writing.current;
    return now !== null && now.draft !== (now.box.note?.text ?? '');
  };
  /** Goes with its code: what was written is saved, as nothing says to drop it. */
  const keepDraft = () => {
    const now = writing.current;
    if (now && dirty() && now.draft.trim() !== '') {
      now.box.notes.write({ ...now.box.anchor, id: now.box.note?.id }, now.draft);
    }
    closeBox();
  };
  const focusBox = () => {
    boxEl.current?.querySelector('textarea')?.focus();
  };
  const drawnOn = (current: EditorView, pos: number) => {
    const line = current.state.doc.lineAt(pos);
    return latest.current.notes?.placed.find((p) => p.start >= line.from && p.start <= line.to);
  };
  // The bookmarks of that very line. One only shown there, for want of its own line in this view,
  // is not the line's: a press puts another one.
  const flagsOn = (current: EditorView, pos: number): readonly PlacedBookmark[] => {
    const line = current.state.doc.lineAt(pos);
    const all = latest.current.notes?.bookmarks ?? [];
    return all.filter((p) => p.exact && p.start >= line.from && p.start <= line.to);
  };
  const [marks, setMarks] = useState<FindMarks | null>(null);
  const shownStatus = useRef<FindStatus | null>(null);
  // How the search goes, for the bar (the count) and the marks by the scrollbar.
  const report = (current: EditorView) => {
    const matches = current.state.field(findMatchesField);
    const { from, to } = current.state.selection.main;
    const at = matchAt(matches, from, to);
    const status: FindStatus | null = latest.current.find
      ? { total: matches.ranges.length, current: at, capped: matches.capped, valid: matches.valid }
      : null;
    const last = shownStatus.current;
    if (
      status?.total !== last?.total ||
      status?.current !== last?.current ||
      status?.capped !== last?.capped ||
      status?.valid !== last?.valid
    ) {
      shownStatus.current = status;
      latest.current.onFindStatus(status);
    }
    const range = at < 0 ? undefined : matches.ranges[at];
    const next =
      status === null || matches.ranges.length === 0
        ? null
        : {
            at: marksOf(current, matches.ranges),
            current: range ? lineFraction(current, range[0]) : null,
            scroller: current.scrollDOM,
          };
    setMarks((before) => (sameMarks(before, next) ? before : next));
  };
  const actions = useRef<CodeActions>({
    goToDefinition: (definition) => {
      // Declared in this code (a local, a member of this class or of one inside it): the caret
      // goes there at once. Anything else opens its class.
      const current = view.current;
      const decl = declarationOf(latest.current.doc.annotations, definition.nodeId);
      if (current && decl) {
        // First, while the caret is still where the user leaves it: the history keeps it.
        latest.current.onJump(decl.from);
        current.dispatch({
          selection: { anchor: decl.from },
          effects: EditorView.scrollIntoView(decl.from, { y: 'center' }),
        });
        current.focus();
      } else if (definition.classId !== null) {
        latest.current.onDefinition(definition);
      }
    },
    findUsages: (target) => {
      latest.current.onFindUsages(target);
    },
    trace: (symbol) => {
      if (waits()) return;
      latest.current.onTrace(symbol);
    },
    flow: (method) => {
      if (waits()) return;
      latest.current.onFlow(method);
    },
    calls: (target) => {
      latest.current.onCalls(target);
    },
    note: (pos) => {
      const current = view.current;
      const notes = latest.current.notes;
      if (!current || !notes || !host.current || waits()) return;
      if (writing.current) {
        focusBox();
        return;
      }
      if (coming.current) return;
      const { doc } = current.state;
      const line = doc.lineAt(pos);
      if (!notes.ready) {
        // A note drawn on the line needs no engine to be edited.
        const drawn = drawnOn(current, line.from)?.note;
        if (!drawn) notes.sayStopped();
        else {
          const anchor = { node: drawn.node, offset: drawn.offset ?? null };
          openBox({ pos: line.from, anchor, note: drawn, notes, typed: '' });
        }
        return;
      }
      coming.current = true;
      const held = holdTyping(host.current);
      const drawnThere = drawnOn(current, line.from)?.note;
      void notes.anchorAt(line.from).then(({ anchor, stopped }) => {
        coming.current = false;
        const { typed, entered, left } = held.end();
        if (typed === null) return;
        // The engine went meanwhile. What was typed is not lost: the box says what it is on.
        if (stopped && typed.trim() === '' && !drawnThere) {
          notes.sayStopped();
          return;
        }
        // There would be nowhere to keep it.
        if (!isMarkNode(anchor.node)) {
          notes.sayTooLong();
          return;
        }
        // Entered already, or the user is elsewhere by now: no box, and what was typed is a note.
        const now = latest.current.notes;
        if (entered || left || !now || current.state.doc !== doc || writing.current) {
          const note = notes.noteOn(anchor) ?? drawnThere;
          if (typed.trim() === '') return;
          notes.write({ ...(note ?? anchor), id: note?.id }, (note?.text ?? '') + typed);
          return;
        }
        const note = now.noteOn(anchor) ?? drawnThere ?? null;
        // At once: the box has the focus before another key can come.
        flushSync(() => {
          openBox({
            pos: line.from,
            anchor: note ? { node: note.node, offset: note.offset ?? null } : anchor,
            note,
            notes: now,
            typed,
          });
        });
      });
    },
    openNote: ({ note, start }) => {
      const current = view.current;
      const now = latest.current.notes;
      if (!current || !now || waits()) return;
      if (writing.current) {
        focusBox();
        return;
      }
      openBox({
        pos: current.state.doc.lineAt(start).from,
        anchor: { node: note.node, offset: note.offset ?? null },
        note,
        notes: now,
        typed: '',
      });
    },
    noteAt: (pos) => {
      const current = view.current;
      if (!current || !latest.current.notes) return null;
      return { drawn: drawnOn(current, pos) !== undefined };
    },
    bookmark: (pos) => {
      const current = view.current;
      const notes = latest.current.notes;
      if (!current || !notes || waits()) return;
      notes.toggleBookmark(current.state.doc.lineAt(pos).from, flagsOn(current, pos));
    },
    bookmarkAt: (pos) => {
      const current = view.current;
      if (!current || !latest.current.notes) return null;
      return { drawn: flagsOn(current, pos).length > 0 };
    },
    rename: (pos) => {
      const current = view.current;
      if (!current) return;
      const a = annotationAt(latest.current.doc.annotations, pos);
      const at = current.coordsAtPos(Math.min(a?.[0] ?? pos, current.state.doc.length));
      const { left, top } = current.scrollDOM.getBoundingClientRect();
      latest.current.onRename(pos, at ?? { left, top, bottom: top });
    },
    callGraph: (target) => {
      latest.current.onCallGraph(target);
    },
    fridaHook: (target) => {
      latest.current.onFridaHook(target);
    },
    closeFind: () => latest.current.onCloseFind(),
    caretMoved: () => {
      latest.current.onCaret?.();
    },
    findMoved: (current) => {
      report(current);
    },
    describe: (id) => latest.current.describe(id),
    openMenu: ({ definition, usages, trace, flow, calls, callGraph, fridaHook, rename, note, bookmark, canCopy, x, y }) => {
      const box = frame.current?.getBoundingClientRect();
      if (!box) return;
      setMenu({
        x: x - box.left,
        y: y - box.top,
        definition,
        usages,
        trace,
        flow,
        canShowFlow: flow !== null,
        calls,
        canShowCalls: calls !== null,
        callGraph,
        canShowCallGraph: callGraph !== null,
        fridaHook,
        canCopyFridaHook: fridaHook !== null,
        canGoToDefinition: definition !== null,
        canFindUsages: usages !== null,
        canTrace: trace !== null,
        renamePos: rename,
        canRename: rename !== null,
        canCopy,
        note: note ? (note.drawn ? 'edit' : 'add') : null,
        notePos: note?.pos ?? null,
        bookmark: bookmark ? (bookmark.drawn ? 'remove' : 'add') : null,
        bookmarkPos: bookmark?.pos ?? null,
      });
    },
  });

  // Gone with the code view (every tab closed): the draft stays as a note.
  const keep = useRef(keepDraft);
  useLayoutEffect(() => {
    keep.current = keepDraft;
  });
  useEffect(
    () => () => {
      keep.current();
    },
    [],
  );

  /** The document the editor holds: `latest` has the new one before the editor does. */
  const inEditor = useRef<CodeDocument | null>(null);
  useEffect(() => {
    const current = view.current;
    if (!current) return;
    // A panel the new state closes (the search, say) would take the focus with it.
    const hadFocus = host.current?.contains(document.activeElement) === true;
    setMenu(null);
    const old = inEditor.current;
    inEditor.current = doc;
    // Read here and not when the new code was asked for: the user has gone on meanwhile.
    const was =
      reveal === 'keep' && old
        ? { old, selection: current.state.selection.main, spot: spotOf(current, old) }
        : null;
    if (!was) keep.current();
    // Measured: the new state does not know it yet.
    const wide = current.defaultCharacterWidth;
    current.setState(codeState(doc, actions.current));
    if (was) {
      const to = (pos: number) => Math.min(carry(was.old, doc, pos), current.state.doc.length);
      const head = to(was.selection.head);
      const { scroll, position } = was.spot;
      const line = current.state.doc.lineAt(to(scroll.line)).from;
      current.dispatch({
        selection: { anchor: to(was.selection.anchor), head },
        effects: scrollTo(besideCaret(current, wide, { ...scroll, line }, position.column, head)),
      });
      // The note being written goes with its line.
      const open = writing.current;
      if (open) {
        const pos = current.state.doc.lineAt(to(open.box.pos)).from;
        open.box = { ...open.box, pos };
        setBox(open.box);
      }
      applyFind(current, latest.current.find);
      report(current);
      if (hadFocus && !current.hasFocus) current.focus();
      return;
    }
    // The code may have changed since (decompiled again): stay inside it.
    const length = current.state.doc.length;
    const place = reveal === 'keep' ? null : reveal;
    const at = Math.min(place?.from ?? 0, length);
    const scroll = place?.scroll;
    current.dispatch({
      selection: { anchor: at },
      effects: scroll
        ? scrollTo(
            besideCaret(
              current,
              wide,
              { ...scroll, line: Math.min(scroll.line, length) },
              place.column,
              at,
            ),
          )
        : EditorView.scrollIntoView(at, { y: place ? 'center' : 'start' }),
    });
    applyFind(current, latest.current.find);
    report(current);
    if (hadFocus && !current.hasFocus) current.focus();
  }, [doc, reveal]);

  // The notes and bookmarks, on each new code or change of them (S3-05, S3-04).
  const placed = notes?.placed;
  useEffect(() => {
    view.current?.dispatch({ effects: setNotes.of(placed ?? []) });
  }, [doc, reveal, placed]);
  const bookmarked = notes?.bookmarks;
  useEffect(() => {
    view.current?.dispatch({ effects: setBookmarks.of(bookmarked ?? []) });
  }, [doc, reveal, bookmarked]);

  // The box goes under its line, at the caret's column at most, or over it with no room below.
  useLayoutEffect(() => {
    const current = view.current;
    if (!box || !current) return;
    const put = () => {
      const el = boxEl.current;
      const around = frame.current?.getBoundingClientRect();
      if (!el || !around) return;
      const pos = Math.min(box.pos, current.state.doc.length);
      const block = current.lineBlockAt(pos);
      const top = current.documentTop + block.top - around.top;
      const line = current.state.doc.lineAt(pos);
      const head = current.state.selection.main.head;
      const column =
        head >= line.from && head <= line.to
          ? head
          : line.from + line.text.length - line.text.trimStart().length;
      const x = (current.coordsAtPos(column)?.left ?? around.left) - around.left;
      const below = top + block.height + 2;
      const fits = below + el.offsetHeight <= around.height;
      const y = fits ? below : top - el.offsetHeight - 2;
      el.style.left = `${String(Math.max(8, Math.min(x, around.width - el.offsetWidth - 16)))}px`;
      el.style.top = `${String(Math.max(0, Math.min(y, around.height - el.offsetHeight)))}px`;
    };
    put();
    const scroller = current.scrollDOM;
    scroller.addEventListener('scroll', put);
    const sizes = new ResizeObserver(put);
    if (frame.current) sizes.observe(frame.current);
    if (boxEl.current) sizes.observe(boxEl.current);
    return () => {
      scroller.removeEventListener('scroll', put);
      sizes.disconnect();
    };
  }, [box]);

  // A press elsewhere closes a box with nothing new in it. With something, it stays: a stray
  // click loses no work, and the code behind it takes nothing.
  useEffect(() => {
    if (!box) return;
    const onPress = (e: PointerEvent) => {
      const at = e.composedPath()[0];
      if (!(at instanceof Node) || boxEl.current?.contains(at)) return;
      if (!dirty()) closeBox();
      else if (host.current?.contains(e.target as Node)) {
        e.preventDefault();
        e.stopPropagation();
        focusBox();
      }
    };
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [box]);

  const endBox = () => {
    closeBox();
    // Where it was: the caret has not moved.
    view.current?.focus();
  };

  // The project is about to close, or to be saved: what is in the box goes with it.
  useEffect(() => {
    if (!box) return;
    return onSaveDrafts(() => {
      keep.current();
    });
  }, [box]);

  // The search, in this code: on each new text or option (S2-08). As the text is typed, the
  // selection goes to the nearest match, as in any editor; a new class keeps its caret.
  const searched = useRef(find);
  useEffect(() => {
    const current = view.current;
    if (!current || searched.current === find) return;
    const before = searched.current;
    searched.current = find;
    applyFind(current, find);
    report(current);
    const changed =
      find !== null &&
      (before?.search !== find.search ||
        before.caseSensitive !== find.caseSensitive ||
        before.wholeWord !== find.wholeWord ||
        before.regexp !== find.regexp);
    if (changed && find.search !== '') step(current, find, before === null ? latest.current.findOpenStep : 0);
  }, [find]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        view.current?.focus();
      },
      commands: () => {
        const current = view.current;
        if (!current) return {};
        const { definition, usages, trace, flow, calls, callGraph, fridaHook, rename } = symbolAtCaret(
          current,
          latest.current.doc,
        );
        const head = current.state.selection.main.head;
        const selected = current.state.selection.ranges.some((r) => !r.empty);
        return {
          selectAll: () => {
            current.focus();
            selectAll(current);
          },
          goToLine: () => {
            current.focus();
            gotoLine(current);
          },
          ...(selected && {
            // The focus goes back where it was once it has copied.
            copy: () => {
              const before = deepActiveElement();
              copySelection(current);
              if (before) focusBack(before);
            },
          }),
          ...(latest.current.notes && {
            note: () => {
              actions.current.note(head);
            },
            bookmark: () => {
              actions.current.bookmark(head);
            },
          }),
          ...(rename !== null && {
            rename: () => {
              actions.current.rename(rename);
            },
          }),
          ...(definition && {
            definition: () => {
              actions.current.goToDefinition(definition);
            },
          }),
          ...(usages && {
            usages: () => {
              actions.current.findUsages(usages);
            },
          }),
          ...(trace && {
            trace: () => {
              actions.current.trace(trace);
            },
          }),
          ...(flow && {
            flow: () => {
              actions.current.flow(flow);
            },
          }),
          ...(calls && {
            calls: () => {
              actions.current.calls(calls);
            },
          }),
          ...(callGraph && {
            callGraph: () => {
              actions.current.callGraph(callGraph);
            },
          }),
          ...(fridaHook && {
            fridaHook: () => {
              actions.current.fridaHook(fridaHook);
            },
            addHook: () => {
              latest.current.onAddHook(fridaHook);
            },
          }),
        };
      },
      findStep: (dir) => {
        if (view.current) step(view.current, latest.current.find, dir);
      },
      noteAtCaret: () => {
        const current = view.current;
        return !!current && drawnOn(current, current.state.selection.main.head) !== undefined;
      },
      bookmarkAtCaret: () => {
        const current = view.current;
        return !!current && flagsOn(current, current.state.selection.main.head).length > 0;
      },
      selectedText: () => {
        const current = view.current;
        if (!current) return '';
        const { from, to } = current.state.selection.main;
        return current.state.sliceDoc(from, to);
      },
      selectionIsMatch: (spec) => {
        const current = view.current;
        if (!current) return false;
        const { from, to } = current.state.selection.main;
        return isMatch(current.state, spec, from, to);
      },
      spot: () => (view.current ? spotOf(view.current, inEditor.current) : null),
    }),
    [],
  );

  return (
    <div ref={frame} className={cx(styles.frame)}>
      <div ref={host} className={cx(styles.host)} />
      {marks && <ScrollMarks marks={marks} />}
      {box && (
        <NoteBox
          ref={boxEl}
          // One box at a time, and its line may move under it: the draft stays.
          key="note"
          member={(notes ?? box.notes).member(box.anchor.node)}
          text={(box.note?.text ?? '') + box.typed}
          isNew={!box.note}
          onDraft={(draft) => {
            if (writing.current) writing.current.draft = draft;
          }}
          onSave={(text) => {
            if (!box.notes.write({ ...box.anchor, id: box.note?.id }, text)) return false;
            endBox();
            return true;
          }}
          onDelete={() => {
            if (box.note) box.notes.remove(box.note.id);
            endBox();
          }}
          onCancel={endBox}
        />
      )}
      {menu && (
        <CodeMenu
          menu={menu}
          onShowTable={
            onShowTable &&
            (() => {
              setMenu(null);
              setTimeout(onShowTable, 0);
            })
          }
          onClose={() => {
            setMenu(null);
            // React Aria gives the focus back to what had it, but the editor is in a shadow
            // root, out of its reach: Esc would leave it nowhere. Unless a click outside put
            // it somewhere on purpose, it goes back to the code.
            setTimeout(() => {
              const at = document.activeElement;
              if (!at || at === document.body || at === host.current) view.current?.focus();
            }, 0);
          }}
          onGoToDefinition={() => {
            setMenu(null);
            // Once the menu, which holds the focus while it is open, has gone: a jump within
            // this code focuses the editor, and the menu going away must not take it back.
            const { definition } = menu;
            if (definition) {
              setTimeout(() => {
                actions.current.goToDefinition(definition);
              }, 0);
            }
          }}
          onFindUsages={() => {
            setMenu(null);
            const { usages } = menu;
            if (usages) {
              setTimeout(() => {
                actions.current.findUsages(usages);
              }, 0);
            }
          }}
          onTrace={() => {
            setMenu(null);
            const { trace } = menu;
            if (trace) {
              setTimeout(() => {
                actions.current.trace(trace);
              }, 0);
            }
          }}
          onFlow={() => {
            setMenu(null);
            const { flow } = menu;
            if (flow) {
              setTimeout(() => {
                actions.current.flow(flow);
              }, 0);
            }
          }}
          onCalls={() => {
            setMenu(null);
            const { calls } = menu;
            if (calls) {
              setTimeout(() => {
                actions.current.calls(calls);
              }, 0);
            }
          }}
          onNote={() => {
            setMenu(null);
            const { notePos } = menu;
            if (notePos !== null) {
              setTimeout(() => {
                actions.current.note(notePos);
              }, 0);
            }
          }}
          onRename={() => {
            setMenu(null);
            const { renamePos } = menu;
            if (renamePos !== null) {
              setTimeout(() => {
                // The box gives the focus back to the code.
                view.current?.focus();
                actions.current.rename(renamePos);
              }, 0);
            }
          }}
          onBookmark={() => {
            setMenu(null);
            const { bookmarkPos } = menu;
            if (bookmarkPos !== null) {
              setTimeout(() => {
                // It opens nothing: the focus is the code's again.
                view.current?.focus();
                actions.current.bookmark(bookmarkPos);
              }, 0);
            }
          }}
          onCallGraph={() => {
            setMenu(null);
            const { callGraph } = menu;
            if (callGraph) {
              setTimeout(() => {
                actions.current.callGraph(callGraph);
              }, 0);
            }
          }}
          onFridaHook={() => {
            setMenu(null);
            const { fridaHook } = menu;
            if (fridaHook) {
              setTimeout(() => {
                // It opens nothing: the focus is the code's again, as after Copy.
                view.current?.focus();
                actions.current.fridaHook(fridaHook);
              }, 0);
            }
          }}
          onAddHook={() => {
            setMenu(null);
            const { fridaHook } = menu;
            if (fridaHook) {
              setTimeout(() => {
                // Where it says why not, or closes its question, the focus is the code's again.
                view.current?.focus();
                latest.current.onAddHook(fridaHook);
              }, 0);
            }
          }}
          onCopy={() => {
            setMenu(null);
            // Once the menu, which keeps the focus while it is open, has gone.
            setTimeout(() => {
              if (view.current) copySelection(view.current);
            }, 0);
          }}
        />
      )}
    </div>
  );
}

/**
 * `scroll` with the caret, which was at `column` and is at `head` now, still in sight. `wide`: the
 * width of a character.
 */
function besideCaret(
  current: EditorView,
  wide: number,
  scroll: ScrollSpot,
  column: number | undefined,
  head: number,
): ScrollSpot {
  if (scroll.left === undefined || column === undefined) return scroll;
  const { scrollDOM, contentDOM } = current;
  const gutter =
    contentDOM.getBoundingClientRect().left -
    scrollDOM.getBoundingClientRect().left +
    scrollDOM.scrollLeft;
  const now = head - current.state.doc.lineAt(head).from;
  const width = scrollDOM.clientWidth - gutter - wide;
  return { ...scroll, left: scrollLeftFor(scroll.left, (column - 1) * wide, now * wide, width) };
}

/** Where the caret is and how the code is scrolled (S2-03). */
function spotOf(current: EditorView, doc: CodeDocument | null) {
  // The height, in the document, at the top edge of the view.
  const top = current.scrollDOM.getBoundingClientRect().top - current.documentTop;
  const line = current.lineBlockAtHeight(Math.max(0, top));
  const head = current.state.selection.main.head;
  const at = current.state.doc.lineAt(head);
  const anchor = doc && anchorOf(doc, head);
  const topAnchor = doc && anchorOf(doc, line.from);
  return {
    at: head,
    position: { line: at.number, column: head - at.from + 1 },
    scroll: {
      line: line.from,
      offset: line.top - top,
      left: current.scrollDOM.scrollLeft,
    },
    top: current.state.doc.lineAt(line.from).number,
    ...(anchor && { anchor }),
    ...(topAnchor && { topAnchor }),
  };
}

/**
 * The editor copies its own selection (its copy handler), so it has to hold the focus when the
 * browser copies. The Clipboard API is no way round: the session denies every permission (S1-07),
 * clipboard writes included.
 */
function copySelection(view: EditorView) {
  view.focus();
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  document.execCommand('copy');
}

/** Put the matches of `find` in the editor, or none (S2-08). */
function applyFind(view: EditorView, find: FindSpec | null) {
  const matches = find ? findMatches(view.state, find) : NO_MATCHES;
  view.dispatch({ effects: setFindMatches.of(matches) });
}

/** Select a match from the selection, and bring it into sight if it is not (S2-08). */
function step(view: EditorView, find: FindSpec | null, dir: -1 | 0 | 1) {
  if (!find) return;
  const matches = view.state.field(findMatchesField);
  const { from, to } = view.state.selection.main;
  const range = findToward(view.state, find, matches, from, to, dir);
  if (!range) return;
  const seen = view.scrollDOM.getBoundingClientRect();
  const box = view.coordsAtPos(range[0]);
  const inSight = box !== null && box.top >= seen.top && box.bottom <= seen.bottom;
  view.dispatch({
    selection: { anchor: range[0], head: range[1] },
    effects: EditorView.scrollIntoView(range[0], { y: inSight ? 'nearest' : 'center', x: 'nearest' }),
  });
}

/** The lines with matches, as fractions of the code's height (fixed-height lines, no wrap). */
function marksOf(view: EditorView, ranges: readonly (readonly [number, number])[]): number[] {
  const out: number[] = [];
  let last = -1;
  for (const [from] of ranges) {
    const at = lineFraction(view, from);
    // One mark per row of the track, about: closer ones would draw on top of each other.
    if (at - last < 1 / MAX_MARKS) continue;
    out.push(at);
    last = at;
  }
  return out;
}

/** How far down the code the line of `pos` is, from 0 (the first) to under 1 (the last). */
function lineFraction(view: EditorView, pos: number): number {
  const { doc } = view.state;
  return (doc.lineAt(pos).number - 1) / doc.lines;
}

function sameMarks(a: FindMarks | null, b: FindMarks | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.scroller === b.scroller &&
    a.current === b.current &&
    a.at.length === b.at.length &&
    a.at.every((x, i) => x === b.at[i])
  );
}

/**
 * Where the matches are in the whole code, by the scrollbar (S2-08), as an editor's overview
 * ruler: lines in the track, the current one brighter. They let the clicks through to the
 * scrollbar, and show only when the code scrolls.
 */
function ScrollMarks({ marks }: { readonly marks: FindMarks }) {
  const { scroller } = marks;
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const width = scroller.offsetWidth - scroller.clientWidth;
      const scrolls = scroller.scrollHeight > scroller.clientHeight;
      setBox(scrolls && width > 0 ? { width, height: scroller.clientHeight } : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(scroller.firstElementChild ?? scroller);
    return () => {
      observer.disconnect();
    };
  }, [scroller]);
  if (!box) return null;
  return (
    <div
      className={cx(styles.marks)}
      style={{ width: box.width, height: box.height }}
      aria-hidden="true"
      data-find-marks={marks.at.length}
    >
      {marks.at.map((at) => (
        <span key={at} className={cx(styles.mark)} style={{ top: `${String(at * 100)}%` }} />
      ))}
      {marks.current !== null && (
        <span
          className={cx(styles.mark, styles.currentMark)}
          style={{ top: `${String(marks.current * 100)}%` }}
        />
      )}
    </div>
  );
}
