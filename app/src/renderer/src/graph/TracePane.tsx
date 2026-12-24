// The tab of a traced value (S3-16): a toolbar, the graph, the details of one function and a
// legend. Its state is the store's, so it can go away and come back as it was.
import { Check, Download, Maximize, Minus, Plus } from 'lucide-react';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { ToggleButton } from 'react-aria-components';
import {
  type ProjectSummary,
  type TracePlaceResult,
  type TracePoint,
} from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { FindBar } from '../code/FindBar';
import { formatCount } from '../format';
import { ipcErrorMessage } from '../ipc';
import { keysOf, matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { Tooltip, TooltipTrigger } from '../ui/Tooltip';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import { findBoxes, matchFrom, tracedName } from './find';
import { GraphCanvas, type GraphCanvasHandle } from './GraphCanvas';
import {
  classOf,
  cutPaths,
  cutText,
  limitText,
  leftOut,
  pathOf,
  placeOf,
  titleOf,
  waysOf,
  wayText,
  type Box,
  type Drawing,
} from './model';
import type { TraceSnapshot, TraceStore } from './trace-store';
import styles from './TracePane.module.css';

/** A trace still running after this long says so (a quick one never flashes it). */
const TRACING_AFTER_MS = 300;
/** How many functions more are asked for: of all that was left out, and of one branch. */
const SHOW_MORE = 100;
const FOLLOW_MORE = 25;
const NOTHING_FOUND: readonly number[] = [];

const DIRECTIONS = (['both', 'from', 'to'] as const).map((id) => ({
  id,
  ...strings.trace.directions[id],
}));

export interface TracePaneHandle {
  /** What the menu bar can do in the graph now (S2-23). */
  commands(): Partial<Record<'find' | 'findNext' | 'findPrevious' | 'exportTrace', () => void>>;
}

interface TracePaneProps {
  readonly ref?: Ref<TracePaneHandle>;
  readonly store: TraceStore;
  /** The value's name. */
  readonly name: string;
  /** The open APK: an exported graph says which it is of. */
  readonly project: ProjectSummary;
  /** Another tab is in front of it (Search): answers that open code are dropped. */
  readonly behind: boolean;
  /** How many times the focus was asked to come to the tab's content. */
  readonly focusRequest: number;
  readonly history: HistoryButtons;
  readonly onOpen: (placed: TracePlaceResult) => void;
  /** Esc: the focus goes back to the tree. */
  readonly onLeave: () => void;
}

export function TracePane({
  store,
  name,
  project,
  behind,
  focusRequest,
  history,
  onOpen,
  onLeave,
  ref,
}: TracePaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const canvas = useRef<GraphCanvasHandle>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const slow = useSlow(state.status === 'tracing');

  const current = drawing ? currentOf(drawing, state.selected) : 0;
  const shown = drawing?.boxes[current];
  const start = drawing?.boxes[drawing.origin];

  // The answer of trace/place goes through the latest handler, and only while this is in front.
  const latest = useRef({ onOpen, behind, mounted: true });
  useLayoutEffect(() => {
    latest.current = { ...latest.current, onOpen, behind };
  });
  useEffect(() => {
    latest.current.mounted = true;
    return () => {
      latest.current.mounted = false;
    };
  }, []);
  const open = (point: TracePoint | null) => {
    if (!point) return;
    setProblem(null);
    store.place(point).then(
      (placed) => {
        const now = latest.current;
        if (placed && now.mounted && !now.behind) now.onOpen(placed);
      },
      (e: unknown) => {
        setProblem(strings.trace.placeFailed(ipcErrorMessage(e)));
      },
    );
  };

  // To one HTML file (S3-19). The answer is of the drawing exported: another one takes it away.
  const [exported, setExported] = useState<Drawing | null>(null);
  const exporting = useRef(false);
  const exportGraph = async () => {
    if (!drawing || exporting.current) return;
    exporting.current = true;
    setProblem(null);
    setExported(null);
    try {
      const html = await store.document({
        name,
        project,
        forjaVersion: __FORJA_VERSION__,
        date: new Date(),
      });
      if (html !== null && (await window.forja.trace.export(html, name)) === 'saved') {
        setExported(drawing);
      }
    } catch (e) {
      setProblem(strings.trace.exportFailed(ipcErrorMessage(e)));
    } finally {
      exporting.current = false;
    }
  };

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

  // The limit (S3-18): more can be followed while nothing else is under way.
  const limited = drawing?.limited ?? null;
  const atRest = state.status === 'done' || state.status === 'stopped';
  const canFollow = atRest && limited?.room === true;
  const follow = (nodeId: string | null, more: number) => {
    // The button that asked goes away: the graph takes its focus, at the selected box.
    canvas.current?.focus();
    void store.expand(nodeId, more);
  };
  const followSelected = () => {
    if (canFollow && shown && leftOut(shown.node) > 0) follow(shown.node.id, FOLLOW_MORE);
  };
  const followAll = () => {
    if (canFollow) follow(null, SHOW_MORE);
  };

  // Find in the graph (S3-18): only what is drawn is searched.
  const { open: finding, text: sought } = state.find;
  const found = useMemo(
    () => (drawing && finding ? findBoxes(drawing, sought, tracedName) : NOTHING_FOUND),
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
    const i = matchFrom(drawing, findBoxes(drawing, text, tracedName), current, dir);
    const box = i === null ? undefined : drawing.boxes[i];
    if (i === null || !box) return;
    canvas.current?.show(i);
    store.select(box.node.id);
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
            exportTrace: () => void exportGraph(),
          }
        : {},
  }));

  // Ctrl+F, F3 and Shift+F3, and Ctrl+E; Esc closes the bar, or else goes back to the tree.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.defaultPrevented) return;
    const previous = matches(e, 'findPrevious');
    if (matches(e, 'find')) openFind();
    else if (previous || matches(e, 'findNext')) stepFind(previous ? -1 : 1);
    else if (matches(e, 'exportTrace')) void exportGraph();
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
      aria-label={strings.trace.region}
      onKeyDown={onKeyDown}
    >
      <div className={cx(styles.bar)}>
        <HistoryNav history={history} />
        <p className={cx(styles.what)}>
          {strings.trace.tab}{' '}
          <span className={cx(styles.value, 'ident')}>
            <OddName text={name} />
          </span>
          {start && start.node.kind !== 'field' && (
            <>
              , {strings.trace.in}{' '}
              <span className={cx(styles.value, 'ident')}>
                <OddName text={`${start.node.owner}.${start.node.name}`} />
              </span>
            </>
          )}
        </p>
        <Segmented
          label={strings.trace.direction}
          options={DIRECTIONS}
          selected={state.filter.direction}
          onChange={(direction) => {
            store.setFilter({ direction });
          }}
        />
        <div className={cx(styles.filters)} role="group" aria-label={strings.trace.filters}>
          <FilterToggle
            label={strings.trace.possiblePaths}
            isSelected={state.filter.possible}
            onChange={(possible) => {
              store.setFilter({ possible });
            }}
          />
          <FilterToggle
            label={strings.trace.libraryFunctions}
            isSelected={state.filter.libraries}
            onChange={(libraries) => {
              store.setFilter({ libraries });
            }}
          />
        </div>
        <div className={cx(styles.zoom)}>
          <IconButton
            label={strings.trace.zoomOut}
            shortcut={['-']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(-1)}
          >
            <Minus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.trace.zoomIn}
            shortcut={['+']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.zoom(1)}
          >
            <Plus {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.trace.fit}
            shortcut={['0']}
            isDisabled={!drawing}
            onPress={() => canvas.current?.fit()}
          >
            <Maximize {...iconProps} />
          </IconButton>
          <IconButton
            label={strings.trace.exportButton}
            shortcut={keysOf('exportTrace')}
            isDisabled={!drawing}
            onPress={() => void exportGraph()}
          >
            <Download {...iconProps} />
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
            {drawing && (
              <GraphCanvas
                ref={canvas}
                drawing={drawing}
                view={state.view}
                onView={(view, fitted) => {
                  store.setView(view, fitted);
                }}
                found={marked}
                onFollow={followSelected}
                onMore={followAll}
                current={current}
                selected={state.selected}
                onSelect={(id) => {
                  store.select(id);
                }}
                onOpenBox={(i) => {
                  open(placeOf(drawing, i));
                }}
                onOpenLine={(line) => {
                  open(drawing.edges[line.edges[0] ?? -1]?.places[0] ?? null);
                }}
              />
            )}
            <Notice
              state={state}
              slow={slow}
              onStop={() => {
                // The button goes away: the graph takes its focus, or the pane with none yet.
                (canvas.current ?? pane.current)?.focus();
                store.stop();
              }}
              onResume={() => {
                (canvas.current ?? pane.current)?.focus();
                void store.resume();
              }}
              onAgain={() => {
                pane.current?.focus();
                void store.run();
              }}
              onNames={() => {
                (canvas.current ?? pane.current)?.focus();
                void store.redraw();
              }}
            />
          </div>
          {drawing && shown && (
            <Details
              drawing={drawing}
              box={shown}
              index={current}
              onOpen={open}
              onFollow={canFollow && leftOut(shown.node) > 0 ? followSelected : null}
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
        {drawing && problem === null && (
          // Not read out slice by slice: the count when it ends.
          <span role="status" aria-busy={state.status === 'tracing'}>
            {summary(drawing)}
          </span>
        )}
        <span role="status">{exported !== null && exported === drawing && strings.trace.exported}</span>
        {canFollow && (
          <Followed
            label={strings.trace.showMore(SHOW_MORE)}
            keys={keysOf('traceMore')}
            onPress={followAll}
          />
        )}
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

/** A button that follows past the limit, its key in the tooltip. */
function Followed({
  label,
  keys,
  onPress,
}: {
  readonly label: string;
  readonly keys: readonly string[];
  readonly onPress: () => void;
}) {
  return (
    <TooltipTrigger>
      <Button onPress={onPress}>{label}</Button>
      <Tooltip>
        {label}
        <Shortcut keys={keys} />
      </Tooltip>
    </TooltipTrigger>
  );
}

/** Where the selected box is among the matches, or why there are none. */
export function countOf(text: string, found: readonly number[], current: number): string {
  if (text === '') return '';
  if (found.length === 0) return strings.find.none;
  const total = formatCount(found.length);
  const at = found.indexOf(current);
  return at < 0
    ? strings.find.matches(found.length, total)
    : strings.find.of(formatCount(at + 1), total);
}

/** On or off, like a scope of the search. Its name stays whole where its label is cut short. */
export function FilterToggle({
  label: [short, rest],
  isSelected,
  onChange,
}: {
  readonly label: readonly [string, string];
  readonly isSelected: boolean;
  readonly onChange: (selected: boolean) => void;
}) {
  return (
    <ToggleButton className={cx(styles.filter)} isSelected={isSelected} onChange={onChange}>
      <Check {...iconProps} size={12} className={cx(styles.check)} />
      <span>
        {short} <span className={cx(styles.rest)}>{rest}</span>
      </span>
    </ToggleButton>
  );
}

/** The selected box, or the start. */
function currentOf(drawing: Drawing, selected: string | null): number {
  const at = drawing.boxes.findIndex((b) => b.node.id === selected);
  return at < 0 ? drawing.origin : at;
}

function summary({ boxes, hidden, limited }: Drawing): string {
  const functions = boxes.filter((b) => b.node.kind !== 'field').length;
  const cuts = cutPaths(boxes);
  const parts = [strings.trace.functions(functions)];
  if (hidden > 0) parts.push(strings.trace.hidden(hidden));
  if (limited) parts.push(limitText(limited));
  if (cuts > 0) parts.push(strings.trace.cutPaths(cuts));
  return parts.join(' ');
}

/** Whether `running` has lasted TRACING_AFTER_MS. */
export function useSlow(running: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      setSlow(true);
    }, TRACING_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [running]);
  return running && slow;
}

/** What there is to say about the trace itself, over the canvas. */
function Notice({
  state,
  slow,
  onStop,
  onResume,
  onAgain,
  onNames,
}: {
  readonly state: TraceSnapshot;
  readonly slow: boolean;
  readonly onStop: () => void;
  readonly onResume: () => void;
  readonly onAgain: () => void;
  readonly onNames: () => void;
}) {
  const { status, drawing, oldNames, redraw } = state;
  let text: string | null = null;
  let hint: string | null = null;
  let action: 'stop' | 'resume' | 'again' | 'names' | null = null;
  switch (status) {
    case 'tracing':
      if (slow) [text, action] = [strings.trace.tracing, 'stop'];
      break;
    case 'done':
      if (oldNames) {
        text = strings.trace.oldNames;
        action = redraw === 'trace' ? 'again' : redraw;
        break;
      }
      // Only the start: say so in words.
      if (drawing?.edges.length === 0) {
        text =
          drawing.hidden > 0
            ? strings.trace.allHidden
            : strings.trace.noOthers[drawing.filter.direction];
      }
      break;
    case 'stopped':
      [text, action] = [drawing ? strings.trace.stopped : strings.trace.stoppedEmpty, 'resume'];
      break;
    case 'lost':
      [text, action] = [strings.trace.lost, 'again'];
      break;
    case 'notFound':
      [text, hint] = [strings.trace.notFound, strings.trace.notFoundHint];
      break;
    case 'failed':
      [text, action] = [strings.trace.failed(state.error ?? ''), 'again'];
      break;
  }
  if (text === null) return null;
  // The value is not where it was in the code: it cannot be traced again from here.
  if (redraw === null && (action === 'again' || action === 'resume' || (status === 'done' && oldNames))) {
    [hint, action] = [strings.trace.moved, null];
  }
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null}>
      <p>{text}</p>
      {hint && <p className={cx(styles.hint)}>{hint}</p>}
      {action === 'stop' && <Button onPress={onStop}>{strings.trace.stop}</Button>}
      {action === 'resume' && <Button onPress={onResume}>{strings.trace.resume}</Button>}
      {action === 'again' && <Button onPress={onAgain}>{strings.trace.again}</Button>}
      {action === 'names' && <Button onPress={onNames}>{strings.trace.newNames}</Button>}
    </NoticeBox>
  );
}

export function NoticeBox({ over, children }: { readonly over: boolean; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useHandOffFocus(box);
  return (
    <div ref={box} className={cx(styles.notice, over && styles.over)} role="status">
      {children}
    </div>
  );
}

/** The selected function: every way in and out of it, each a way to its place in the code. */
function Details({
  drawing,
  box,
  index,
  onOpen,
  onFollow,
}: {
  readonly drawing: Drawing;
  readonly box: Box;
  readonly index: number;
  readonly onOpen: (point: TracePoint | null) => void;
  /** Null if the limit cut nothing here, or no more can be asked for. */
  readonly onFollow: (() => void) | null;
}) {
  const { node } = box;
  const show = placeOf(drawing, index);
  const ways = (side: 'in' | 'out') => {
    const list = waysOf(drawing, index, side).flatMap(({ edge, other }) =>
      edge.places.map((point, i) => ({ edge, other, point, i })),
    );
    const hidden = drawing.hiddenWays[index]?.[side] ?? 0;
    const none = side === 'in' ? strings.trace.nothingIn : strings.trace.nothingOut;
    const note = hidden > 0 ? strings.trace.hiddenWays(hidden) : list.length === 0 ? none : null;
    return (
      <>
      {list.length > 0 && <ul>
        {list.map(({ edge, other, point, i }, key) => {
          const way = wayText(edge);
          return (
            <li key={key}>
              <button type="button" className={cx(styles.way)} onClick={() => { onOpen(point); }}>
                <span className="ident">
                  <OddName text={pathOf(other.node)} />
                </span>
                <small>
                  {way.code ? (
                    <span className="ident">
                      <OddName text={way.text} />
                    </span>
                  ) : (
                    edge.way === 'return' ? way.text : strings.trace.as(way.text)
                  )}
                  {!edge.certain && `, ${strings.trace.possible}`}
                  {edge.places.length > 1 && `, ${strings.trace.place(i + 1, edge.places.length)}`}
                </small>
              </button>
            </li>
          );
        })}
      </ul>}
      {note && <p className={cx(styles.none)}>{note}</p>}
      </>
    );
  };
  return (
    <aside className={cx(styles.side)} aria-label={strings.trace.details}>
      <h2 className="ident">
        <OddName text={titleOf(node)} />
        {node.params && <OddName text={node.params} />}
      </h2>
      <p className={cx(styles.where, 'ident')}>
        <OddName text={classOf(node)} />
      </p>
      {node.cuts.map((cut, i) => (
        <p key={i} className={cx(styles.cut)}>
          {cutText(cut)}
        </p>
      ))}
      {onFollow && (
        <div className={cx(styles.follow)}>
          <Followed label={strings.trace.followIt} keys={keysOf('traceExpand')} onPress={onFollow} />
        </div>
      )}
      <Button
        isDisabled={!show}
        onPress={() => {
          onOpen(show);
        }}
      >
        {strings.trace.show}
      </Button>
      <h3>{strings.trace.comesIn}</h3>
      {ways('in')}
      <h3>{strings.trace.goesOn}</h3>
      {ways('out')}
    </aside>
  );
}
