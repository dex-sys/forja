// The tab of a traced value (S3-16): a toolbar, the graph, the details of one function and a
// legend. Its state is the store's, so it can go away and come back as it was.
import { Check, Maximize, Minus, Plus } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ToggleButton } from 'react-aria-components';
import type { TracePlaceResult, TracePoint } from '@shared/protocol';
import { HistoryNav, type HistoryButtons } from '../code/CodePane';
import { ipcErrorMessage } from '../ipc';
import { strings } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Segmented } from '../ui/Segmented';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import { GraphCanvas, type GraphCanvasHandle } from './GraphCanvas';
import { classOf, cutText, isCut, pathOf, placeOf, titleOf, waysOf, wayText, type Box, type Drawing } from './model';
import type { TraceSnapshot, TraceStore } from './trace-store';
import styles from './TracePane.module.css';

/** A trace still running after this long says so (a quick one never flashes it). */
const TRACING_AFTER_MS = 300;

const DIRECTIONS = (['both', 'from', 'to'] as const).map((id) => ({
  id,
  ...strings.trace.directions[id],
}));

interface TracePaneProps {
  readonly store: TraceStore;
  /** The value's name. */
  readonly name: string;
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
  behind,
  focusRequest,
  history,
  onOpen,
  onLeave,
}: TracePaneProps) {
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { drawing } = state;
  const pane = useRef<HTMLElement>(null);
  const canvas = useRef<GraphCanvasHandle>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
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
    setPlaceError(null);
    store.place(point).then(
      (placed) => {
        const now = latest.current;
        if (placed && now.mounted && !now.behind) now.onOpen(placed);
      },
      (e: unknown) => {
        setPlaceError(ipcErrorMessage(e));
      },
    );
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

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Escape' || e.repeat || e.nativeEvent.defaultPrevented) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    onLeave();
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
        </div>
      </div>
      <div className={cx(styles.main)}>
        <div className={cx(styles.stageBox)}>
          {drawing && (
            <GraphCanvas
              ref={canvas}
              drawing={drawing}
              view={state.view}
              onView={(view) => {
                store.setView(view);
              }}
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
              store.stop();
              pane.current?.focus();
            }}
            onAgain={() => {
              pane.current?.focus();
              void store.run();
            }}
          />
        </div>
        {drawing && shown && (
          <Details drawing={drawing} box={shown} index={current} onOpen={open} />
        )}
      </div>
      <div className={cx(styles.foot)}>
        {placeError !== null && (
          <span className={cx(styles.problem)} role="alert">
            {strings.trace.placeFailed(placeError)}
          </span>
        )}
        {drawing && placeError === null && <span role="status">{summary(drawing)}</span>}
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

/** On or off, like a scope of the search. Its name stays whole where its label is cut short. */
function FilterToggle({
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

function summary(drawing: Drawing): string {
  const functions = drawing.boxes.filter((b) => b.node.kind !== 'field').length;
  const cuts = drawing.boxes.reduce((n, b) => n + b.node.cuts.filter(isCut).length, 0);
  return [
    strings.trace.functions(functions),
    ...(drawing.hidden > 0 ? [strings.trace.hidden(drawing.hidden)] : []),
    ...(cuts > 0 ? [strings.trace.cutPaths(cuts)] : []),
  ].join(' ');
}

/** Whether `running` has lasted TRACING_AFTER_MS. */
function useSlow(running: boolean): boolean {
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
  onAgain,
}: {
  readonly state: TraceSnapshot;
  readonly slow: boolean;
  readonly onStop: () => void;
  readonly onAgain: () => void;
}) {
  const { status, drawing } = state;
  let text: string | null = null;
  let hint: string | null = null;
  let action: 'stop' | 'again' | null = null;
  switch (status) {
    case 'tracing':
      if (slow) [text, action] = [strings.trace.tracing, 'stop'];
      break;
    case 'done':
      // Only the start: say so in words.
      if (drawing?.edges.length === 0) {
        text =
          drawing.hidden > 0
            ? strings.trace.allHidden
            : strings.trace.noOthers[drawing.filter.direction];
      }
      break;
    case 'stopped':
      [text, action] = [drawing ? strings.trace.stopped : strings.trace.stoppedEmpty, 'again'];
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
  return (
    // One for each status, so that a button going away hands its focus to the pane.
    <NoticeBox key={status} over={drawing !== null}>
      <p>{text}</p>
      {hint && <p className={cx(styles.hint)}>{hint}</p>}
      {action === 'stop' && <Button onPress={onStop}>{strings.trace.stop}</Button>}
      {action === 'again' && <Button onPress={onAgain}>{strings.trace.again}</Button>}
    </NoticeBox>
  );
}

function NoticeBox({ over, children }: { readonly over: boolean; readonly children: ReactNode }) {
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
}: {
  readonly drawing: Drawing;
  readonly box: Box;
  readonly index: number;
  readonly onOpen: (point: TracePoint | null) => void;
}) {
  const { node } = box;
  const show = placeOf(drawing, index);
  const ways = (side: 'in' | 'out') => {
    const list = waysOf(drawing, index, side).flatMap(({ edge, other }) =>
      edge.places.map((point, i) => ({ edge, other, point, i })),
    );
    const hidden = drawing.hiddenWays.get(node.id)?.[side] ?? 0;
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
