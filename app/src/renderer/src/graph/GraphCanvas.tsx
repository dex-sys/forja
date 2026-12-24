// The graph of a traced value (S3-16) on the stage every graph shares: its boxes, lines and keys.
import { Search } from 'lucide-react';
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from 'react';
import { matches } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { GraphStage, type GraphStageHandle } from './GraphStage';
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
import { moveFrom } from './navigate';
import styles from './TracePane.module.css';
import { overlaps, type Rect, type View } from './view-math';

export type GraphCanvasHandle = GraphStageHandle;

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
  // The same object while the drawing is the same: the stage tells a new one by it.
  const stage = useMemo(
    () => ({ ...drawing, boxes: drawing.boxes.map((box) => ({ ...box, id: box.node.id })) }),
    [drawing],
  );

  const onKey = (e: ReactKeyboardEvent) => {
    if (matches(e, 'traceExpand')) {
      if (!e.repeat) onFollow();
    } else if (matches(e, 'traceMore')) {
      if (!e.repeat) onMore();
    } else return false;
    return true;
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
    <GraphStage
      ref={ref}
      drawing={stage}
      view={view}
      onView={onView}
      current={current}
      selected={selected}
      onSelect={onSelect}
      move={(from, key) => moveFrom(drawing, from, key)}
      onKey={onKey}
      label={strings.trace.graph}
      found={found}
    >
      {(scene) => (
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
    </GraphStage>
  );
}

export type Hover = { readonly box: number } | { readonly line: number } | null;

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
  const openLineAt = useCallback(
    (i: number) => {
      const line = drawing.lines[i];
      if (line) onOpenLine(line);
    },
    [drawing, onOpenLine],
  );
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
              <LineLabel
                key={i}
                at={line.label}
                parts={line.parts}
                index={i}
                onHover={setHover}
                onOpen={openLineAt}
              />
            ),
        )}
    </>
  );
});

export function joined(lines: readonly Pick<Line, 'path' | 'heads'>[]): { readonly path: string; readonly heads: string } {
  return { path: lines.map((l) => l.path).join(' '), heads: lines.map((l) => l.heads).join(' ') };
}

export const LineLabel = memo(function LineLabel({
  at,
  parts,
  index,
  onHover,
  onOpen,
}: {
  readonly at: Line['label'];
  readonly parts: Line['parts'];
  readonly index: number;
  readonly onHover: (hover: Hover) => void;
  readonly onOpen: (line: number) => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className={cx(styles.label)}
      style={{ left: at.x, top: at.y }}
      title={parts.map(labelText).join(', ')}
      onPointerEnter={() => {
        onHover({ line: index });
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
      onClick={() => {
        onOpen(index);
      }}
    >
      {parts.map((part, k) => {
        // A line that goes both ways has a row for each.
        const first = part.arrow !== parts[k - 1]?.arrow;
        return (
          <span key={k} className={cx(first && styles.row)}>
            {k > 0 && !first && ', '}
            {part.arrow && first && `${part.arrow} `}
            {part.lead}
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
  const arrow = part.arrow ? `${part.arrow} ` : '';
  const text = `${arrow}${part.lead ?? ''}${plainText(part.text)}`;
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
