import { EditorView } from '@codemirror/view';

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
 * Puts the focus on `el` without scrolling. On the code editor, with its caret: on a bare focus()
 * the browser puts it at the start of the text, and after the menu bar the editor may take that for
 * a move.
 */
export function focusBack(el: HTMLElement): void {
  const editor = el.matches('.cm-content') ? EditorView.findFromDOM(el) : null;
  if (editor) editor.focus();
  else el.focus({ preventScroll: true });
}
