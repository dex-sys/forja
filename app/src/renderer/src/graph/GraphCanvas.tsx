// The graph itself (S3-16): HTML boxes over one SVG of lines, moved and scaled with a transform.
import { Search } from 'lucide-react';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import {
  classOf,
  cutText,
  fullName,
  plainText,
  subtitleOf,
  titleOf,
  wayCounts,
  type Box,
  type Drawing,
  type Line,
} from './model';
import { Minimap } from './Minimap';
import { MINIMAP_GAP, minimapOf, needsMinimap } from './minimap';
import { isMoveKey, moveFrom } from './navigate';
import styles from './TracePane.module.css';
import {
  clearOf,
  fitView,
  LABELLED,
  overlaps,
  READABLE,
  regionOf,
  revealBox,
  zoomTo,
  ZOOM_STEP,
  type Rect,
  type Size,
  type View,
} from './view-math';

/** A pointer that moves this far with the button down pans, and opens nothing. */
const DRAG_START_PX = 4;
/** What Shift and an arrow move the view: the way it looks, so the graph goes the other. */
const PAN_PX = 80;
const PAN: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

export interface GraphCanvasHandle {
  zoom(by: 1 | -1): void;
  fit(): void;
  /** Of the box that takes Tab. */
  focus(): void;
  /** Brings box `i` into sight, with the focus if a box had it. */
  show(i: number): void;
}

interface GraphCanvasProps {
  readonly drawing: Drawing;
  /** Null until fitted. */
  readonly view: View | null;
  /** `fitted`: a fit; else the user moved it. */
  readonly onView: (view: View, fitted: boolean) => void;
  /** The boxes that Find marks. */
  readonly found: ReadonlySet<number>;
  /** Follow the selected function past the limit, and show more of them all. */
  readonly onFollow: () => void;
  readonly onMore: () => void;
  /** The box that takes Tab: the selected one, or the start. */
  readonly current: number;
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
  /** Show box `i` in the code. */
  readonly onOpenBox: (i: number) => void;
  /** Show the first place of a line's edges. */
  readonly onOpenLine: (line: Line) => void;
  readonly ref?: Ref<GraphCanvasHandle>;
}

export function GraphCanvas({
  drawing,
  view,
  onView,
  found,
  onFollow,
  onMore,
  current,
  selected,
  onSelect,
  onOpenBox,
  onOpenLine,
  ref,
}: GraphCanvasProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      if (width > 0 && height > 0) setSize({ width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  const fit = (smallest?: number) => {
    const start = drawing.boxes[drawing.origin];
    if (size && start) onView(fitView(drawing, size, start, smallest), true);
  };
  useLayoutEffect(() => {
    if (!view) fit(READABLE);
  });

  const zoomAround = (scale: number, x?: number, y?: number) => {
    if (view && size) {
      onView(zoomTo(view, scale, x ?? size.width / 2, y ?? size.height / 2), false);
    }
  };
  const reveal = (i: number) => {
    const box = drawing.boxes[i];
    if (!box || !view || !size) return;
    let next = revealBox(view, box, size);
    // Nor under the minimap.
    if (needsMinimap(drawing, next, size)) {
      const map = minimapOf(drawing);
      const taken = 2 * MINIMAP_GAP;
      next = clearOf(next, box, size, { width: map.width + taken, height: map.height + taken });
    }
    // A view that did not move is still a fit.
    if (next.x !== view.x || next.y !== view.y) onView(next, false);
  };
  const boxElement = (i: number) =>
    canvas.current?.querySelector<HTMLElement>(`[data-box="${String(i)}"]`);
  // A box off screen is not drawn until it is the current one: the focus waits for it.
  const awaited = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (awaited.current === null) return;
    const box = boxElement(awaited.current);
    if (!box) return;
    awaited.current = null;
    box.focus({ preventScroll: true });
  });

  const focusCurrent = () => {
    const box = boxElement(current);
    // Not drawn yet: it takes the focus when it is.
    if (box) box.focus({ preventScroll: true });
    else awaited.current = current;
  };

  // A drawing that replaces another may move the focused box in the page, or take it away: the
  // focus is then nowhere, and comes back.
  const held = useRef(false);
  const drawn = useRef(drawing);
  useLayoutEffect(() => {
    if (drawn.current === drawing) return;
    drawn.current = drawing;
    if (held.current && document.activeElement === document.body) focusCurrent();
  });

  useImperativeHandle(ref, () => ({
    zoom: (by) => {
      if (view) zoomAround(view.scale * ZOOM_STEP ** by);
    },
    fit: () => {
      fit();
    },
    focus: focusCurrent,
    show: (i) => {
      if (canvas.current?.contains(document.activeElement)) awaited.current = i;
      reveal(i);
    },
  }));

  // The same object while it is the same region: panning draws the transform alone.
  const seen = view && size ? regionOf(view, size) : null;
  const [region, setRegion] = useState(seen);
  if (seen && (!region || !sameRect(seen, region))) setRegion(seen);
  // With thousands of functions these redraw a lot: a bit at a time, after the rest (RNF-01). Not
  // those of another drawing: its region may be all of this one.
  const labelled = view !== null && view.scale >= LABELLED;
  const now = useMemo(
    () => ({ drawing, region, labelled, found }),
    [drawing, region, labelled, found],
  );
  const later = useDeferredValue(now);
  const scene = later.drawing === drawing ? later : now;

  // The wheel pans, with Ctrl (and a pinch) it zooms around the pointer. Not passive: the zoom of
  // the whole window must not have it.
  const latest = useRef({ view, onView });
  useLayoutEffect(() => {
    latest.current = { view, onView };
  });
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const { view: now, onView: move } = latest.current;
      e.preventDefault();
      if (!now) return;
      const pan = (next: View) => {
        move(next, false);
      };
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const box = el.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * unit * 0.002);
        pan(zoomTo(now, now.scale * factor, e.clientX - box.left, e.clientY - box.top));
      } else if (e.shiftKey) {
        pan({ ...now, x: now.x - (e.deltaY || e.deltaX) * unit });
      } else {
        pan({ ...now, x: now.x - e.deltaX * unit, y: now.y - e.deltaY * unit });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  /** Where the button went down, and where the pointer was last. */
  const press = useRef<{ x: number; y: number; lastX: number; lastY: number } | null>(null);
  const dragged = useRef(false);
  const onPointerDown = (e: ReactPointerEvent) => {
    dragged.current = false;
    if (e.button !== 0) return;
    press.current = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const from = press.current;
    if (!from) return;
    // The button came up where this canvas did not hear it.
    if (e.buttons === 0) {
      press.current = null;
      return;
    }
    if (!dragged.current) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) <= DRAG_START_PX) return;
      dragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const now = latest.current.view;
    if (!now) return;
    // From where it is now, not from where the drag began: a graph that grows meanwhile moves the
    // view to stay in place.
    onView({ ...now, x: now.x + e.clientX - from.lastX, y: now.y + e.clientY - from.lastY }, false);
    press.current = { ...from, lastX: e.clientX, lastY: e.clientY };
  };
  const onPointerEnd = () => {
    press.current = null;
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === '+' || e.key === '=') zoomAround((view?.scale ?? 1) * ZOOM_STEP);
    else if (e.key === '-') zoomAround((view?.scale ?? 1) / ZOOM_STEP);
    else if (e.key === '0') fit();
    else if (e.key === '1') zoomAround(1);
    else if (matches(e, 'traceExpand')) {
      if (!e.repeat) onFollow();
    } else if (matches(e, 'traceMore')) {
      if (!e.repeat) onMore();
    } else if (matches(e, 'tracePan')) {
      const [x, y] = PAN[e.key] ?? [0, 0];
      if (view) onView({ ...view, x: view.x + x * PAN_PX, y: view.y + y * PAN_PX }, false);
    }
    else if (isMoveKey(e.key) && !e.shiftKey) {
      const at = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-box]') : null;
      if (!at) return;
      const to = moveFrom(drawing, Number(at.dataset.box), e.key);
      const next = to === null ? undefined : drawing.boxes[to];
      if (to !== null && next) {
        awaited.current = to;
        onSelect(next.node.id);
        reveal(to);
      }
    } else return;
    e.preventDefault();
  };

  // Stable, so that panning redraws the transform alone and not every box.
  const handlers = useRef({ onSelect, onOpenBox, onOpenLine });
  useLayoutEffect(() => {
    handlers.current = { onSelect, onOpenBox, onOpenLine };
  });
  const select = useCallback((id: string) => {
    handlers.current.onSelect(id);
  }, []);
  const openBox = useCallback((i: number) => {
    handlers.current.onOpenBox(i);
  }, []);
  const openLine = useCallback((line: Line) => {
    handlers.current.onOpenLine(line);
  }, []);

  return (
    <div
      ref={canvas}
      className={cx(styles.canvas)}
      role="group"
      aria-label={strings.trace.graph}
      onPointerDown={onPointerDown}
      // The background takes no focus: without this a click there would leave the graph's keys dead.
      onMouseDown={(e) => {
        if (e.target instanceof Element && e.target.closest('button')) return;
        e.preventDefault();
        focusCurrent();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // A drag that started on a box or a label opens nothing.
      onClickCapture={(e) => {
        if (!dragged.current || e.detail === 0) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={onKeyDown}
      onFocus={() => {
        held.current = true;
      }}
      // Nothing to go to: the box went away, or a click on what takes no focus.
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (to && !e.currentTarget.contains(to)) held.current = false;
      }}
      // Tab onto a box off screen brings it in.
      onKeyUp={(e) => {
        const box = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-box]') : null;
        if (e.key === 'Tab' && box) reveal(Number(box.dataset.box));
      }}
    >
      <div
        className={cx(styles.stage)}
        style={{
          width: drawing.width,
          height: drawing.height,
          transform: view
            ? `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})`
            : undefined,
          // Not `visibility`: a box not yet fitted must be able to take the focus.
          opacity: view ? undefined : 0,
        }}
      >
        {scene.region && (
          <Scene
            drawing={drawing}
            region={scene.region}
            labelled={scene.labelled}
            current={current}
            selected={selected}
            found={scene.found}
            onSelect={select}
            onOpenBox={openBox}
            onOpenLine={openLine}
          />
        )}
      </div>
      {view && size && needsMinimap(drawing, view, size) && (
        <Minimap
          drawing={drawing}
          view={view}
          canvas={size}
          selected={selected}
          found={scene.found}
          onView={(next) => {
            onView(next, false);
          }}
        />
      )}
    </div>
  );
}

const sameRect = (a: Rect, b: Rect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

type Hover = { readonly box: number } | { readonly line: number } | null;

/** What `region` shows of the graph. Its lines are few paths, however many: one each is slow. */
const Scene = memo(function Scene({
  drawing,
  region,
  labelled,
  current,
  selected,
  found,
  onSelect,
  onOpenBox,
  onOpenLine,
}: {
  readonly found: ReadonlySet<number>;
  readonly drawing: Drawing;
  readonly region: Rect;
  readonly labelled: boolean;
  readonly current: number;
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
  readonly onOpenBox: (i: number) => void;
  readonly onOpenLine: (line: Line) => void;
}) {
  const [hover, setHover] = useState<Hover>(null);
  const lit = (line: Line, i: number) => {
    if (hover) return 'line' in hover ? hover.line === i : line.a === hover.box || line.b === hover.box;
    const on = drawing.boxes[line.a]?.node.id === selected;
    return on || drawing.boxes[line.b]?.node.id === selected;
  };
  const paths = useMemo(
    () => [false, true].map((possible) => joined(drawing.lines.filter((l) => l.possible === possible))),
    [drawing],
  );
  const on = drawing.lines.filter(lit);
  const ways = useMemo(() => wayCounts(drawing), [drawing]);
  return (
    <>
      <svg className={cx(styles.lines)} width={drawing.width} height={drawing.height} aria-hidden="true">
        {paths.map(({ path, heads }, i) => (
          <g key={i} className={cx(i === 1 && styles.possible)}>
            <path d={path} className={cx(styles.edge)} />
            <path d={heads} className={cx(styles.head)} />
          </g>
        ))}
        {[false, true].map((possible) => {
          const { path, heads } = joined(on.filter((l) => l.possible === possible));
          return (
            <g key={String(possible)} className={cx(styles.on, possible && styles.possible)}>
              <path d={path} className={cx(styles.edge)} />
              <path d={heads} className={cx(styles.head)} />
            </g>
          );
        })}
      </svg>
      {drawing.boxes.map(
        (box, i) =>
          // The current one holds the focus, and takes Tab.
          (i === current || overlaps(box, region)) && (
            <BoxButton
              key={box.node.id}
              box={box}
              index={i}
              tabbed={i === current}
              into={ways[i]?.into ?? 0}
              out={ways[i]?.out ?? 0}
              found={found.has(i)}
              selected={box.node.id === selected}
              onHover={setHover}
              onSelect={onSelect}
              onOpen={onOpenBox}
            />
          ),
      )}
      {/* For the pointer: the keyboard and screen readers have the same ways in the side panel. */}
      {labelled &&
        drawing.lines.map(
          (line, i) =>
            overlaps({ ...line.label, width: 0, height: 0 }, region) && (
              <LineLabel key={i} line={line} index={i} onHover={setHover} onOpen={onOpenLine} />
            ),
        )}
    </>
  );
});

function joined(lines: readonly Line[]): { readonly path: string; readonly heads: string } {
  return { path: lines.map((l) => l.path).join(' '), heads: lines.map((l) => l.heads).join(' ') };
}

const LineLabel = memo(function LineLabel({
  line,
  index,
  onHover,
  onOpen,
}: {
  readonly line: Line;
  readonly index: number;
  readonly onHover: (hover: Hover) => void;
  readonly onOpen: (line: Line) => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className={cx(styles.label)}
      style={{ left: line.label.x, top: line.label.y }}
      title={line.parts.map(labelText).join(', ')}
      onPointerEnter={() => {
        onHover({ line: index });
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
      onClick={() => {
        onOpen(line);
      }}
    >
      {line.parts.map((part, k) => {
        // A line that goes both ways has a row for each.
        const first = part.arrow !== line.parts[k - 1]?.arrow;
        return (
          <span key={k} className={cx(first && styles.row)}>
            {k > 0 && !first && ', '}
            {part.arrow && first && `${part.arrow} `}
            {part.code ? (
              <span className={cx(styles.field, 'ident')}>
                <OddName text={part.text} />
              </span>
            ) : (
              part.text
            )}
            {part.possible && `, ${strings.trace.possible}`}
          </span>
        );
      })}
    </button>
  );
});

function labelText(part: Line['parts'][number]): string {
  const text = `${part.arrow ? `${part.arrow} ` : ''}${plainText(part.text)}`;
  return part.possible ? `${text}, ${strings.trace.possible}` : text;
}

/** A box's name for screen readers: what it is, what is cut there and how many ways it has. */
function spokenBox({ node }: Box, into: number, out: number, found: boolean): string {
  return [
    titleOf(node),
    strings.trace.spokenBox.in(classOf(node)),
    node.origin ? strings.trace.start : null,
    node.library ? strings.trace.library : null,
    ...node.cuts.map(cutText),
    strings.trace.spokenBox.ways(into, out),
    found ? strings.trace.spokenBox.match : null,
  ]
    .filter((part) => part !== null)
    .map(plainText)
    .join(', ');
}

const BoxButton = memo(function BoxButton({
  box,
  index,
  into,
  out,
  found,
  tabbed,
  selected,
  onHover,
  onSelect,
  onOpen,
}: {
  readonly box: Box;
  readonly index: number;
  readonly into: number;
  readonly out: number;
  readonly found: boolean;
  readonly tabbed: boolean;
  readonly selected: boolean;
  readonly onHover: (hover: Hover) => void;
  readonly onSelect: (id: string) => void;
  readonly onOpen: (i: number) => void;
}) {
  const { node } = box;
  const tag = node.origin ? strings.trace.start : node.library ? strings.trace.library : null;
  return (
    <button
      type="button"
      data-box={index}
      tabIndex={tabbed ? 0 : -1}
      aria-label={spokenBox(box, into, out, found)}
      aria-current={selected || undefined}
      className={cx(
        styles.node,
        node.origin && styles.start,
        node.library && styles.library,
        selected && styles.selected,
        found && styles.match,
      )}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      title={fullName(node)}
      onPointerEnter={() => {
        onHover({ box: index });
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
      onFocus={() => {
        onSelect(node.id);
      }}
      onClick={() => {
        onSelect(node.id);
        onOpen(index);
      }}
    >
      {tag && <span className={cx(styles.tag)}>{tag}</span>}
      {/* A shape, not a colour alone, says it matches. */}
      {found && (
        <span className={cx(styles.found)}>
          <Search {...iconProps} size={12} />
        </span>
      )}
      <span className={cx(styles.title)}>
        <OddName text={titleOf(node)} />
      </span>
      <span className={cx(styles.owner)}>
        <OddName text={subtitleOf(node)} />
      </span>
      {node.cuts.length > 0 && (
        <span className={cx(styles.cuts)}>
          {node.cuts.map((cut, i) => (
            <span key={i} className={cx(styles.cut)}>
              {cutText(cut)}
            </span>
          ))}
        </span>
      )}
    </button>
  );
});
