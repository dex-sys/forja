// Panel sizes of the window, remembered between sessions in the renderer's local storage
// (kept in the user's profile, on this machine only). What is read back is validated: a
// damaged or foreign value falls back to the defaults.
import { clampSize } from '../ui/panel-splitter';

export interface Layout {
  /** Width of the sidebar in px. */
  readonly sidebar: number;
}

// 320: long class names in JetBrains Mono fit as they did in Iosevka at 280 (S1-13).
export const SIDEBAR = { min: 180, max: 560, initial: 320 } as const;
/** The main area keeps at least this width (CSS px) while the window has room for it. */
export const MAIN_MIN = 360;

/**
 * Widest the sidebar may be shown in a viewport `width` CSS px wide: a narrow or zoomed window
 * never loses the main area to a sidebar width saved in a wider one.
 */
export function sidebarMax(width: number): number {
  return Math.max(SIDEBAR.min, Math.min(SIDEBAR.max, Math.floor(width - MAIN_MIN)));
}
export const DEFAULT_LAYOUT: Layout = { sidebar: SIDEBAR.initial };
export const LAYOUT_KEY = 'forja.layout.v1';

export function parseLayout(raw: string | null): Layout {
  if (raw === null) return DEFAULT_LAYOUT;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || !('sidebar' in value)) {
      return DEFAULT_LAYOUT;
    }
    const { sidebar } = value;
    if (typeof sidebar !== 'number' || !Number.isFinite(sidebar)) return DEFAULT_LAYOUT;
    return { sidebar: clampSize(sidebar, SIDEBAR.min, SIDEBAR.max) };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadLayout(store: Store): Layout {
  try {
    return parseLayout(store.getItem(LAYOUT_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(store: Store, layout: Layout): void {
  try {
    store.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Storage full or unavailable: the layout just is not remembered.
  }
}
