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
 *
 * It also draws the row that takes the focus wherever it is (End, or a jump far down). ListLayout
 * looks for it only if it has no place for it and the area laid out is smaller than the tree. A
 * row placed when the tree was short keeps that place once thousands of rows open above it, and
 * the area may be large just for being wide: in both cases the row was never drawn, and the key
 * did nothing.
 */
export class TreeLayout<T extends object> extends ListLayout<T> {
  protected override layoutIfNeeded(rect: Rect): void {
    if (!this.requestedRect.containsRect(rect)) {
      const top = Math.max(0, rect.y - LAYOUT_AHEAD_PX);
      rect = new Rect(rect.x, top, rect.width, rect.maxY + LAYOUT_AHEAD_PX - top);
    }
    super.layoutIfNeeded(this.#hasFocusedRows() ? rect : this.#whole(rect));
  }

  /** Whether the rows kept drawn (the focused one) have a place; one the tree lacks needs none. */
  #hasFocusedRows(): boolean {
    for (const key of this.virtualizer?.persistedKeys ?? []) {
      if (!this.layoutNodes.has(key) && this.lastCollection?.getItem(key)) return false;
    }
    return true;
  }

  #whole(rect: Rect): Rect {
    return rect.union(new Rect(0, 0, rect.width, Math.max(rect.maxY, this.contentSize.height)));
  }

  /** Forgets the places of the rows left out: they are those of an earlier tree. */
  protected override buildCollection(offset?: number) {
    const rows = super.buildCollection(offset);
    if (rows.length < this.layoutNodes.size) {
      const laidOut = new Set(rows.map((row) => row.layoutInfo.key));
      for (const key of this.layoutNodes.keys()) if (!laidOut.has(key)) this.layoutNodes.delete(key);
    }
    return rows;
  }
}
