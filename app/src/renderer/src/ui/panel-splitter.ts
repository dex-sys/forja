// Keyboard behaviour of the panel splitter (WAI-ARIA "window splitter" pattern), kept pure so
// it can be tested without a DOM.

export type SplitterOrientation = 'vertical' | 'horizontal';

export interface SplitterState {
  /** Size in px of the panel the splitter controls. */
  readonly size: number;
  readonly min: number;
  readonly max: number;
  /** `vertical`: a vertical line between side-by-side panels, moved with ← and →. */
  readonly orientation: SplitterOrientation;
  /** The controlled panel comes after the splitter (right or bottom): ← and ↑ grow it. */
  readonly reversed: boolean;
  /** Size to go back to when Enter expands a collapsed panel. */
  readonly restoreTo: number;
}

/** Step of an arrow key, and of Shift+arrow. */
export const SPLITTER_STEP = 16;
export const SPLITTER_LARGE_STEP = 64;

export function clampSize(size: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, size)));
}

/**
 * The size after pressing `key`, or `undefined` if the key does nothing here. Arrows move the
 * line, Home and End take the panel to its minimum and maximum, and Enter collapses it to the
 * minimum or restores the last size it had.
 */
export function sizeForKey(key: string, shiftKey: boolean, s: SplitterState): number | undefined {
  const step = shiftKey ? SPLITTER_LARGE_STEP : SPLITTER_STEP;
  const [back, forward] =
    s.orientation === 'vertical' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  const grow = s.reversed ? -1 : 1;
  switch (key) {
    case back:
      return clampSize(s.size - step * grow, s.min, s.max);
    case forward:
      return clampSize(s.size + step * grow, s.min, s.max);
    case 'Home':
      return s.min;
    case 'End':
      return s.max;
    case 'Enter':
      return s.size > s.min ? s.min : clampSize(s.restoreTo, s.min, s.max);
    default:
      return undefined;
  }
}
