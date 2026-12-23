/**
 * The element that has the focus, looking inside shadow roots: the code view's editor lives in
 * one, and `document.activeElement` only names its host. Null when nothing has it.
 */
export function deepActiveElement(root: Document | ShadowRoot = document): HTMLElement | null {
  let el = root.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el instanceof HTMLElement && el !== el.ownerDocument.body ? el : null;
}
