import { useLayoutEffect, useRef, type RefObject } from 'react';
import { areaOf } from '../shortcuts/useAreaKeys';
import { deepActiveElement, focusBack } from './focus';

/** Whether the user works there: the menu, the status bar and the notices only pass through. */
function isPlace(el: Element | null): el is HTMLElement {
  const area = areaOf(el)?.dataset.area;
  return area !== undefined && area !== 'menu' && area !== 'status' && area !== 'banner';
}

const ELSEWHERE = [
  '[role=tab][aria-selected=true]',
  '[data-area=tree] [role=row][data-key][tabindex="0"]',
  '[data-area=tree] [role=row][data-key]',
  '[data-area=tree] input',
];

/**
 * For a banner or a notice: the focus goes back to where it was once the element, which may hold
 * it, goes. If that is not there any more, to the tab in front, or to the tree without one, or to
 * its filter if it has no rows.
 */
export function useFocusBack(): RefObject<HTMLDivElement | null> {
  const banner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = banner.current;
    const at = deepActiveElement();
    let home = isPlace(at) ? at : null;
    const onFocus = (e: FocusEvent) => {
      const el = e.composedPath()[0];
      if (el instanceof HTMLElement && isPlace(el)) home = el;
    };
    document.addEventListener('focusin', onFocus, true);
    return () => {
      document.removeEventListener('focusin', onFocus, true);
      if (!node?.contains(document.activeElement)) return;
      // Once React has finished: while it takes things off the page it hears no focus, and a row of
      // the tree that did not know it has it would not move with the arrows.
      queueMicrotask(() => {
        if (deepActiveElement()) return;
        const to = home?.isConnected
          ? home
          : ELSEWHERE.map((q) => document.querySelector<HTMLElement>(q)).find((el) => el !== null);
        if (to) focusBack(to);
      });
    };
  }, []);
  return banner;
}
