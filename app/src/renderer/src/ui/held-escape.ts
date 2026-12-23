/**
 * A held Esc does its job once. The first one closes what is on top (the sheet, a menu), which
 * gives the focus back, and the repeats would then cancel the opening, close the find bar or clear
 * the filter underneath. Listening first on the window, this keeps them from every other handler,
 * the editor's included (its keymap cannot tell a repeat).
 */
export function ignoreHeldEscape(): void {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || !e.repeat) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
