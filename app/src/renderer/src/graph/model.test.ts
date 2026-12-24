import { TRACE_MAX } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { ALL } from './filter';
import { edge, node, result } from './fixtures';
import { BOX_WIDTH, boxSize, buildDrawing, cutText, isCut, placeOf, plainText, waysOf } from './model';

const origin = node('o', { origin: true });

describe('the drawing', () => {
  it('keeps a box between its narrowest and widest, and taller with each cut', () => {
    expect(boxSize(node('a')).width).toBe(BOX_WIDTH.min);
    expect(boxSize(node('x'.repeat(90))).width).toBe(BOX_WIDTH.max);
    expect(boxSize(node('a', { cuts: [{ why: 'native', count: 1 }] })).height).toBe(73);
  });

  it('words each cut, one of a newer engine too', () => {
    expect(cutText({ why: 'limit', count: 1 })).toBe('1 more function not shown');
    expect(cutText({ why: 'noCallers', count: 1 })).toBe('No calls to it in the app');
    expect(cutText({ why: 'later' as 'limit', count: 1 })).toBe('Not followed further');
  });

  it('says who calls what only Android does, and counts no path as cut', () => {
    const cut = { why: 'outsideCaller', count: 1 } as const;
    expect(cutText(cut)).toBe('Called by Android or a library');
    expect(isCut(cut)).toBe(false);
  });

  it('draws one line for the edges between two boxes, with their labels joined', () => {
    const edges = [
      edge(0, 1),
      edge(0, 1, { arg: 0, certain: false }),
      edge(1, 0, { way: 'return', arg: -1 }),
    ];
    const { lines } = buildDrawing(result([origin, node('a')], edges), ALL);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ a: 0, b: 1, possible: false });
    // One at each end.
    expect(lines[0]?.heads.match(/z/g)).toHaveLength(2);
    expect(lines[0]?.parts).toEqual([
      { arrow: '→', text: 'argument 1', code: false, possible: false },
      { arrow: '→', text: 'the object', code: false, possible: true },
      { arrow: '←', text: 'returned', code: false, possible: false },
    ]);
  });

  it('dashes a line none of whose edges is certain, and names a field', () => {
    const edges = [edge(0, 1, { way: 'field', arg: -1, field: 'token', certain: false })];
    const { lines } = buildDrawing(result([origin, node('a')], edges), ALL);
    expect(lines[0]).toMatchObject({
      possible: true,
      parts: [{ arrow: '', text: 'token', code: true, possible: true }],
    });
    expect(lines[0]?.heads.match(/z/g)).toHaveLength(1);
  });

  it('draws recursion, and two boxes of a column, beside them', () => {
    const edges = [edge(0, 0), edge(0, 1), edge(0, 2), edge(1, 2)];
    const trace = result([origin, node('a'), node('b')], edges);
    const drawing = buildDrawing(trace, ALL);
    for (const line of drawing.lines) expect(line.label.x).toBeLessThan(drawing.width);
    const self = drawing.lines.find((l) => l.a === 0 && l.b === 0);
    expect(self?.label.x).toBeGreaterThan(drawing.boxes[0]?.width ?? Infinity);
  });

  it('opens where the value comes in; a library, the first place that calls it', () => {
    const enter = { methodId: 'La;->a()V', offset: -1 };
    const library = node('lib', { library: true, enter: null });
    const trace = result([origin, node('a', { enter }), library], [edge(0, 1), edge(1, 2)]);
    const drawing = buildDrawing(trace, ALL);
    expect(placeOf(drawing, 1)).toEqual(enter);
    expect(placeOf(drawing, 2)).toEqual({ methodId: 'place 1 2', offset: 4 });
    expect(waysOf(drawing, 1, 'in').map((w) => w.other.node.name)).toEqual(['o']);
    expect(waysOf(drawing, 1, 'out').map((w) => w.other.node.name)).toEqual(['lib']);
  });

  it('spells out what cannot be seen in an attribute', () => {
    expect(plainText('a\u202Eb')).toBe('aU+202Eb');
  });

  it('says whether the limit was reached, and whether there is room for more', () => {
    const some = (n: number, limit: number) => {
      const nodes = Array.from({ length: n }, (_, i) =>
        node(`n${String(i)}`, { origin: i === 0, cuts: i === 0 ? [{ why: 'limit', count: 3 }] : [] }),
      );
      return buildDrawing(result(nodes, [], true, 1, limit), ALL).limited;
    };
    expect(some(2, 2)).toEqual({ limit: 2, left: 3, reached: true, room: true });
    // One branch was followed to its end near the most: the others still fit.
    expect(some(2, TRACE_MAX)).toEqual({ limit: TRACE_MAX, left: 3, reached: false, room: true });
    expect(some(TRACE_MAX, TRACE_MAX)).toMatchObject({ reached: true, room: false });
    expect(buildDrawing(result([node('a')], []), ALL).limited).toBeNull();
  });
});
