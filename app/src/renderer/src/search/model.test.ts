import { describe, expect, it } from 'vitest';
import { group, hit } from './fake-api';
import { countMatches, decideExpansion } from './model';
import type { RunState } from './runner';

const run = (change: Partial<RunState>): RunState => ({
  phase: 'done',
  names: { hits: [], more: false, pending: false },
  code: null,
  resources: null,
  failed: 0,
  partial: 0,
  error: null,
  invalid: null,
  ...change,
});
const scope = (...groups: ReturnType<typeof group>[]) => ({ groups, done: 1, total: 1 });

describe('results model', () => {
  it('counts all the matches, and says when a class was not counted to the end', () => {
    expect(countMatches([group(1, 2, 5), group(2)])).toEqual({ count: 6, capped: false });
    expect(countMatches([group(1, 1, 10_000)]).capped).toBe(true);
  });

  it('opens groups until enough rows show', () => {
    const state = run({ code: scope(group(1, 4), group(2, 4), group(3, 4)) });
    const open = decideExpansion(new Map(), state, 8);
    expect([...open]).toEqual([
      ['section:code', true],
      ['code:Lcom/a/C1;', true],
      ['code:Lcom/a/C2;', true],
      ['code:Lcom/a/C3;', false],
    ]);
  });

  it('counts the names before the classes', () => {
    const names = { hits: [hit('A'), hit('B')], more: false, pending: false };
    const open = decideExpansion(new Map(), run({ names, code: scope(group(1)) }), 5);
    expect(open.get('code:Lcom/a/C1;')).toBe(false);
  });

  it('keeps what was decided when a group arrives above', () => {
    const first = decideExpansion(new Map(), run({ code: scope(group(5, 4)) }), 6);
    const then = decideExpansion(first, run({ code: scope(group(1, 4), group(5, 4)) }), 6);
    expect(then.get('code:Lcom/a/C5;')).toBe(true);
    expect(decideExpansion(then, run({ code: scope(group(1, 4), group(5, 4)) }), 6)).toBe(then);
  });

  it('counts the rows under a closed section, which may be opened', () => {
    const closed = new Map([['section:code', false]]);
    const state = run({ code: scope(group(1, 4), group(2, 4), group(3, 4)) });
    expect(decideExpansion(closed, state, 8).get('code:Lcom/a/C3;')).toBe(false);
  });
});
