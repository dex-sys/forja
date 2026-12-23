// The graph itself (S3-16): HTML boxes over one SVG of lines, moved and scaled with a transform.
import {
  memo,
  useCallback,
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
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import {
  classOf,
  cutText,
  fullName,
  plainText,
  subtitleOf,
  titleOf,
  waysOf,
  type Box,
  type Drawing,
  type Line,
} from './model';
import { isMoveKey, moveFrom } from './navigate';
import styles from './TracePane.module.css';
import {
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

export interface GraphCanvasHandle {
  zoom(by: 1 | -1): void;
  fit(): void;
  /** Of the box that takes Tab. */
  focus(): void;
}

interface GraphCanvasProps {
  readonly drawing: Drawing;
  /** Null until fitted. */
  readonly view: View | null;
  readonly onView: (view: View) => void;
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
    if (size && start) onView(fitView(drawing, size, start, smallest));
  };
  useLayoutEffect(() => {
    if (!view) fit(READABLE);
  });

  const zoomAround = (scale: number, x?: number, y?: number) => {
    if (view && size) onView(zoomTo(view, scale, x ?? size.width / 2, y ?? size.height / 2));
  };
  const reveal = (i: number) => {
    const box = drawing.boxes[i];
    if (box && view && size) onView(revealBox(view, box, size));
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

  useImperativeHandle(ref, () => ({
    zoom: (by) => {
      if (view) zoomAround(view.scale * ZOOM_STEP ** by);
    },
    fit: () => {
      fit();
    },
    focus: focusCurrent,
  }));

  // The same object while it is the same region: panning draws the transform alone.
  const seen = view && size ? regionOf(view, size) : null;
  const [region, setRegion] = useState(seen);
  if (seen && (!region || !sameRect(seen, region))) setRegion(seen);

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
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const box = el.getBoundingClientRect();
        const factor = Math.exp(-e.deltaY * unit * 0.002);
        move(zoomTo(now, now.scale * factor, e.clientX - box.left, e.clientY - box.top));
      } else if (e.shiftKey) {
        move({ ...now, x: now.x - (e.deltaY || e.deltaX) * unit });
      } else {
        move({ ...now, x: now.x - e.deltaX * unit, y: now.y - e.deltaY * unit });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  const press = useRef<{ x: number; y: number; view: View } | null>(null);
  const dragged = useRef(false);
  const onPointerDown = (e: ReactPointerEvent) => {
    dragged.current = false;
    if (e.button === 0 && view) press.current = { x: e.clientX, y: e.clientY, view };
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const from = press.current;
    if (!from) return;
    // The button came up where this canvas did not hear it.
    if (e.buttons === 0) {
      press.current = null;
      return;
    }
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (!dragged.current) {
      if (Math.hypot(dx, dy) <= DRAG_START_PX) return;
      dragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    onView({ ...from.view, x: from.view.x + dx, y: from.view.y + dy });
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
        {region && (
          <Scene
            drawing={drawing}
            region={region}
            labelled={view !== null && view.scale >= LABELLED}
            current={current}
            selected={selected}
            onSelect={select}
            onOpenBox={openBox}
            onOpenLine={openLine}
          />
        )}
      </div>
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
  onSelect,
  onOpenBox,
  onOpenLine,
}: {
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
              drawing={drawing}
              box={box}
              index={i}
              tabbed={i === current}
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
function spokenBox(drawing: Drawing, box: Box, i: number): string {
  const { node } = box;
  return [
    titleOf(node),
    strings.trace.spokenBox.in(classOf(node)),
    node.origin ? strings.trace.start : null,
    node.library ? strings.trace.library : null,
    ...node.cuts.map(cutText),
    strings.trace.spokenBox.ways(waysOf(drawing, i, 'in').length, waysOf(drawing, i, 'out').length),
  ]
    .filter((part) => part !== null)
    .map(plainText)
    .join(', ');
}

const BoxButton = memo(function BoxButton({
  drawing,
  box,
  index,
  tabbed,
  selected,
  onHover,
  onSelect,
  onOpen,
}: {
  readonly drawing: Drawing;
  readonly box: Box;
  readonly index: number;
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
      aria-label={spokenBox(drawing, box, index)}
      aria-current={selected || undefined}
      className={cx(
        styles.node,
        node.origin && styles.start,
        node.library && styles.library,
        selected && styles.selected,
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
