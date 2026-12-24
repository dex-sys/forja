// What a calls graph draws on the stage (S2-18): a box for each function and class, the lines
// between them and their labels.
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { strings } from '../strings';
import { cx, iconProps } from '../ui/cx';
import { OddName } from '../ui/OddName';
import type { CallsBox, CallsDrawing } from './calls-model';
import { joined, LineLabel, type Hover } from './GraphCanvas';
import { plainText, wayCounts } from './model';
import styles from './TracePane.module.css';
import { overlaps, type Rect } from './view-math';

/** A box's name for screen readers: what it is, what there is to note and how many ways it has. */
function spokenBox(
  drawing: CallsDrawing,
  box: CallsBox,
  into: number,
  out: number,
  found: boolean,
): string {
  const words = strings.calls.spoken;
  const node = drawing.nodes[box.nodes[0] ?? -1];
  const owner = node ? (node.packageName ? `${node.packageName}.${node.owner}` : node.owner) : '';
  return [
    ...(box.kind === 'class'
      ? [words.class(box.search), box.subtitle]
      : [box.title + box.subtitle, words.in(owner), ...box.notes]),
    box.library ? strings.calls.library : null,
    // An unfolded class has no lines of its own: its functions do.
    box.grid ? words.noCalls : box.open ? null : words.ways(into, out),
    found ? words.match : null,
  ]
    .filter((part) => part !== null)
    .map(plainText)
    .join(', ');
}

export interface CallsSceneProps {
  readonly drawing: CallsDrawing;
  readonly region: Rect;
  /** Near enough to read: lines have labels. */
  readonly labelled: boolean;
  readonly current: number;
  readonly selected: string | null;
  readonly found: ReadonlySet<number>;
  readonly onSelect: (id: string) => void;
  /** A click or Enter on box `i`; `clicks` is 0 for a key. */
  readonly onPress: (i: number, clicks: number) => void;
  readonly onDouble: (i: number) => void;
  /** A click on a line's label. */
  readonly onOpenLine: (line: number) => void;
}

/** What `region` shows of the graph. Its lines are few paths, however many: one each is slow. */
export const CallsScene = memo(function CallsScene({
  drawing,
  region,
  labelled,
  current,
  selected,
  found,
  onSelect,
  onPress,
  onDouble,
  onOpenLine,
}: CallsSceneProps) {
  const [hover, setHover] = useState<Hover>(null);
  const paths = useMemo(
    () => [false, true].map((dashed) => joined(drawing.lines.filter((l) => l.possible === dashed))),
    [drawing],
  );
  const ways = useMemo(() => wayCounts(drawing), [drawing]);
  const on = drawing.lines.filter((line, i) => {
    if (hover) {
      return 'line' in hover ? hover.line === i : line.a === hover.box || line.b === hover.box;
    }
    return drawing.boxes[line.a]?.id === selected || drawing.boxes[line.b]?.id === selected;
  });
  const hovered = useCallback((next: Hover) => {
    setHover(next);
  }, []);
  return (
    <>
      <svg
        className={cx(styles.lines)}
        width={drawing.width}
        height={drawing.height}
        aria-hidden="true"
      >
        {paths.map(({ path, heads }, i) => (
          <g key={i} className={cx(i === 1 && styles.possible)}>
            <path d={path} className={cx(styles.edge)} />
            <path d={heads} className={cx(styles.head)} />
          </g>
        ))}
        {[false, true].map((dashed) => {
          const { path, heads } = joined(on.filter((l) => l.possible === dashed));
          return (
            <g key={String(dashed)} className={cx(styles.on, dashed && styles.possible)}>
              <path d={path} className={cx(styles.edge)} />
              <path d={heads} className={cx(styles.head)} />
            </g>
          );
        })}
      </svg>
      {drawing.heading && (
        <p className={cx(styles.heading)} style={{ left: drawing.heading.x, top: drawing.heading.y }}>
          {strings.calls.noCalls}
        </p>
      )}
      {drawing.boxes.map(
        (box, i) =>
          // The current one holds the focus, and takes Tab.
          (i === current || overlaps(box, region)) && (
            <BoxButton
              key={box.id}
              box={box}
              index={i}
              tabbed={i === current}
              spoken={spokenBox(
                drawing,
                box,
                ways[i]?.into ?? 0,
                ways[i]?.out ?? 0,
                found.has(i),
              )}
              found={found.has(i)}
              selected={box.id === selected}
              onHover={hovered}
              onSelect={onSelect}
              onPress={onPress}
              onDouble={onDouble}
            />
          ),
      )}
      {/* For the pointer: the keyboard and screen readers have the same calls in the side panel. */}
      {labelled &&
        drawing.lines.map(
          (line, i) =>
            line.parts.length > 0 &&
            overlaps({ ...line.label, width: 0, height: 0 }, region) && (
              <LineLabel
                key={i}
                at={line.label}
                parts={line.parts}
                index={i}
                onHover={hovered}
                onOpen={onOpenLine}
              />
            ),
        )}
    </>
  );
});

const BoxButton = memo(function BoxButton({
  box,
  index,
  spoken,
  found,
  tabbed,
  selected,
  onHover,
  onSelect,
  onPress,
  onDouble,
}: {
  readonly box: CallsBox;
  readonly index: number;
  readonly spoken: string;
  readonly found: boolean;
  readonly tabbed: boolean;
  readonly selected: boolean;
  readonly onHover: (hover: Hover) => void;
  readonly onSelect: (id: string) => void;
  readonly onPress: (i: number, clicks: number) => void;
  readonly onDouble: (i: number) => void;
}) {
  const folds = box.kind === 'class';
  const Chevron = box.open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      data-box={index}
      tabIndex={tabbed ? 0 : -1}
      aria-label={spoken}
      aria-current={selected || undefined}
      aria-expanded={folds ? box.open : undefined}
      className={cx(
        styles.node,
        box.library && styles.library,
        folds && (box.open ? styles.unfolded : styles.folded),
        selected && styles.selected,
        found && styles.match,
      )}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      title={plainText(folds ? box.search : `${box.search}${box.subtitle}`)}
      onPointerEnter={() => {
        onHover({ box: index });
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
      onFocus={() => {
        onSelect(box.id);
      }}
      onClick={(e) => {
        onSelect(box.id);
        onPress(index, e.detail);
      }}
      onDoubleClick={() => {
        onDouble(index);
      }}
      // Space shows the flow graph: it must not also press the button.
      onKeyUp={(e) => {
        if (!folds && e.key === ' ') e.preventDefault();
      }}
    >
      {(folds || box.library) && (
        <span className={cx(styles.tag)}>
          {box.library && strings.calls.library}
          {folds && <Chevron {...iconProps} size={12} />}
        </span>
      )}
      {/* A shape, not a colour alone, says it matches. */}
      {found && (
        <span className={cx(styles.found)}>
          <Search {...iconProps} size={12} />
        </span>
      )}
      <span className={cx(styles.title)}>
        <OddName text={box.title} />
      </span>
      <span className={cx(styles.owner)}>
        <OddName text={box.subtitle} />
      </span>
      {box.notes.length > 0 && (
        <span className={cx(styles.cuts)}>
          {box.notes.map((note) => (
            <span key={note} className={cx(styles.cut)}>
              {note}
            </span>
          ))}
        </span>
      )}
    </button>
  );
});
