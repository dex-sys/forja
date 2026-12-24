// The tab of a class's calls (S2-18): a toolbar, the graph, the details of one box and a legend.
// Its state is the store's, so it can go away and come back as it was.
import { Maximize, Minus, Plus } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react';
import { CALLS_MAX } from '@shared/calls';
import {
  DECLARATION,
  type CallEdge,
  type CallNode,
  type TracePlaceResult,
  type TracePoint,
} from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { FindBar } from '../code/FindBar';
import { formatCount } from '../format';
import { ipcErrorMessage } from '../ipc';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import {
  detailsOf,
  functionTitle,
  hasFlow,
  noneOf,
  rowsOf,
  type CallsBox,
  type CallsDrawing,
  type CallsWay,
} from './calls-model';
import { callsMove } from './calls-navigate';
import { CallsScene } from './CallsScene';
import type { CallsSnapshot, CallsStore } from './calls-store';
import { findBoxes, matchFrom } from './find';
import { GraphStage, type GraphStageHandle } from './GraphStage';
import { classOf } from './model';
import { countOf, FilterToggle, NoticeBox, useSlow } from './TracePane';
import styles from './TracePane.module.css';

/** A click waits this long for a second one, which asks for the flow graph instead. */
const DOUBLE_CLICK_MS = 250;
const NOTHING_FOUND: readonly number[] = [];
const searchOf = (box: CallsBox) => box.search;

export interface CallsPaneHandle {
  /** What the menu bar can do in the graph now (S2-23). */
  commands(): Partial<Record<'find' | 'findNext' | 'findPrevious', () => void>>;
}

interface CallsPaneProps {
  readonly ref?: Ref<CallsPaneHandle>;
  readonly store: CallsStore;
  /** The class's name. */
  readonly name: string;
  /** Another tab is in front of it (Search): nothing here takes the code. */
  readonly behind: boolean;
  /** How many times the focus was asked to come to the tab's content. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  /** A function's declaration, or a place where a call is made. */
  readonly onOpen: (placed: TracePlaceResult) => void;
  readonly onFlow: (node: CallNode) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function CallsPane({
  store,
  name,
  behind,
  focusRequest,
  history,
  onOpen,
  onFlow,
  onLeave,
  ref,
}: CallsPaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const canvas = useRef<GraphStageHandle>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const slow = useSlow(state.status === 'loading');
  const current = drawing ? currentOf(drawing, state.selected) : 0;
  const shown = drawing?.boxes[current];

  // Stable handlers for the scene, so that panning redraws the transform alone.
  const latest = useRef({ drawing, behind, onOpen, onFlow, mounted: true });
  useLayoutEffect(() => {
    latest.current = { ...latest.current, drawing, behind, onOpen, onFlow };
  });
  /** The click that waits for a second one. */
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopWaiting = useCallback(() => {
    clearTimeout(waiting.current);
  }, []);
  useEffect(() => {
    latest.current.mounted = true;
    return () => {
      latest.current.mounted = false;
      stopWaiting();
    };
  }, [stopWaiting]);

  /** The answers to `trace/place` asked for so far: only the last one is gone to. */
  const places = useRef(0);
  const openPlace = useCallback((point: TracePoint) => {
    const asked = ++places.current;
    setProblem(null);
    window.forja.trace.place(point).then(
      (placed) => {
        const now = latest.current;
        if (placed && asked === places.current && now.mounted && !now.behind) now.onOpen(placed);
      },
      (e: unknown) => {
        if (asked === places.current) setProblem(strings.trace.placeFailed(ipcErrorMessage(e)));
      },
    );
  }, []);

  /** The function of box `i`, null for a class's box. */
  const nodeAt = (i: number): CallNode | null => {
    const on = latest.current.drawing;
    const box = on?.boxes[i];
    return box?.kind === 'function' ? (on?.nodes[box.nodes[0] ?? -1] ?? null) : null;
  };
  // Asked as a place: its class may be one that jadx writes in another, and cannot be opened.
  const openDeclaration = useCallback(
    (node: CallNode) => {
      if (node.inApp && !latest.current.behind) {
        openPlace({ methodId: node.id, offset: DECLARATION });
      }
    },
    [openPlace],
  );
  const showFlow = useCallback(
    (i: number) => {
      stopWaiting();
      const node = nodeAt(i);
      if (node && hasFlow(node)) latest.current.onFlow(node);
    },
    [stopWaiting],
  );
  const press = useCallback(
    (i: number, clicks: number) => {
      stopWaiting();
      const box = latest.current.drawing?.boxes[i];
      if (box?.kind === 'class') {
        // The second click of a double click would undo the first.
        if (clicks < 2) store.toggle(box.id);
        return;
      }
      const node = nodeAt(i);
      if (!node || clicks > 1) return;
      // The pointer may be on its way to a double click; a key is not.
      if (clicks === 0 || !hasFlow(node)) openDeclaration(node);
      else {
        waiting.current = setTimeout(() => {
          openDeclaration(node);
        }, DOUBLE_CLICK_MS);
      }
    },
    [store, stopWaiting, openDeclaration],
  );
  const toggle = useCallback(
    (id: string) => {
      store.toggle(id);
    },
    [store],
  );
  const select = useCallback(
    (id: string) => {
      store.select(id);
    },
    [store],
  );
  const openLine = useCallback(
    (i: number) => {
      const place = latest.current.drawing?.lines[i]?.place;
      if (place) openPlace(place);
    },
    [openPlace],
  );

  // A function asked for from the code comes into sight, once there is a view to move.
  useEffect(() => {
    if (!state.reveal || !state.transform || !drawing) return;
    canvas.current?.show(current);
    store.revealed();
  }, [store, state.reveal, state.transform, drawing, current]);

  // The focus comes to the graph when the tab does; while there is no graph yet the pane holds
  // it, and hands it on when the graph arrives.
  const seen = useRef<number | null>(null);
  useEffect(() => {
    const asked = seen.current !== focusRequest;
    seen.current = focusRequest;
    if (!asked && document.activeElement !== pane.current) return;
    if (canvas.current) canvas.current.focus();
    else pane.current?.focus();
  }, [focusRequest, drawing]);

  // Find in the graph: only what is drawn is searched.
  const { open: finding, text: sought } = state.find;
  const found = useMemo(
    () => (drawing && finding ? findBoxes(drawing, sought, searchOf) : NOTHING_FOUND),
    [drawing, finding, sought],
  );
  const marked = useMemo(() => new Set(found), [found]);
  const findInput = useRef<HTMLInputElement>(null);
  const focusFind = useRef(false);
  useEffect(() => {
    if (!focusFind.current || !findInput.current) return;
    focusFind.current = false;
    findInput.current.focus();
    findInput.current.select();
  });
  const openFind = () => {
    if (!drawing) return;
    focusFind.current = true;
    store.setFind({ open: true });
  };
  const goToMatch = (text: string, dir: -1 | 0 | 1) => {
    if (!drawing) return;
    const i = matchFrom(drawing, findBoxes(drawing, text, searchOf), current, dir);
    const box = i === null ? undefined : drawing.boxes[i];
    if (i === null || !box) return;
    canvas.current?.show(i);
    store.select(box.id);
  };
  const stepFind = (dir: -1 | 1) => {
    if (sought === '') {
      openFind();
      return;
    }
    // With the bar closed it opens, and goes on with the last text.
    if (!finding) store.setFind({ open: true });
    goToMatch(sought, dir);
  };
  const closeFind = () => {
    store.setFind({ open: false });
    canvas.current?.focus();
  };
  useImperativeHandle(ref, () => ({
    commands: () =>
      drawing
        ? {
            find: openFind,
            findNext: () => {
              stepFind(1);
            },
            findPrevious: () => {
              stepFind(-1);
            },
          }
        : {},
  }));

  // The keys of a box: E folds its class, Space shows its flow graph.
  const onBoxKey = (e: ReactKeyboardEvent): boolean => {
    const at = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-box]') : null;
    const box = at ? drawing?.boxes[Number(at.dataset.box)] : undefined;
    if (!at || !box) return false;
    if (matches(e, 'callsUnfold')) {
      if (!e.repeat) store.toggle(box.id);
    } else if (box.kind === 'function' && matches(e, 'callsFlow')) {
      if (!e.repeat) showFlow(Number(at.dataset.box));
    } else return false;
    return true;
  };

  // Ctrl+F, F3 and Shift+F3; Esc closes the bar, or else goes back to the tree.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    const previous = matches(e, 'findPrevious');
    if (matches(e, 'find')) openFind();
    else if (previous || matches(e, 'findNext')) stepFind(previous ? -1 : 1);
    else if (e.key === 'Escape' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
      if (finding) closeFind();
      else onLeave();
    } else return;
    e.preventDefault();
  };

  return (
    <section
      ref={pane}
      tabIndex={-1}
      className={cx(styles.pane)}
      data-area="main"
      aria-label={strings.calls.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <p className={cx(styles.what)}>
          {strings.calls.tab}{' '}
          <span className={cx(styles.value, 'ident')}>
            <OddName text={name} />
          </span>
        </p>
        <div className={cx(styles.filters)} role="group" aria-label={strings.calls.filters}>
          <FilterToggle
            label={strings.calls.others}
            isSelected={state.filter.others}
            onChange={(others) => {
              store.setFilter({ others });
            }}
          />
          <FilterToggle
            label={strings.calls.libraries}
            isSelected={state.filter.libraries}
            onChange={(libraries) => {
              store.setFilter({ libraries });
            }}
          />
        </div>
        <div className={cx(styles.zoom)}>
          <IconButton
            label={strings.calls.zoomOut}
            shortcut={['-']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(-1)}
          >
            <Minus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.calls.zoomIn}
            shortcut={['+']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(1)}
          >
            <Plus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.calls.fit}
            shortcut={['0']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.fit()}
          >
            <Maximize {...iconProps} />
          </IconButton>
        </div>
      </div>
      <div className={cx(styles.body)}>
        {finding && drawing && (
          <FindBar
            label={strings.trace.findRegion}
            text={sought}
            count={{ text: countOf(sought, found, current), error: false }}
            some={found.length > 0}
            onText={(text) => {
              store.setFind({ text });
              goToMatch(text, 0);
            }}
            onStep={stepFind}
            onClose={closeFind}
            inputRef={findInput}
          />
        )}
        <div className={cx(styles.main)}>
          <div className={cx(styles.stageBox)}>
            {drawing && drawing.boxes.length > 0 && (
              <GraphStage
                ref={canvas}
                drawing={drawing}
                view={state.transform}
                onView={(view) => {
                  // The pointer is doing something else than opening.
                  stopWaiting();
                  store.setView(view);
                }}
                current={current}
                selected={state.selected}
                onSelect={select}
                move={(from, key) => callsMove(drawing, from, key)}
                onKey={onBoxKey}
                label={strings.calls.graph}
                found={marked}
                // A new graph too big to fit opens around the function asked for.
                fitAround={drawing.boxes[current]}
              >
                {(scene) => (
                  <CallsScene
                    drawing={drawing}
                    region={scene.region}
                    labelled={scene.labelled}
                    current={current}
                    selected={state.selected}
                    found={scene.found}
                    onSelect={select}
                    onPress={press}
                    onDouble={showFlow}
                    onOpenLine={openLine}
                  />
                )}
              </GraphStage>
            )}
            <Notice
              state={state}
              slow={slow}
              onAgain={() => {
                pane.current?.focus();
                void store.retry();
              }}
            />
          </div>
          {drawing && shown && (
            <Details
              drawing={drawing}
              index={current}
              onDeclaration={openDeclaration}
              onPlace={openPlace}
              onFlow={showFlow}
              onToggle={toggle}
            />
          )}
        </div>
      </div>
      <div className={cx(styles.foot)}>
        {problem !== null && (
          <span className={cx(styles.problem)} role="alert">
            {problem}
          </span>
        )}
        {drawing && problem === null && <span role="status">{summary(drawing)}</span>}
        <span className={cx(styles.grow)} />
        <span className={cx(styles.legend)}>
          <svg aria-hidden="true">
            <line x1="0" y1="4" x2="30" y2="4" className={cx(styles.edge)} />
          </svg>
          {strings.trace.certainLegend}
        </span>
        <span className={cx(styles.legend)}>
          <svg aria-hidden="true">
            <line x1="0" y1="4" x2="30" y2="4" className={cx(styles.edge, styles.possible)} />
          </svg>
          {strings.trace.possibleLegend}
        </span>
      </div>
    </section>
  );
}

/** The selected box, or the start. */
function currentOf(drawing: CallsDrawing, selected: string | null): number {
  const at = drawing.boxes.findIndex((b) => b.id === selected);
  return at < 0 ? drawing.origin : at;
}

function summary({ nodes, hidden, left, partial }: CallsDrawing): string {
  const functions = nodes.length - hidden;
  const parts = [strings.calls.functions(functions, formatCount(functions))];
  if (hidden > 0) parts.push(strings.trace.hidden(hidden));
  if (left > 0) {
    parts.push(strings.calls.notShown(formatCount(CALLS_MAX), left, formatCount(left)));
  }
  if (partial) parts.push(strings.calls.partial);
  return parts.join(' ');
}

/** What there is to say about the graph itself, over the canvas. */
function Notice({
  state,
  slow,
  onAgain,
}: {
  readonly state: CallsSnapshot;
  readonly slow: boolean;
  readonly onAgain: () => void;
}) {
  const { status, drawing, error } = state;
  let text: string | null = null;
  switch (status) {
    case 'loading':
      if (slow) text = strings.calls.making;
      break;
    case 'failed':
      text = error === null ? strings.calls.unfinished : strings.calls.failed(error);
      break;
    case 'done':
      if (drawing?.boxes.length === 0) text = strings.calls.empty;
      break;
  }
  if (text === null) return null;
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null && drawing.boxes.length > 0}>
      <p>{text}</p>
      {status === 'failed' && <Button onPress={onAgain}>{strings.calls.again}</Button>}
    </NoticeBox>
  );
}

/** The rows of a list of the details at first, and how many more each time. */
const ROWS = 200;

/** The calls one way of the box in the details. */
function Ways({
  ways,
  none,
  endOf,
  onDeclaration,
  onPlace,
}: {
  readonly ways: readonly CallsWay[];
  /** What to say if there are none. */
  readonly none: string;
  /** Of a class's box, its function in the call: it is one of several. */
  readonly endOf: (edge: CallEdge) => CallNode | undefined;
  readonly onDeclaration: (node: CallNode) => void;
  readonly onPlace: (point: TracePoint) => void;
}) {
  const [limit, setLimit] = useState(ROWS);
  const list = useRef<HTMLUListElement>(null);
  const rows = useMemo(() => rowsOf(ways), [ways]);
  // The button may be gone once pressed: the focus goes to the first of the new rows.
  useEffect(() => {
    if (limit > ROWS) list.current?.children[limit - ROWS]?.querySelector('button')?.focus();
  }, [limit]);
  if (rows.length === 0) return <p className={cx(styles.none)}>{none}</p>;
  const left = rows.length - limit;
  return (
    <>
      <ul ref={list}>
        {rows.slice(0, limit).map(({ way: { edge, other }, point, nth }, i) => {
          const end = endOf(edge);
          const kind =
            edge.kind === 'implementation'
              ? strings.calls.implementedBy
              : edge.through
                ? `${strings.calls.through}${edge.through}`
                : null;
          const small = [
            kind,
            edge.certain ? null : strings.trace.possible,
            edge.places.length > 1 ? strings.trace.place(nth + 1, edge.places.length) : null,
          ].filter((part) => part !== null);
          return (
            <li key={i}>
              <button
                type="button"
                className={cx(styles.way)}
                disabled={!point && !other.inApp}
                onClick={() => {
                  // A call with no place in the code, an implementation: to the function itself.
                  if (point) onPlace(point);
                  else onDeclaration(other);
                }}
              >
                <span className="ident">
                  {/* Our separator stays out of OddName, which would mark it as the APK's. */}
                  {end && (
                    <>
                      <OddName text={functionTitle(end)} />
                      {' · '}
                    </>
                  )}
                  <OddName text={`${other.owner}.${functionTitle(other)}`} />
                </span>
                {small.length > 0 && (
                  <small>
                    <OddName text={small.join(', ')} />
                  </small>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {left > 0 && (
        <Button
          onPress={() => {
            setLimit(limit + ROWS);
          }}
        >
          {strings.calls.moreWays(Math.min(left, ROWS))}
        </Button>
      )}
    </>
  );
}

/**
 * The selected box: every call of and to it, each a way to its place in the code. Its props stay
 * the same while the graph moves, so that panning does not draw its lists again.
 */
const Details = memo(function Details({
  drawing,
  index,
  onDeclaration,
  onPlace,
  onFlow,
  onToggle,
}: {
  readonly drawing: CallsDrawing;
  readonly index: number;
  readonly onDeclaration: (node: CallNode) => void;
  readonly onPlace: (point: TracePoint) => void;
  readonly onFlow: (index: number) => void;
  readonly onToggle: (id: string) => void;
}) {
  const { calledBy, calls } = useMemo(() => detailsOf(drawing, index), [drawing, index]);
  const box = drawing.boxes[index];
  if (!box) return null;
  const first = drawing.nodes[box.nodes[0] ?? -1];
  const node = box.kind === 'function' ? first : undefined;
  const list = (ways: readonly CallsWay[], side: 'calledBy' | 'calls') => (
    <Ways
      key={`${box.id} ${side}`}
      ways={ways}
      none={noneOf(drawing, index, side)}
      endOf={(edge) => (node ? undefined : drawing.nodes[side === 'calls' ? edge.from : edge.to])}
      onDeclaration={onDeclaration}
      onPlace={onPlace}
    />
  );
  return (
    <aside className={cx(styles.side)} aria-label={strings.calls.details}>
      <h2 className="ident">
        <OddName text={node ? box.title + box.subtitle : box.title} />
      </h2>
      <p className={cx(styles.where, 'ident')}>
        <OddName text={first ? (node ? classOf(first) : first.packageName) : ''} />
      </p>
      {box.notes.map((note) => (
        <p key={note} className={cx(styles.cut)}>
          {note}
        </p>
      ))}
      {node ? (
        <div className={cx(styles.actions)}>
          <Button
            isDisabled={!node.inApp}
            onPress={() => {
              onDeclaration(node);
            }}
          >
            {strings.calls.show}
          </Button>
          {hasFlow(node) && (
            <Button
              onPress={() => {
                onFlow(index);
              }}
            >
              {strings.calls.flow}
            </Button>
          )}
        </div>
      ) : (
        <Button
          onPress={() => {
            onToggle(box.id);
          }}
        >
          {box.open ? strings.calls.fold : strings.calls.unfold}
        </Button>
      )}
      {calledBy && (
        <>
          <h3>{strings.calls.calledBy}</h3>
          {list(calledBy, 'calledBy')}
        </>
      )}
      {calls && (
        <>
          <h3>{strings.calls.calling}</h3>
          {list(calls, 'calls')}
        </>
      )}
    </aside>
  );
});
