// F6 and Shift+F6 (S2-12): round the areas on screen, marked with `data-area` in the DOM, whose
// order is the order they are gone through.
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { focusBack } from '../ui/focus';
import { nextArea } from './areas';
import { overlayOpen } from './overlay';
import { matches } from './shortcuts';

export type Area = 'menu' | 'banner' | 'tree' | 'tabs' | 'main' | 'usages' | 'status';

/** How an area takes the focus when it has no memory of it. */
export type AreaFocus = Partial<Record<Area, (area: HTMLElement) => void>>;

/** The area an element is in, looking out of the shadow root the editor lives in. */
export function areaOf(el: Element | null): HTMLElement | null {
  while (el) {
    const found = el.closest<HTMLElement>('[data-area]');
    if (found) return found;
    const root = el.getRootNode();
    el = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}

/**
 * A pane or panel that only held the focus while its content loaded (focusable from code only):
 * nothing to come back to, the arrows do nothing there.
 */
function isContainer(el: HTMLElement): boolean {
  return el.matches('[data-area][tabindex="-1"]');
}

/** Puts the focus back on `el`, or, for a container, wherever its area takes it now. */
function focusAgain(el: HTMLElement, focus: AreaFocus): void {
  if (isContainer(el)) focus[el.dataset.area as Area]?.(el);
  else focusBack(el);
}

/** On screen, with something that can take the focus (no class open leaves tabs without any). */
function isThere(area: HTMLElement): boolean {
  const focusable = 'button, input, [tabindex]';
  return (
    getComputedStyle(area).visibility !== 'hidden' &&
    area.getClientRects().length > 0 &&
    (area.matches(focusable) || area.querySelector(focusable) !== null)
  );
}

export interface AreaKeys {
  /**
   * How an overlay gives the focus back to what had it before it opened, once it has gone (React
   * Aria gives it back to a shadow host, which cannot hold it). Nothing if that left the page
   * meanwhile, or if `still`, asked at the moment of giving it, says no: another overlay may have
   * opened by then.
   */
  readonly giveBack: (el: HTMLElement | null, still?: () => boolean) => void;
  /** What F6 (1) and Shift+F6 (-1) do, for the menu bar (S2-23). */
  readonly step: (by: -1 | 1) => void;
  /** Where the focus goes back to when it leaves the menu bar. */
  readonly menuFromRef: RefObject<HTMLElement | null>;
}

/** F6 and Shift+F6. */
export function useAreaKeys(focus: AreaFocus): AreaKeys {
  const latest = useRef(focus);
  useLayoutEffect(() => {
    latest.current = focus;
  });
  // What had the focus last in each area. The menu, tree and tabs keep their own current item.
  const lastRef = useRef(new Map<string, HTMLElement>());
  const menuFromRef = useRef<HTMLElement | null>(null);
  const step = useCallback((by: -1 | 1) => {
    const last = lastRef.current;
    const areas = [...document.querySelectorAll<HTMLElement>('[data-area]')].filter(isThere);
    const here = areaOf(document.activeElement);
    const at = here ? areas.indexOf(here) : -1;
    // Between areas (a splitter, a banner): the one that follows, or precedes, on screen.
    const active = document.activeElement;
    let to = nextArea(areas.length, at, by);
    if (at < 0 && active && active !== document.body) {
      const after = areas.findIndex(
        (a) => (active.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      );
      const first = after < 0 ? areas.length : after;
      to = nextArea(areas.length, by === 1 ? first - 1 : first, by);
    }
    const area = areas[to];
    const name = area?.dataset.area as Area | undefined;
    if (!area || !name) return;
    const before = last.get(name);
    // A row of a virtualized list, or a class since closed, may be gone.
    if (before?.isConnected && areaOf(before) === area) focusAgain(before, latest.current);
    else latest.current[name]?.(area);
  }, []);
  useEffect(() => {
    const last = lastRef.current;
    const onFocus = (e: FocusEvent) => {
      const el = e.composedPath()[0];
      if (!(el instanceof HTMLElement)) return;
      const area = areaOf(el)?.dataset.area;
      if (!area || ['menu', 'banner', 'tree', 'tabs'].includes(area)) return;
      if (!isContainer(el)) last.set(area, el);
    };
    const onKey = (e: KeyboardEvent) => {
      const by = matches(e, 'nextArea') ? 1 : matches(e, 'previousArea') ? -1 : 0;
      if (by === 0 || overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      step(by);
    };
    window.addEventListener('focusin', onFocus, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('focusin', onFocus, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [step]);
  const giveBack = useCallback((el: HTMLElement | null, still?: () => boolean) => {
    if (!el) return;
    // F10, Alt or a click may have gone to the menu bar by then: it gives it back on leaving.
    let pressed = false;
    const press = () => {
      pressed = true;
    };
    window.addEventListener('keydown', press, true);
    window.addEventListener('pointerdown', press, true);
    requestAnimationFrame(() => {
      window.removeEventListener('keydown', press, true);
      window.removeEventListener('pointerdown', press, true);
      // An open menu is drawn out of the bar's area.
      if (pressed && !still && document.activeElement?.closest('[data-menubar]')) {
        menuFromRef.current ??= el;
        return;
      }
      if (el.isConnected && still?.() !== false) focusAgain(el, latest.current);
    });
  }, []);
  return { giveBack, step, menuFromRef };
}
