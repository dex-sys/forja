// F6 and Shift+F6 (S2-12): round the areas on screen, marked with `data-area` in the DOM, whose
// order is the order they are gone through.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { nextArea } from './areas';
import { overlayOpen } from './overlay';
import { matches } from './shortcuts';

export type Area = 'tree' | 'tabs' | 'main' | 'usages' | 'status';

/** How an area takes the focus when it has no memory of it. */
export type AreaFocus = Partial<Record<Area, (area: HTMLElement) => void>>;

/** The area an element is in, looking out of the shadow root the editor lives in. */
function areaOf(el: Element | null): HTMLElement | null {
  while (el) {
    const found = el.closest<HTMLElement>('[data-area]');
    if (found) return found;
    const root = el.getRootNode();
    el = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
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

export function useAreaKeys(focus: AreaFocus): void {
  const latest = useRef(focus);
  useLayoutEffect(() => {
    latest.current = focus;
  });
  useEffect(() => {
    // What had the focus last in each area. The tree and the tabs keep their own current item.
    const last = new Map<string, HTMLElement>();
    const onFocus = (e: FocusEvent) => {
      const el = e.composedPath()[0];
      if (!(el instanceof HTMLElement)) return;
      const area = areaOf(el)?.dataset.area;
      if (area && area !== 'tree' && area !== 'tabs') last.set(area, el);
    };
    const onKey = (e: KeyboardEvent) => {
      const by = matches(e, 'nextArea') ? 1 : matches(e, 'previousArea') ? -1 : 0;
      if (by === 0 || overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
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
      if (before?.isConnected && areaOf(before) === area) before.focus({ preventScroll: true });
      else latest.current[name]?.(area);
    };
    window.addEventListener('focusin', onFocus, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('focusin', onFocus, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
}
