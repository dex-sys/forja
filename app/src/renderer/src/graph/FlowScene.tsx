// What a flow graph draws on the stage (S2-17): the blocks as buttons with their code, over the
// lines, which are a few paths whatever their number.
import { memo, useMemo } from 'react';
import { formatCount } from '../format';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { plainText } from './model';
import type { FlowBox, FlowDrawing, FlowWay } from './flow-model';
import { highlightLines, oddSpans, visible, type Segment } from './highlight';
import styles from './FlowPane.module.css';
import trace from './TracePane.module.css';
import { overlaps, type Rect } from './view-math';

/** The looks a line can have, each drawn as one path. A loop's colour is over yes and no. */
const LOOKS = [
  { id: 'plain', className: [styles.plain] },
  { id: 'yes', className: [styles.yes] },
  { id: 'no', className: [styles.no] },
  { id: 'loop', className: [styles.loop] },
  { id: 'throws', className: [styles.plain, styles.throws] },
  { id: 'throwsLoop', className: [styles.loop, styles.throws] },
] as const;

type Look = (typeof LOOKS)[number]['id'];

const lookOf = ({ kind, loop }: FlowWay): Look => {
  if (kind === 'throws') return loop ? 'throwsLoop' : 'throws';
  if (loop) return 'loop';
  return kind === 'yes' || kind === 'no' ? kind : 'plain';
};

function pathsOf(lines: readonly FlowWay[]) {
  return LOOKS.map(({ id, className }) => {
    const of = lines.filter((line) => lookOf(line) === id);
    return {
      id,
      className,
      path: of.map((l) => l.path).join(''),
      heads: of.map((l) => l.heads).join(''),
    };
  }).filter((look) => look.path !== '');
}

/** The code of each block is parsed once, the first time it is drawn. */
const coloured = new WeakMap<FlowBox, Segment[][]>();

function linesOf(box: FlowBox): Segment[][] {
  let lines = coloured.get(box);
  if (!lines) {
    // A block of the Java view may show its smali: all its lines are of one view.
    const view = box.lines[0]?.view ?? 'java';
    lines = highlightLines(box.lines.map((l) => l.text).join('\n'), view);
    coloured.set(box, lines);
  }
  return lines;
}

/** A block's name for screen readers: which it is, its code and where it goes. */
export function spokenBlock(
  drawing: FlowDrawing,
  index: number,
  ways: readonly FlowWay[],
): string {
  const box = drawing.boxes[index];
  if (!box) return '';
  const words = strings.flow.spoken;
  const head = [words.block(index + 1, drawing.boxes.length), ...box.tags].join(', ');
  const code = box.lines.map((l) => l.text);
  if (box.more > 0) code.splice(box.gap, 0, strings.flow.moreLines(box.more, String(box.more)));
  const out = ways.map((way) => words.to[way.kind](way.to + 1)).join(', ');
  const parts = [head, code.join(' '), out.charAt(0).toUpperCase() + out.slice(1)];
  return plainText(parts.filter((part) => part !== '').join('. ') + '.');
}

export const FlowScene = memo(function FlowScene({
  drawing,
  region,
  labelled,
  current,
  selected,
  onSelect,
  onOpen,
}: {
  readonly drawing: FlowDrawing;
  readonly region: Rect;
  /** Near enough to read: blocks have their code and lines their labels. */
  readonly labelled: boolean;
  readonly current: number;
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
  readonly onOpen: (i: number) => void;
}) {
  const paths = useMemo(() => pathsOf(drawing.lines), [drawing]);
  const ways = useMemo(() => {
    const out: FlowWay[][] = drawing.boxes.map(() => []);
    for (const line of drawing.lines) out[line.from]?.push(line);
    return out;
  }, [drawing]);
  const chosen = drawing.boxes.findIndex((box) => box.id === selected);
  const on = pathsOf(drawing.lines.filter((l) => l.from === chosen || l.to === chosen));
  return (
    <>
      <svg className={cx(trace.lines)} width={drawing.width} height={drawing.height} aria-hidden="true">
        {[...paths.map((l) => ({ ...l, on: false })), ...on.map((l) => ({ ...l, on: true }))].map(
          (look) => (
            <g key={`${look.id}${look.on ? ' on' : ''}`} className={cx(...look.className, look.on && styles.on)}>
              <path d={look.path} className={cx(styles.way)} />
              <path d={look.heads} className={cx(styles.head)} />
            </g>
          ),
        )}
      </svg>
      {drawing.boxes.map(
        (box, i) =>
          // The current one holds the focus, and takes Tab.
          (i === current || overlaps(box, region)) && (
            <Block
              key={box.id}
              box={box}
              index={i}
              name={spokenBlock(drawing, i, ways[i] ?? [])}
              labelled={labelled}
              tabbed={i === current}
              selected={box.id === selected}
              onSelect={onSelect}
              onOpen={onOpen}
            />
          ),
      )}
      {labelled &&
        drawing.lines.map(
          (line, i) =>
            line.label &&
            overlaps({ ...line.label, width: 0, height: 0 }, region) && (
              <span
                key={i}
                aria-hidden="true"
                data-label={line.kind}
                className={cx(styles.label, ...(LOOKS.find((l) => l.id === lookOf(line))?.className ?? []))}
                style={{ left: line.label.x, top: line.label.y }}
              >
                {line.label.text}
              </span>
            ),
        )}
    </>
  );
});

const Block = memo(function Block({
  box,
  index,
  name,
  labelled,
  tabbed,
  selected,
  onSelect,
  onOpen,
}: {
  readonly box: FlowBox;
  readonly index: number;
  readonly name: string;
  readonly labelled: boolean;
  readonly tabbed: boolean;
  readonly selected: boolean;
  readonly onSelect: (id: string) => void;
  readonly onOpen: (i: number) => void;
}) {
  const lines = labelled
    ? linesOf(box).map((segments, i) => (
        <span key={i} className={cx(styles.line)}>
          {segments.map((segment, k) => {
            const shown = { ...segment, text: visible(segment.text) };
            const spans = oddSpans(shown);
            return (
              <span key={k} className={cx(shown.className)}>
                <OddName text={shown.text} {...(spans && { names: spans })} />
              </span>
            );
          })}
        </span>
      ))
    : [];
  if (labelled && box.more > 0) {
    lines.splice(
      box.gap,
      0,
      <span key="more" className={cx(styles.line, styles.more)}>
        {strings.flow.moreLines(box.more, formatCount(box.more))}
      </span>,
    );
  }
  return (
    <button
      type="button"
      data-box={index}
      tabIndex={tabbed ? 0 : -1}
      aria-label={name}
      aria-current={selected || undefined}
      className={cx(
        styles.block,
        box.start && styles.start,
        box.end && styles.end,
        box.loop && styles.looped,
        selected && styles.selected,
      )}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      onFocus={() => {
        onSelect(box.id);
      }}
      onClick={() => {
        onSelect(box.id);
        onOpen(index);
      }}
      // A Space still held from the code, which opened the graph, must not go back to it.
      onKeyDown={(e) => {
        if (e.key === ' ' && e.repeat) e.preventDefault();
      }}
    >
      {labelled && box.tags.length > 0 && (
        <span className={cx(styles.tag)} style={{ maxWidth: box.tagWidth }} title={plainText(box.tagTitle)}>
          <OddName text={box.tags.join(', ')} />
        </span>
      )}
      {lines}
    </button>
  );
});
