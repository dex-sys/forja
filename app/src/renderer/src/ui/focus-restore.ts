let restoring = 0;

/**
 * Puts back a focus the app lost by itself: a focused row removed when the tree rebuilds it, for
 * instance. Such a move is not the user's doing, and `isRestoringFocus` lets a `focusin` listener
 * tell it apart from one the user made (with the keyboard, the pointer or a screen reader).
 */
export function restoreFocus(element: HTMLElement): void {
  restoring++;
  try {
    element.focus();
  } finally {
    restoring--;
  }
}

/** True while `restoreFocus` moves the focus: `focusin` fires inside that call. */
export function isRestoringFocus(): boolean {
  return restoring > 0;
}
