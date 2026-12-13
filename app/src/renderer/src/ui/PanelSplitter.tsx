import { useRef, useState, type PointerEvent } from 'react';
import { clampSize, sizeForKey, type SplitterOrientation } from './panel-splitter';
import { cx } from './cx';
import styles from './PanelSplitter.module.css';

export interface PanelSplitterProps {
  readonly orientation: SplitterOrientation;
  /** Size in px of the panel this splitter controls. */
  readonly size: number;
  readonly min: number;
  readonly max: number;
  readonly onSizeChange: (size: number) => void;
  /** Accessible name: "Resize sidebar". */
  readonly label: string;
  /** Id of the panel it resizes. */
  readonly controls?: string | undefined;
  /** The panel comes after the splitter (right or bottom). */
  readonly reversed?: boolean;
  /** Size restored by a double click. */
  readonly defaultSize?: number | undefined;
}

/**
 * The line between two panels: drag it, or focus it and use the arrows, Home, End and Enter
 * (collapse and restore), as in the WAI-ARIA window splitter pattern.
 */
export function PanelSplitter({
  orientation,
  size,
  min,
  max,
  onSizeChange,
  label,
  controls,
  reversed = false,
  defaultSize,
}: PanelSplitterProps) {
  const restoreTo = useRef(size > min ? size : (defaultSize ?? max));
  const drag = useRef<{ readonly from: number; readonly size: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const change = (next: number) => {
    const value = clampSize(next, min, max);
    if (value > min) restoreTo.current = value;
    if (value !== size) onSizeChange(value);
  };
  const position = (e: PointerEvent) => (orientation === 'vertical' ? e.clientX : e.clientY);
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={size}
      aria-valuemin={min}
      aria-valuemax={max}
      data-dragging={dragging || undefined}
      className={styles.splitter}
      onKeyDown={(e) => {
        const next = sizeForKey(e.key, e.shiftKey, {
          size,
          min,
          max,
          orientation,
          reversed,
          restoreTo: restoreTo.current,
        });
        if (next === undefined) return;
        e.preventDefault();
        change(next);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // No text selection while dragging.
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { from: position(e), size };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const start = drag.current;
        if (!start) return;
        const delta = position(e) - start.from;
        change(start.size + (reversed ? -delta : delta));
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={() => {
        if (defaultSize !== undefined) change(defaultSize);
      }}
    />
  );
}

/** Class name, for the specimen page. */
export const splitterClass = cx(styles.splitter);
