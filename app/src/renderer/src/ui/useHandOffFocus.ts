import { useLayoutEffect, type RefObject } from 'react';

/**
 * When the element goes away holding the focus, it hands the focus to its closest focusable
 * container (the code pane) instead of dropping it to <body>. A layout cleanup runs before React
 * removes the DOM, so the element still knows whether it has the focus.
 */
export function useHandOffFocus(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        element.parentElement?.closest<HTMLElement>('[tabindex]')?.focus();
      }
    };
  }, [ref]);
}
