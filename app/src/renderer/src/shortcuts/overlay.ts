/**
 * A dialog or a menu is open: it keeps the keys for itself. A box that lets the rest of the app go
 * on (a note's) says so with `data-modeless`.
 */
export function overlayOpen(): boolean {
  return document.querySelector('[role=dialog]:not([data-modeless]), [role=alertdialog], [role=menu]') !== null;
}
