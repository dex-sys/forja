import { describe, expect, it } from 'vitest';
import type { HermesTable } from '@shared/protocol';
import { group, hit } from './fake-api';
import { destinationOf, keyStep, rowsOf, typeTo } from './rows';
import type { RunState } from './runner';

const run: RunState = {
  phase: 'done',
  names: { hits: [hit('Key')], more: false, pending: false },
  code: { groups: [group(1, 2, 5), group(2)], done: 2, total: 2 },
  resources: null,
  failed: 0,
  partial: 0,
  error: null,
  invalid: null,
};
const open = new Map([
  ['section:names', true],
  ['section:code', true],
  ['code:Lcom/a/C1;', true],
  ['code:Lcom/a/C2;', false],
]);
const rows = rowsOf(run, open);
const at = (id: string) => rows.findIndex((r) => r.id === id);

describe('the rows of the results', () => {
  it('lists what is under open rows, with its place among its siblings', () => {
    expect(rows.map((r) => [r.id, r.level, r.posinset, r.setsize])).toEqual([
      ['section:names', 1, 1, 2],
      ['name:Lcom/a/Key;', 2, 1, 1],
      ['section:code', 1, 2, 2],
      ['code:Lcom/a/C1;', 2, 1, 2],
      ['code:Lcom/a/C1;@0', 3, 1, 3],
      ['code:Lcom/a/C1;@10', 3, 2, 3],
      ['more:code:Lcom/a/C1;', 3, 3, 3],
      ['code:Lcom/a/C2;', 2, 2, 2],
    ]);
    expect(rowsOf(run, new Map()).map((r) => r.id)).toEqual(['section:names', 'section:code']);
  });

  it('leads to the class, its declaration or the match in its line', () => {
    const to = (id: string) => {
      const row = rows[at(id)];
      return row ? destinationOf(row) : undefined;
    };
    expect(to('section:code')).toBeNull();
    expect(to('name:Lcom/a/Key;')?.target).toBeNull();
    expect(to('code:Lcom/a/C1;@10')?.target).toEqual({
      at: 10,
      expect: { text: 'key', from: 0, to: 3 },
    });
    expect(to('more:code:Lcom/a/C1;')).toMatchObject({ target: null });
  });

  it('leads to the row of a table in a Hermes file', () => {
    // Its places start anywhere in their own string: only the row tells them apart.
    const place = (table: HermesTable, line: number) => ({
      ...{ start: 0, end: 3, line, text: 'key', from: 0, to: 3, table },
    });
    const node = { id: 'res:a.hbc', kind: 'file', name: 'a.hbc', hasChildren: false } as const;
    const places = [place('strings', 4), place('strings', 7), place('functions', 4)];
    const found = rowsOf(
      {
        names: { ...run.names, hits: [] },
        code: null,
        resources: { ...run.code, groups: [{ index: 0, node, places, count: 3 }] } as never,
      },
      new Map([
        ['section:resources', true],
        ['resources:res:a.hbc', true],
      ]),
    ).slice(2);
    expect(new Set(found.map((r) => r.id)).size).toBe(3);
    expect(found.map((r) => destinationOf(r)?.row)).toEqual([
      { table: 'strings', index: 4 },
      { table: 'strings', index: 7 },
      { table: 'functions', index: 4 },
    ]);
    expect(found.every((r) => destinationOf(r)?.target === null)).toBe(true);
  });

  it('moves with the arrows, Home, End and the pages, kept in the list', () => {
    expect(keyStep(rows, 0, 'ArrowDown', 3)).toEqual({ type: 'focus', index: 1 });
    expect(keyStep(rows, 0, 'ArrowUp', 3)).toEqual({ type: 'focus', index: 0 });
    expect(keyStep(rows, 1, 'PageDown', 3)).toEqual({ type: 'focus', index: 4 });
    expect(keyStep(rows, 4, 'End', 3)).toEqual({ type: 'focus', index: rows.length - 1 });
    expect(keyStep(rows, 0, 'x', 3)).toBeNull();
  });

  it('opens and closes with → and ←, and goes into and out of a row', () => {
    expect(keyStep(rows, at('code:Lcom/a/C2;'), 'ArrowRight', 3)).toEqual({ type: 'toggle' });
    expect(keyStep(rows, at('section:code'), 'ArrowLeft', 3)).toEqual({ type: 'toggle' });
    expect(keyStep(rows, at('section:code'), 'ArrowRight', 3)).toEqual({
      type: 'focus',
      index: at('code:Lcom/a/C1;'),
    });
    expect(keyStep(rows, at('code:Lcom/a/C1;@10'), 'ArrowLeft', 3)).toEqual({
      type: 'focus',
      index: at('code:Lcom/a/C1;'),
    });
    expect(keyStep(rows, at('code:Lcom/a/C1;@10'), 'Enter', 3)).toEqual({ type: 'activate' });
    expect(keyStep(rows, at('section:names'), 'Enter', 3)).toEqual({ type: 'toggle' });
  });

  it('goes to a name as it is typed', () => {
    expect(typeTo(rows, 0, 'k')).toBe(at('name:Lcom/a/Key;'));
    expect(typeTo(rows, at('code:Lcom/a/C1;'), 'c')).toBe(at('code:Lcom/a/C2;'));
    expect(typeTo(rows, at('code:Lcom/a/C1;'), 'c1')).toBe(at('code:Lcom/a/C1;'));
    expect(typeTo(rows, 0, 'zz')).toBe(-1);
  });
});
