import { describe, expect, it } from 'vitest';
import { block, flowResult, way } from './flow-fixtures';
import { buildFlow, type FlowDrawing } from './flow-model';
import { flowMove } from './flow-navigate';
import type { MoveKey } from './navigate';

const KEYS: readonly MoveKey[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home'];

/** The boxes that can be got to from the start with the keys. */
function reached(drawing: FlowDrawing): number {
  const seen = new Set([drawing.origin]);
  for (const at of seen) {
    for (const key of KEYS) {
      const to = flowMove(drawing, at, key);
      if (to !== null) seen.add(to);
    }
  }
  return seen.size;
}

const blocks = (n: number) => Array.from({ length: n }, (_, i) => block(i, [`b${String(i)}();`]));

describe('walking a flow graph with the keys', () => {
  // 0 branches to 1 (yes) and 2 (no), both join at 3, which loops back to 0; 4 is dead.
  const drawing = buildFlow(
    flowResult(blocks(5), [
      way(0, 1, { kind: 'taken', holds: true }),
      way(0, 2, { kind: 'notTaken', holds: false }),
      way(1, 3),
      way(2, 3),
      way(3, 0, { back: true }),
      way(4, 3),
    ]),
  );
  const go = (from: number, key: MoveKey) => flowMove(drawing, from, key);

  it('goes down along a line, and up where one comes from', () => {
    expect([1, 2]).toContain(go(0, 'ArrowDown'));
    expect(go(1, 'ArrowDown')).toBe(3);
    expect([1, 2]).toContain(go(3, 'ArrowUp'));
    expect(go(1, 'ArrowUp')).toBe(0);
    // The loop's line goes up, but the key follows lines that come from above.
    expect(go(0, 'ArrowUp')).toBeNull();
    expect(go(3, 'ArrowDown')).toBeNull();
  });

  it('goes to the next in the row, and home', () => {
    expect(go(1, 'ArrowRight')).toBe(2);
    expect(go(2, 'ArrowLeft')).toBe(1);
    expect(go(1, 'ArrowLeft')).not.toBe(2);
    expect(go(3, 'Home')).toBe(0);
  });

  it('takes the nearest row first', () => {
    const chain = buildFlow(flowResult(blocks(3), [way(0, 2), way(0, 1), way(1, 2)]));
    expect(flowMove(chain, 0, 'ArrowDown')).toBe(1);
    expect(flowMove(chain, 2, 'ArrowUp')).toBe(1);
  });

  it('reaches every block from the start, in any graph', () => {
    expect(reached(drawing)).toBe(5);
    let state = 1;
    const at = (n: number) => {
      state = (state * 48271) % 2147483647;
      return state % n;
    };
    for (let i = 0; i < 300; i++) {
      const count = 1 + at(16);
      const edges = Array.from({ length: at(2 * count + 1) }, () => {
        const [from, to] = [at(count), at(count)];
        return way(from, to, { back: to <= from && at(5) > 0 });
      });
      expect(reached(buildFlow(flowResult(blocks(count), edges))), JSON.stringify(edges)).toBe(count);
    }
  });
});
