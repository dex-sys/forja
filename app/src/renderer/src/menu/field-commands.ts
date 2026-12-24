// Edit's Copy and Select all when a text field had the focus (the find bar, the tree filter,
// Search, go to line): they are the field's, as Ctrl+C and Ctrl+A are.
import type { CommandId } from './menus';

type TextField = HTMLInputElement | HTMLTextAreaElement;

/** A field with a text selection: a check box or a button has none. */
function isTextField(el: Element | null): el is TextField {
  return (
    (el instanceof HTMLInputElement && el.selectionStart !== null) ||
    el instanceof HTMLTextAreaElement
  );
}

/** What replaces the code's commands, or nothing if `el` is not a text field. */
export function fieldCommands(
  el: Element | null,
): Partial<Record<CommandId, (() => void) | undefined>> {
  if (!isTextField(el)) return {};
  return {
    // The focus is what the browser copies from; it keeps the field's selection.
    copy:
      el.selectionStart === el.selectionEnd
        ? undefined
        : () => {
            el.focus({ preventScroll: true });
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- the session denies the Clipboard API (S1-07)
            document.execCommand('copy');
          },
    selectAll: () => {
      el.focus({ preventScroll: true });
      el.select();
    },
    // Undo and redo are the field's own too, not the notes'.
    undo: () => {
      el.focus({ preventScroll: true });
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way to a field's history
      document.execCommand('undo');
    },
    redo: () => {
      el.focus({ preventScroll: true });
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- the only way to a field's history
      document.execCommand('redo');
    },
    note: undefined,
  };
}
