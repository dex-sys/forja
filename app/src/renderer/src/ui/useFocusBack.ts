import { useLayoutEffect, useRef, type RefObject } from 'react';
import { areaOf } from '../shortcuts/useAreaKeys';
import { deepActiveElement, focusBack } from './focus';

/** Whether the user works there: the menu, the status bar and the notices only pass through. */
function isPlace(el: Element | null): el is HTMLElement {
  const area = areaOf(el)?.dataset.area;
  return area !== undefined && area !== 'menu' && area !== 'status' && area !== 'banner';
}

/**
 * For a banner or a notice: the focus goes back to where it was once the element, which may hold
 * it, goes. If that is not there any more, to the tab in front, or to the tree without one.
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
      const to = home?.isConnected
        ? home
        : (document.querySelector<HTMLElement>('[role=tab][aria-selected=true]') ??
          document.querySelector<HTMLElement>('[data-area=tree] [role=row]'));
      if (to) focusBack(to);
    };
  }, []);
  return banner;
}
