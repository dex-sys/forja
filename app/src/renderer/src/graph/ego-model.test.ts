import { describe, expect, it } from 'vitest';
import type { CallNode } from '@shared/protocol';
import { strings } from '../strings';
import { call, fn } from './calls-fixtures';
import { noneOf } from './calls-model';
import { buildEgo } from './ego-model';
import { spelled } from './export-html';
import { widthOf } from './text-width';

describe('the boxes of a call graph', () => {
  it('has the parameters in the title, and the package of what is not the app', () => {
    const { boxes } = buildEgo({
      nodes: [
        fn('Vault', { kind: 'constructor', params: '(int)' }),
        fn('equals', { owner: 'String', packageName: 'java.lang', library: true, params: '(Object)' }),
      ],
      columns: [0, 1],
      edges: [call(0, 1)],
      start: 0,
    });
    expect(boxes.map((b) => [b.title, b.subtitle])).toEqual([
      ['new Vault(int)', 'Vault'],
      ['equals(Object)', 'java.lang.String'],
    ]);
    expect(boxes.map((b) => b.start)).toEqual([true, false]);
  });

  it('leaves a pixel to spare beside the longest text', () => {
    const name = 'a'.repeat(20);
    const [box] = buildEgo({ nodes: [fn(name)], columns: [0], edges: [], start: 0 }).boxes;
    // Padding and border are 22.
    expect((box?.width ?? 0) - 22).toBeGreaterThanOrEqual(widthOf(spelled(`${name}()`), 7.8) + 1);
  });

  it('counts what of each side is not on screen; itself is not one', () => {
    const { boxes } = buildEgo({
      nodes: [fn('a', { callers: 3, callees: 1 }), fn('b', { callers: -1, callees: 0 })],
      columns: [0, -1],
      edges: [call(1, 0), call(0, 0)],
      start: 0,
    });
    expect(boxes[0]?.sides).toEqual({
      callers: { total: 3, left: 2 },
      callees: { total: 1, left: 1 },
    });
    expect(boxes[1]?.sides?.callers).toEqual({ total: -1, left: -1 });
  });

  it('says why the details have no calls: some may not be on screen', () => {
    const none = (more: Partial<CallNode>) => {
      const drawing = buildEgo({ nodes: [fn('a', more)], columns: [0], edges: [], start: 0 });
      return [noneOf(drawing, 0, 'calledBy'), noneOf(drawing, 0, 'calls')];
    };
    const { noneShown } = strings.ego;
    const { nobody, nobodyNamed, nothing } = strings.calls;
    expect(none({ callers: 0, callees: 0 })).toEqual([nobody, nothing]);
    expect(none({ callers: 0, callees: 2, notes: ['shared'] })).toEqual([nobodyNamed, noneShown]);
    expect(none({ callers: -1, callees: -1 })).toEqual([noneShown, noneShown]);
  });
});
