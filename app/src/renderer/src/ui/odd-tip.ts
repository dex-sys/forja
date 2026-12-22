// The one tip that says which characters a marked name holds (S2-21): when it shows and goes.
// Delegated: no row carries a tooltip of its own.
import { readPoints, type Box } from './odd-chars';

/** How long the pointer, the focus or the caret rests before the tip shows. */
export const TIP_DELAY_MS = 500;

/** What it came for: a pointer's tip goes when the pointer leaves, and so on. */
export type TipSource = 'pointer' | 'focus' | 'caret';

export interface Tip {
  readonly points: readonly number[];
  readonly anchor: Box;
}

let shown: Tip | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** What the pending or shown tip is about: its source and its subject (an element, a name). */
let about: { readonly source: TipSource; readonly subject: unknown } | null = null;
const listeners = new Set<() => void>();

function publish(tip: Tip | null) {
  if (tip === shown) return;
  shown = tip;
  for (const listener of listeners) listener();
}

export const tipStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  current: () => shown,
};

/** Shows the tip after the delay. `find` answers then, or null if there is nothing left. */
export function scheduleTip(source: TipSource, subject: unknown, find: () => Tip | null): void {
  if (about?.source === source && about.subject === subject) return;
  hideTip();
  about = { source, subject };
  timer = setTimeout(() => {
    const tip = find();
    publish(tip && tip.points.length > 0 ? tip : null);
  }, TIP_DELAY_MS);
}

/**
 * The pointer is over `target`. Heard on the document and, for what moves inside it, on the
 * editor: between two elements of one shadow root, `pointerover` never leaves it.
 */
export function overTip(target: Element | null): void {
  const marked = target?.closest<HTMLElement>('[data-odd]');
  if (!marked) {
    hideTip('pointer');
    return;
  }
  scheduleTip('pointer', marked, () =>
    marked.isConnected
      ? { points: readPoints(marked.dataset.odd ?? ''), anchor: marked.getBoundingClientRect() }
      : null,
  );
}

/** Hides the tip and forgets the pending one; with `source`, only that source's. */
export function hideTip(source?: TipSource): void {
  if (source && about?.source !== source) return;
  clearTimeout(timer);
  about = null;
  publish(null);
}

/**
 * Something scrolled: what is shown is no longer by its name. A tip pending for the keyboard stays,
 * as the arrows scroll the list to the row they reach.
 */
export function scrolledTip(): void {
  if (shown || about?.source === 'pointer') hideTip();
}
