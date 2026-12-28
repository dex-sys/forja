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

  it('lays out the whole tree for a focused row that has no place yet', () => {
    const seen = spyOnBase();
    const layout = new TreeLayout();
    const state = layout as unknown as Exposed & Record<string, unknown>;
    state.virtualizer = { persistedKeys: new Set(['last']) };
    state.lastCollection = { getItem: (key: string) => (key === 'last' ? {} : null) };
    state.contentSize = { width: 280, height: 63_000 };
    state.layoutIfNeeded(new Rect(0, 0, 280, 600));
    expect(seen.at(-1)?.maxY).toBe(63_000);
    // Once it has one, or if the tree does not have the row, only what is around.
    (state.layoutNodes as Map<string, unknown>).set('last', {});
    state.layoutIfNeeded(new Rect(0, 0, 280, 600));
    expect(seen.at(-1)?.maxY).toBe(600 + LAYOUT_AHEAD_PX);
    state.virtualizer = { persistedKeys: new Set(['gone']) };
    state.layoutIfNeeded(new Rect(0, 0, 280, 600));
    expect(seen.at(-1)?.maxY).toBe(600 + LAYOUT_AHEAD_PX);
  });

  it('forgets the place of a row that is no longer laid out', () => {
    const layout = new TreeLayout() as unknown as {
      layoutNodes: Map<string, unknown>;
      buildCollection(): unknown;
    };
    const row = (key: string) => ({ layoutInfo: { key } });
    layout.layoutNodes = new Map([['first', row('first')], ['last', row('last')]]);
    vi.spyOn(
      ListLayout.prototype as unknown as { buildCollection: () => unknown },
      'buildCollection',
    ).mockReturnValue([row('first')]);
    layout.buildCollection();
    expect([...layout.layoutNodes.keys()]).toEqual(['first']);
  });
});
