import { ListLayout, Rect } from 'react-aria-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_AHEAD_PX, TreeLayout } from './tree-layout';

/** Calls the protected method the way ListLayout.getVisibleLayoutInfos does. */
interface Exposed {
  requestedRect: Rect;
  layoutIfNeeded(rect: Rect): void;
}

function spyOnBase(): Rect[] {
  const seen: Rect[] = [];
  vi.spyOn(ListLayout.prototype as unknown as Exposed, 'layoutIfNeeded').mockImplementation(
    (rect: Rect) => {
      seen.push(rect);
    },
  );
  return seen;
}

describe('TreeLayout', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lays out a few screens around rows it has not laid out yet', () => {
    const seen = spyOnBase();
    const layout = new TreeLayout() as unknown as Exposed;
    layout.layoutIfNeeded(new Rect(0, 10_000, 280, 600));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.y).toBe(10_000 - LAYOUT_AHEAD_PX);
    expect(seen[0]?.maxY).toBe(10_600 + LAYOUT_AHEAD_PX);
    expect(seen[0]?.width).toBe(280);
  });

  it('does not reach above the top of the tree', () => {
    const seen = spyOnBase();
    const layout = new TreeLayout() as unknown as Exposed;
    layout.layoutIfNeeded(new Rect(0, 100, 280, 600));
    expect(seen[0]?.y).toBe(0);
    expect(seen[0]?.maxY).toBe(700 + LAYOUT_AHEAD_PX);
  });

  it('leaves alone a rect it has already laid out', () => {
    const seen = spyOnBase();
    const layout = new TreeLayout() as unknown as Exposed;
    layout.requestedRect = new Rect(0, 0, 280, 20_000);
    const inside = new Rect(0, 5_000, 280, 600);
    layout.layoutIfNeeded(inside);
    expect(seen).toEqual([inside]);
  });
});
