// The minimap (S3-18): all of the graph in a corner of the canvas, and what of it is in sight. It
// is for the pointer: the keyboard pans with Shift and the arrows.
import { memo, useMemo, type PointerEvent as ReactPointerEvent } from 'react';
import { cx } from '../ui/cx';
import { minimapOf, shownRect, viewAt } from './minimap';
import type { Box, Drawing } from './model';
import styles from './TracePane.module.css';
import type { Size, View } from './view-math';

interface MinimapProps {
  readonly drawing: Drawing;
  readonly view: View;
  readonly canvas: Size;
  readonly selected: string | null;
  readonly found: ReadonlySet<number>;
  readonly onView: (view: View) => void;
}

export function Minimap({ drawing, view, canvas, selected, found, onView }: MinimapProps) {
  const map = minimapOf(drawing);
  const shown = shownRect(map, view, canvas);
  const go = (e: ReactPointerEvent<HTMLDivElement>) => {
    const at = e.currentTarget.getBoundingClientRect();
    // Its border is outside the graph's measures.
    const px = e.clientX - at.left - e.currentTarget.clientLeft;
    const py = e.clientY - at.top - e.currentTarget.clientTop;
    onView(viewAt(map, view, canvas, drawing, px, py));
  };
  return (
    <div
      className={cx(styles.minimap)}
      aria-hidden="true"
      style={{ width: map.width, height: map.height }}
      // Neither a drag of the canvas nor a move of the focus.
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        go(e);
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e);
      }}
    >
      <svg
        width={map.width}
        height={map.height}
        viewBox={[-map.x, -map.y, map.width, map.height].map((n) => n / map.scale).join(' ')}
      >
        <Boxes drawing={drawing} selected={selected} found={found} />
      </svg>
      <div
        className={cx(styles.shown)}
        style={{ left: shown.x, top: shown.y, width: shown.width, height: shown.height }}
      />
    </div>
  );
}

const rect = ({ x, y, width, height }: Box) =>
  `M${String(x)} ${String(y)}h${String(width)}v${String(height)}h${String(-width)}z`;

/** The boxes, as few paths: moving the view draws none of them again. */
const Boxes = memo(function Boxes({
  drawing,
  selected,
  found,
}: {
  readonly drawing: Drawing;
  readonly selected: string | null;
  readonly found: ReadonlySet<number>;
}) {
  const all = useMemo(() => drawing.boxes.map(rect).join(''), [drawing]);
  const start = drawing.boxes[drawing.origin];
  const chosen = drawing.boxes.find((box) => box.node.id === selected);
  return (
    <>
      <path d={all} />
      {start && <path d={rect(start)} className={cx(styles.mapStart)} />}
      {found.size > 0 && (
        <path
          d={drawing.boxes.filter((_, i) => found.has(i)).map(rect).join('')}
          className={cx(styles.mapFound)}
        />
      )}
      {chosen && <path d={rect(chosen)} className={cx(styles.mapSelected)} />}
    </>
  );
});
