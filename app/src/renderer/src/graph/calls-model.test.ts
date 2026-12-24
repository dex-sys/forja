import { describe, expect, it } from 'vitest';
import type { CallNode } from '@shared/protocol';
import { strings } from '../strings';
import { call, calls, fn, VAULT } from './calls-fixtures';
import {
  ALL_CALLS,
  buildCalls,
  callColumns,
  detailsOf,
  noneOf,
  rowsOf,
  type CallsDrawing,
} from './calls-model';
import { callsMove } from './calls-navigate';
import { isMoveKey, type MoveKey } from './navigate';

/** open → check, check → open (a cycle), open → log; lone has no call. */
const result = calls(
  [
    fn('open'), // 0
    fn('check'), // 1
    fn('log'), // 2
    fn('lone'), // 3
    fn('press', { owner: 'Button' }), // 4: calls open, and is called by log
    fn('run', { owner: 'Client' }), // 5: calls open and check
    fn('encrypt', { owner: 'Crypto' }), // 6
    fn('hash', { owner: 'Crypto' }), // 7
    fn('length', { owner: 'String', inApp: false, library: true }), // 8
  ],
  [
    call(0, 1),
    call(1, 0, { certain: false, through: 'Base.open' }),
    call(0, 2),
    call(4, 0),
    call(2, 4),
    call(5, 0),
    call(5, 1),
    call(0, 6),
    call(2, 7, { certain: false }),
    call(2, 8),
  ],
);

const NONE: ReadonlySet<string> = new Set();
const draw = (open: ReadonlySet<string> = NONE, filter = ALL_CALLS) =>
  buildCalls(result, filter, open);
const box = (d: CallsDrawing, id: string) => {
  const found = d.boxes.find((b) => b.id === id);
  if (!found) throw new Error(`No box ${id} in ${d.boxes.map((b) => b.id).join()}`);
  return found;
};
const own = (name: string) => `${VAULT}->${name}()V`;
const lines = (d: CallsDrawing) =>
  d.lines.map((l) => {
    const [a, b] = [d.boxes[l.a]?.title ?? '', d.boxes[l.b]?.title ?? ''];
    const what = l.parts.map((p) => `${p.arrow}${p.lead ?? ''}${p.text}`).join('|');
    return `${a} ${b}${what ? `: ${what}` : ''}${l.possible ? ' (dashed)' : ''}`;
  });

function overlapping(d: CallsDrawing): string[] {
  return d.boxes.flatMap((a, i) =>
    d.boxes
      .slice(i + 1)
      .filter(
        (b) =>
          a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
      )
      .map((b) => `${a.id} on ${b.id}`),
  );
}

describe('the columns of the class', () => {
  it('are the longest way from those no other of the class calls, without the cycles', () => {
    const edges = [
      { from: 0, to: 1 },
      { from: 1, to: 2 },
      { from: 0, to: 2 },
      { from: 2, to: 0 },
      { from: 3, to: 3 },
      { from: 3, to: 2 },
    ];
    // Only 3 is called by no other: from it, 3 → 2 → 0 → 1, and 1 → 2 closes the cycle.
    expect([...callColumns([0, 1, 2, 3], edges)].sort()).toEqual([
      [0, 2],
      [1, 3],
      [2, 1],
      [3, 0],
    ]);
  });

  it('go on for a chain of thousands', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => i);
    const columns = callColumns(
      many,
      many.slice(1).map((i) => ({ from: i - 1, to: i })),
    );
    expect(columns.get(19_999)).toBe(19_999);
  });
});

describe('the drawing of a class’s calls', () => {
  it('has a box for each function of the class and one for each other class and side', () => {
    const d = draw();
    expect(d.boxes.map((b) => `${b.side} ${b.title} ${b.subtitle}`)).toEqual([
      'own open ()',
      'own check ()',
      'own log ()',
      'in Button 1 function calls it',
      'in Client 1 function calls it',
      'out Button 1 function called',
      'out Crypto 2 functions called',
      'out String 1 function called',
      'own lone ()',
    ]);
    expect(overlapping(d)).toEqual([]);
    expect(box(d, `class:out:La/String;`).library).toBe(true);
  });

  it('puts callers before, called classes after, and those with no calls in a grid below', () => {
    const d = draw();
    const open = box(d, own('open'));
    const check = box(d, own('check'));
    expect(box(d, 'class:in:La/Client;').x).toBeLessThan(open.x);
    expect(check.x).toBeGreaterThan(open.x);
    expect(box(d, 'class:out:La/Crypto;').x).toBeGreaterThan(check.x);
    const lone = box(d, own('lone'));
    expect(lone.grid).toBe(true);
    for (const b of d.boxes.filter((b) => !b.grid)) expect(b.y + b.height).toBeLessThan(lone.y);
    expect(d.heading?.y).toBeLessThan(lone.y);
    expect(d.boxes[d.origin]?.id).toBe(own('open'));
  });

  it('says on a line only what there is to say, and dashes what is not certain', () => {
    expect(lines(draw())).toEqual(
      expect.arrayContaining([
        // Both ways: only the one that goes through another has something to say.
        'open check: ←through Base.open',
        'open log',
        'Button open',
        'Client open',
        'open Crypto',
        'log Crypto (dashed)'.replace(' (dashed)', ': possible (dashed)'),
        'log String',
        'log Button',
      ]),
    );
  });

  it('unfolds a class into its functions, each with its own lines, and folds it back', () => {
    const d = draw(new Set(['class:out:La/Crypto;']));
    const head = box(d, 'class:out:La/Crypto;');
    expect(head.open).toBe(true);
    const members = d.boxes.filter((b) => b.group === head.id);
    expect(members.map((b) => b.title)).toEqual(['encrypt', 'hash']);
    for (const member of members) {
      expect(member.x).toBe(head.x);
      expect(member.y).toBeGreaterThan(head.y);
    }
    expect(lines(d)).toContain('open encrypt');
    expect(lines(d)).toContain('log hash: possible (dashed)');
    expect(lines(d).filter((l) => l.includes('Crypto'))).toEqual([]);
    // Its line ends at its own box.
    const hash = members[1];
    const toHash = d.lines.find((l) => d.boxes[l.b] === hash);
    expect(toHash?.heads).toContain(`M ${String(hash?.x)} ${String((hash?.y ?? 0) + (hash?.height ?? 0) / 2)} `);
    expect(overlapping(d)).toEqual([]);
    expect(draw(NONE).boxes).toEqual(draw().boxes);
  });

  it('counts what the toggles hide, and keeps the class’s functions where they were', () => {
    const libraries = draw(NONE, { others: true, libraries: false });
    expect(libraries.hidden).toBe(1);
    expect(libraries.boxes.map((b) => b.title)).not.toContain('String');
    const others = draw(NONE, { others: false, libraries: true });
    expect(others.hidden).toBe(5);
    expect(others.boxes.map((b) => b.title)).toEqual(['open', 'check', 'log', 'lone']);
    // With calls that are hidden, not with none.
    expect(others.boxes.filter((b) => b.grid).map((b) => b.title)).toEqual(['lone']);
  });

  it('marks what is implemented, noted and recursive', () => {
    const d = buildCalls(
      calls(
        [
          fn('step', { notes: ['abstract'] }),
          fn('down', { notes: ['reflection', 'outsideCaller'], implementations: 13 }),
          fn('step', { owner: 'Stepper' }),
        ],
        [call(0, 2, { kind: 'implementation' }), call(1, 1)],
      ),
      ALL_CALLS,
      new Set(['class:out:La/Stepper;']),
    );
    expect(lines(d)).toEqual(expect.arrayContaining(['step step: implemented by', 'down down']));
    expect(box(d, own('down')).notes).toEqual([
      'calls by reflection',
      'Android or a library calls it',
      '13 implementations',
    ]);
    expect(overlapping(d)).toEqual([]);
  });

  it('is empty of lines, and still has its origin, for a class with no calls', () => {
    const d = buildCalls(calls([fn('a'), fn('b')], []), ALL_CALLS, NONE);
    expect(d.lines).toEqual([]);
    expect(d.boxes.every((b) => b.grid)).toBe(true);
    expect(d.origin).toBe(0);
    expect(overlapping(d)).toEqual([]);
    expect(buildCalls(calls([], []), ALL_CALLS, NONE)).toMatchObject({ boxes: [], height: 0 });
  });

  it('draws the most there is in good time', () => {
    const nodes = Array.from({ length: 1500 }, (_, i) => fn(`f${String(i)}`));
    const edges = nodes.slice(1, 1200).map((_, i) => call(i >> 2, i + 1));
    const from = performance.now();
    const d = buildCalls(calls(nodes, edges), ALL_CALLS, NONE);
    expect(performance.now() - from).toBeLessThan(2000);
    expect(d.boxes).toHaveLength(1500);
    expect(overlapping(d)).toEqual([]);
  });
});

describe('the details of a box', () => {
  it('lists the calls of and to a function, and only the known side of another class’s', () => {
    const d = draw(NONE, { others: false, libraries: true });
    const at = d.boxes.findIndex((b) => b.id === own('open'));
    const { calledBy, calls: made } = detailsOf(d, at);
    // The hidden ones too.
    expect(calledBy?.map((w) => w.other.name)).toEqual(['check', 'press', 'run']);
    expect(made?.map((w) => w.other.name)).toEqual(['check', 'log', 'encrypt']);

    const full = draw();
    const client = detailsOf(full, full.boxes.findIndex((b) => b.id === 'class:in:La/Client;'));
    expect(client.calledBy).toBeNull();
    expect(client.calls?.map((w) => w.other.name)).toEqual(['open', 'check']);
    const button = detailsOf(full, full.boxes.findIndex((b) => b.id === 'class:out:La/Button;'));
    expect(button.calls).toBeNull();
    expect(button.calledBy?.map((w) => w.other.name)).toEqual(['log']);
  });

  it('says why there are none, and never that nobody calls what a call may run', () => {
    const none = (more: Partial<CallNode>, partial = false) => {
      const drawing = buildCalls(calls([fn('run', more)], [], { partial }), ALL_CALLS, NONE);
      return [noneOf(drawing, 0, 'calledBy'), noneOf(drawing, 0, 'calls')];
    };
    const { nobody, nobodyNamed, nobodyRead, notDrawn, nothing } = strings.calls;
    expect(none({})).toEqual([nobody, nothing]);
    expect(none({ notes: ['shared'] })).toEqual([nobodyNamed, nothing]);
    expect(none({ notes: ['cut'] })).toEqual([notDrawn, notDrawn]);
    expect(none({ notes: ['shared', 'cut'] })).toEqual([nobodyNamed, notDrawn]);
    expect(none({}, true)).toEqual([nobodyRead, nothing]);
  });

  it('has a row for each place, or one for a call with none', () => {
    const at = (offset: number) => ({ methodId: 'La/Vault;->a()V', offset });
    const drawing = buildCalls(
      calls([fn('a'), fn('b'), fn('c')], [
        call(0, 1, { places: [at(2), at(5)] }),
        call(0, 2, { kind: 'implementation' }),
      ]),
      ALL_CALLS,
      NONE,
    );
    const rows = rowsOf(detailsOf(drawing, 0).calls ?? []);
    expect(rows.map((r) => [r.way.other.name, r.point?.offset ?? null, r.nth])).toEqual([
      ['b', 2, 0],
      ['b', 5, 1],
      ['c', null, 0],
    ]);
  });
});

describe('the keys of a calls graph', () => {
  it('reaches every box from the start', () => {
    const keys: MoveKey[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const many = calls(
      [...result.nodes, ...Array.from({ length: 20 }, (_, i) => fn(`g${String(i)}`))],
      result.edges,
    );
    for (const d of [
      draw(),
      draw(new Set(['class:out:La/Crypto;', 'class:in:La/Button;'])),
      draw(NONE, { others: false, libraries: true }),
      buildCalls(many, ALL_CALLS, NONE),
    ]) {
      const seen = new Set([d.origin]);
      const todo = [d.origin];
      for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
        for (const key of keys) {
          const to = callsMove(d, i, key);
          if (to !== null && !seen.has(to)) {
            seen.add(to);
            todo.push(to);
          }
        }
      }
      expect(d.boxes.filter((_, i) => !seen.has(i)).map((b) => b.id)).toEqual([]);
    }
    expect(isMoveKey('Home')).toBe(true);
    const d = draw();
    expect(callsMove(d, d.boxes.length - 1, 'Home')).toBe(d.origin);
  });
});
