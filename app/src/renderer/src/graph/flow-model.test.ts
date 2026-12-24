import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { flowResult, block, way } from './flow-fixtures';
import { buildFlow, MAX_LINES, MAX_TEXT } from './flow-model';

const two = (lines: readonly string[] = ['a();']) => [block(0, lines), block(4, ['b();'])];

describe('what is drawn of a flow graph', () => {
  it('names each box by the offset of its block, with its code', () => {
    const drawing = buildFlow(flowResult(two(), [way(0, 1)]));
    expect(drawing.boxes.map((b) => b.id)).toEqual(['0', '4']);
    expect(drawing.boxes[1]?.lines).toEqual([{ view: 'java', start: 400, text: 'b();' }]);
    expect(drawing.origin).toBe(0);
  });

  it('is 96 to 480 px of text wide with one to spare, and 18 px a line', () => {
    const width = (text: string) => buildFlow(flowResult([block(0, [text])], [])).boxes[0]?.width;
    // The tag says Start: the box has room for it.
    const plain = (text: string) => buildFlow(flowResult(two([text]), [])).boxes[1]?.width;
    expect(plain('b')).toBe(119);
    expect(width('x'.repeat(40))).toBe(40 * 7.2 + 23);
    expect(width('x'.repeat(200))).toBe(503);
    // Chinese takes two cells, an unseen character the six of U+202E.
    expect(width('名'.repeat(20))).toBe(40 * 7.2 + 23);
    expect(width(`${'x'.repeat(34)}\u202e`)).toBe(40 * 7.2 + 23);
    expect(buildFlow(flowResult([block(0, ['a', 'b', 'c'])], [])).boxes[0]?.height).toBe(3 * 18 + 16);
  });

  it('shows the last line of a long block, which has the condition of its yes and no', () => {
    const many = [...Array.from({ length: 49 }, (_, i) => `line${String(i)}();`), 'if (a) {'];
    const box = buildFlow(flowResult([block(0, many)], [])).boxes[0];
    expect(box?.lines).toHaveLength(MAX_LINES);
    expect(box?.lines.at(-1)?.text).toBe('if (a) {');
    expect(box?.lines.at(-2)?.text).toBe('line28();');
    expect(box).toMatchObject({ more: 20, gap: MAX_LINES - 1 });
    const whole = buildFlow(flowResult([block(0, many.slice(-MAX_LINES))], [])).boxes[0];
    expect(whole).toMatchObject({ more: 0, gap: MAX_LINES });
    expect(whole?.lines).toHaveLength(MAX_LINES);
  });

  it('shows 30 lines and counts the rest, the engine’s too', () => {
    const many = Array.from({ length: 50 }, (_, i) => `line${String(i)}();`);
    const box = buildFlow(flowResult([block(0, many, { more: 7 })], [])).boxes[0];
    expect(box?.lines).toHaveLength(MAX_LINES);
    expect(box).toMatchObject({ more: 27, gap: MAX_LINES });
    expect(box?.height).toBe((MAX_LINES + 1) * 18 + 16);
  });

  it('cuts a line no box would show, never in the middle of a character', () => {
    const long = `${'x'.repeat(MAX_TEXT - 1)}😀tail`;
    const text = buildFlow(flowResult([block(0, [long])], [])).boxes[0]?.lines[0]?.text;
    expect(text).toBe(`${'x'.repeat(MAX_TEXT - 1)}😀`);
  });

  it('says yes and no only as the engine does, never from the jump', () => {
    // The bytecode jumps when the Java condition is false.
    const blocks = [block(0, ['if (a) {']), block(1, ['yes();']), block(2, ['no();'])];
    const drawing = buildFlow(
      flowResult(blocks, [
        way(0, 2, { kind: 'taken', holds: false }),
        way(0, 1, { kind: 'notTaken', holds: true }),
      ]),
    );
    expect(drawing.lines.map((l) => [l.kind, l.label?.text])).toEqual([
      ['no', 'no'],
      ['yes', 'yes'],
    ]);
    // Yes on the left.
    expect(drawing.boxes[1]?.x).toBeLessThan(drawing.boxes[2]?.x ?? 0);
    // Below the block, on the first piece down.
    const [no] = drawing.lines;
    expect(no?.label?.y).toBe((drawing.boxes[0]?.height ?? 0) + (drawing.boxes[0]?.y ?? 0) + 11);
  });

  it('says jump for a jump whose condition the code does not show', () => {
    const drawing = buildFlow(
      flowResult(two(), [way(0, 1, { kind: 'taken' }), way(0, 1, { kind: 'notTaken' })]),
    );
    expect(drawing.lines.map((l) => [l.kind, l.label?.text ?? null])).toEqual([
      ['jump', 'jump'],
      ['plain', null],
    ]);
    // Two edges between the same blocks: two lines.
    expect(drawing.lines[0]?.path).not.toBe(drawing.lines[1]?.path);
  });

  it('draws lines across and down only, with an arrowhead on the block', () => {
    const drawing = buildFlow(flowResult(two(), [way(0, 1, { kind: 'exception', labels: ['any'] })]));
    const [line] = drawing.lines;
    expect(line?.kind).toBe('throws');
    expect(line?.path).toMatch(/^M[\d.]+ [\d.]+(?:[HV][\d.]+)+$/);
    expect(line?.heads).toMatch(/^M[\d.]+ [\d.]+l-4 -8h8z$/);
    expect(line?.label).toBeNull();
  });

  it('tags the block a line arrives to, not the line', () => {
    const blocks = [
      block(0, ['switch (n) {']),
      block(1, ['a();']),
      block(2, ['return;'], { exit: true }),
    ];
    const drawing = buildFlow(
      flowResult(blocks, [
        way(0, 1, { kind: 'case', labels: ['1', '2', '2131361810', '-65536', '65535'] }),
        way(0, 2, { kind: 'default' }),
        way(1, 2, { kind: 'exception', labels: ['java.io.IOException', 'a.Outer$Gone', 'any'] }),
        way(2, 1, { back: true }),
      ]),
    );
    expect(drawing.boxes[0]?.tags).toEqual(['Start']);
    expect(drawing.boxes[1]?.tags).toEqual(['Case 1, 2, 0x7f0a0012, -0x10000, 65535', 'Loop']);
    expect(drawing.boxes[2]?.tags).toEqual(['Default', 'Catch IOException, Outer$Gone', 'Catch all', 'End']);
    expect(drawing.boxes[2]?.tagTitle).toContain('Catch java.io.IOException, a.Outer$Gone');
    expect(drawing.boxes.map((b) => b.loop)).toEqual([false, true, false]);
    expect(drawing.boxes[2]?.end).toBe(true);
    expect(drawing.lines[3]?.loop).toBe(true);
    expect(JSON.stringify(drawing)).not.toContain('·');
  });

  it('marks the blocks that show smali in the Java view, and none in the smali view', () => {
    const smali = block(4, ['goto :a']);
    const inSmali = { ...smali, lines: smali.lines.map((l) => ({ ...l, view: 'smali' as const })) };
    const tags = (view: 'java' | 'smali') =>
      buildFlow(flowResult([block(0, ['a();']), inSmali], [], view)).boxes[1]?.tags;
    expect(tags('java')).toEqual(['Smali']);
    expect(tags('smali')).toEqual([]);
  });

  it('keeps every arrowhead clear of the tag above its block', () => {
    const blocks = [block(0, ['a']), block(1, ['b']), block(2, ['c'])];
    const drawing = buildFlow(
      flowResult(blocks, [
        way(0, 1),
        way(0, 2, { kind: 'exception', labels: ['a.VeryLongExceptionNameThatFillsTheBoxAndMore'] }),
        way(1, 2),
      ]),
    );
    const box = drawing.boxes[2];
    expect(box?.tagWidth).toBeGreaterThan(200);
    expect(box?.tagWidth).toBeLessThanOrEqual((box?.width ?? 0) - 56);
    for (const i of [1, 2]) {
      const tip = Number(/^M([\d.]+)/.exec(drawing.lines[i]?.heads ?? '')?.[1]);
      // The tag ends 8 px from the right.
      expect(tip + 4).toBeLessThanOrEqual((box?.x ?? 0) + (box?.width ?? 0) - 8 - (box?.tagWidth ?? 0));
    }
  });

  it('gives a block the size its CSS draws', () => {
    const css = readFileSync(new URL('./FlowPane.module.css', import.meta.url), 'utf8');
    const rule = /\n\.block \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('padding: 7px 10px;');
    expect(rule).toContain('border: 1px solid');
    expect(/\n\.line \{[^}]*line-height: 18px;/.test(css)).toBe(true);
  });
});
