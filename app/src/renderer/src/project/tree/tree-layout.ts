import { ListLayout, Rect } from 'react-aria-components';

/** How far past the rows on screen the layout is computed, in pixels: about 8 screens of rows. */
export const LAYOUT_AHEAD_PX = 4800;

/**
 * A ListLayout that lays out rows ahead of the scroll.
 *
 * ListLayout extends its layout whenever the scroll reaches rows it has not laid out yet, and
 * every extension walks all the rows the tree shows. Scrolling a tree of 50 000 rows then costs
 * one such walk per frame, which halves the frame rate (measured on Element: 72 % of the time
 * of a scroll). Extending the layout a few screens past the rows on screen makes that walk
 * happen once every few dozen frames instead. What is drawn does not change: only the rows
 * inside the visible rect are returned, as before.
 */
export class TreeLayout<T extends object> extends ListLayout<T> {
  protected override layoutIfNeeded(rect: Rect): void {
    if (!this.requestedRect.containsRect(rect)) {
      const top = Math.max(0, rect.y - LAYOUT_AHEAD_PX);
      rect = new Rect(rect.x, top, rect.width, rect.maxY + LAYOUT_AHEAD_PX - top);
    }
    super.layoutIfNeeded(rect);
  }
}
