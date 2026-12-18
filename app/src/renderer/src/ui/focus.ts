/**
 * The element that has the focus, looking inside shadow roots: the code view's editor lives in
 * one, and `document.activeElement` only names its host. Null when nothing has it.
 */
export function deepActiveElement(root: Document | ShadowRoot = document): HTMLElement | null {
  let el = root.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el instanceof HTMLElement && el !== el.ownerDocument.body ? el : null;
}

/**
 * Gives the focus back to `el` once the overlay that took it has gone (React Aria gives it back to
 * a shadow host, which cannot hold it). Nothing if `el` left the page meanwhile.
 */
export function refocusLater(el: HTMLElement | null): void {
  if (!el) return;
  requestAnimationFrame(() => {
    if (el.isConnected) el.focus({ preventScroll: true });
  });
}
