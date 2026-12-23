/** A dialog or a menu is open: it keeps the keys for itself. */
export function overlayOpen(): boolean {
  return document.querySelector('[role=dialog], [role=alertdialog], [role=menu]') !== null;
}
