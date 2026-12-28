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
 * the browser puts it at the start of the text, and the editor may take that for a move.
 */
export function focusBack(el: HTMLElement): void {
  const editor = el.matches('.cm-content') ? EditorView.findFromDOM(el) : null;
  if (!editor) {
    el.focus({ preventScroll: true });
    return;
  }
  editor.focus();
  // The editor's focus() leaves the caret alone if it last saw it in its place, before the browser
  // moved it, and on a slow machine it no longer tells that move from the user's. So it is put here.
  const { anchor, head } = editor.state.selection.main;
  const from = editor.domAtPos(anchor);
  const to = editor.domAtPos(head);
  // Chromium has it in shadow roots too, where the code view is; the DOM's types do not.
  const selection = (editor.root as Document).getSelection();
  selection?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
}
