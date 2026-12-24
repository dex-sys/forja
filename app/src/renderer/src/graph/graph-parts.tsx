// What the call graphs share around their canvas (S2-18, S2-19): Find, the ways to the code, the
// details of one box, the zoom buttons and the legend.
import { Maximize, Minus, Plus } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  DECLARATION,
  type CallEdge,
  type CallNode,
  type TracePlaceResult,
  type TracePoint,
} from '@shared/protocol';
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
  type CallGraph,
  type CallsBox,
  type CallsWay,
} from './calls-model';
import { findBoxes, matchFrom } from './find';
import type { GraphStageHandle } from './GraphStage';
import { classOf } from './model';
import { countOf } from './TracePane';
import styles from './TracePane.module.css';

/** A click waits this long for a second one, which asks for the flow graph instead. */
const DOUBLE_CLICK_MS = 250;
const NOTHING_FOUND: readonly number[] = [];
const searchOf = (box: CallsBox) => box.search;

/** Ctrl+F, F3 and Shift+F3 over a call graph: only what is drawn is searched. */
export function useGraphFind({
  drawing,
  find: { open: finding, text: sought },
  current,
  canvas,
  setFind,
  select,
}: {
  readonly drawing: CallGraph | null;
  readonly find: { readonly open: boolean; readonly text: string };
  readonly current: number;
  readonly canvas: RefObject<GraphStageHandle | null>;
  readonly setFind: (change: { open?: boolean; text?: string }) => void;
  readonly select: (id: string) => void;
}) {
  const found = useMemo(
    () => (drawing && finding ? findBoxes(drawing, sought, searchOf) : NOTHING_FOUND),
    [drawing, finding, sought],
  );
  const marked = useMemo(() => new Set(found), [found]);
  const input = useRef<HTMLInputElement>(null);
  const focusIt = useRef(false);
  useEffect(() => {
    if (!focusIt.current || !input.current) return;
    focusIt.current = false;
    input.current.focus();
    input.current.select();
  });
  const openFind = () => {
    if (!drawing) return;
    focusIt.current = true;
    setFind({ open: true });
  };
  const goToMatch = (text: string, dir: -1 | 0 | 1) => {
    if (!drawing) return;
    const i = matchFrom(drawing, findBoxes(drawing, text, searchOf), current, dir);
    const box = i === null ? undefined : drawing.boxes[i];
    if (i === null || !box) return;
    canvas.current?.show(i);
    select(box.id);
  };
  const stepFind = (dir: -1 | 1) => {
    if (sought === '') {
      openFind();
      return;
    }
    // With the bar closed it opens, and goes on with the last text.
    if (!finding) setFind({ open: true });
    goToMatch(sought, dir);
  };
  const closeFind = () => {
    setFind({ open: false });
    canvas.current?.focus();
  };
  /** Whether the key was one of Find's, or the Esc that closes its bar. */
  const onKey = (e: ReactKeyboardEvent): boolean => {
    const previous = matches(e, 'findPrevious');
    if (matches(e, 'find')) openFind();
    else if (previous || matches(e, 'findNext')) stepFind(previous ? -1 : 1);
    else if (finding && isLoneEscape(e)) closeFind();
    else return false;
    return true;
  };
  return {
    found,
    marked,
    openFind,
    stepFind,
    closeFind,
    onKey,
    bar: finding && drawing && {
      label: strings.trace.findRegion,
      text: sought,
      count: { text: countOf(sought, found, current), error: false },
      some: found.length > 0,
      onText: (text: string) => {
        setFind({ text });
        goToMatch(text, 0);
      },
      onStep: stepFind,
      onClose: closeFind,
      inputRef: input,
    },
  };
}

export const isLoneEscape = (e: ReactKeyboardEvent): boolean =>
  e.key === 'Escape' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;

/**
 * From the boxes of a call graph to the code. A click or Enter goes to the declaration, a double
 * click or Space to the flow graph.
 */
export function useCodeLinks({
  drawing,
  behind,
  onOpen,
  onFlow,
}: {
  readonly drawing: CallGraph | null;
  /** Another tab is in front: nothing here takes the code. */
  readonly behind: boolean;
  /** A function's declaration, or a place where a call is made. */
  readonly onOpen: (placed: TracePlaceResult) => void;
  readonly onFlow: (node: CallNode) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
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
  /** A click (`clicks` of them) or Enter (0) on the box of a function. */
  const pressFunction = useCallback(
    (i: number, clicks: number) => {
      stopWaiting();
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
    [stopWaiting, openDeclaration],
  );
  const openLine = useCallback(
    (i: number) => {
      const place = latest.current.drawing?.lines[i]?.place;
      if (place) openPlace(place);
    },
    [openPlace],
  );
  return { problem, stopWaiting, openPlace, openDeclaration, showFlow, pressFunction, openLine };
}

export function ZoomButtons({
  canvas,
  disabled,
  children,
}: {
  readonly canvas: RefObject<GraphStageHandle | null>;
  readonly disabled: boolean;
  /** Buttons before the zoom's. */
  readonly children?: ReactNode;
}) {
  return (
    <div className={cx(styles.zoom)}>
      {children}
      <IconButton
        label={strings.calls.zoomOut}
        shortcut={['-']}
        isDisabled={disabled}
        onPress={() => canvas.current?.zoom(-1)}
      >
        <Minus {...iconProps} />
      </IconButton>
      <IconButton
        label={strings.calls.zoomIn}
        shortcut={['+']}
        isDisabled={disabled}
        onPress={() => canvas.current?.zoom(1)}
      >
        <Plus {...iconProps} />
      </IconButton>
      <IconButton
        label={strings.calls.fit}
        shortcut={['0']}
        isDisabled={disabled}
        onPress={() => canvas.current?.fit()}
      >
        <Maximize {...iconProps} />
      </IconButton>
    </div>
  );
}

export function CertaintyLegend() {
  return (
    <>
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
    </>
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
export const CallDetails = memo(function CallDetails({
  drawing,
  index,
  onDeclaration,
  onPlace,
  onFlow,
  onToggle,
  onRemove,
}: {
  readonly drawing: CallGraph;
  readonly index: number;
  readonly onDeclaration: (node: CallNode) => void;
  readonly onPlace: (point: TracePoint) => void;
  readonly onFlow: (index: number) => void;
  /** Of a class's box. */
  readonly onToggle?: (id: string) => void;
  /** Of a graph opened by hand. */
  readonly onRemove?: (id: string) => void;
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
        <OddName text={node && !box.sides ? box.title + box.subtitle : box.title} />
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
          {onRemove && (
            <Button
              isDisabled={box.start === true}
              onPress={() => {
                onRemove(box.id);
              }}
            >
              {strings.ego.remove}
            </Button>
          )}
        </div>
      ) : (
        <Button
          onPress={() => {
            onToggle?.(box.id);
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
