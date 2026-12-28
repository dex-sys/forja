import { describe, expect, it } from 'vitest';
import { group, hit } from './fake-api';
import type { RunState } from './runner';
import { progressOf, statusOf } from './status';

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

describe('search status', () => {
  it('says nothing before a search, or for a bad regex', () => {
    expect(statusOf(null).shown).toBe('');
    expect(statusOf(run({ phase: 'failed', invalid: 'Not a valid…' })).announced).toBe('');
  });

  it('shows the progress, and announces only that it searches', () => {
    const state = run({ phase: 'running', code: { groups: [], done: 1200, total: 31420 } });
    expect(statusOf(state)).toEqual({
      shown: 'Searching code: 1,200 of 31,420 classes',
      announced: 'Searching…',
    });
    expect(progressOf(state)).toBeCloseTo(1200 / 31420);
    const names = run({ phase: 'running', names: { hits: [], more: false, pending: true } });
    expect(statusOf(names).shown).toBe('Searching names…');
  });

  it('turns to the resources once the code is done', () => {
    const state = run({
      phase: 'running',
      code: { groups: [], done: 9, total: 9 },
      resources: { groups: [], done: 1, total: 4 },
    });
    expect(statusOf(state).shown).toBe('Searching resources: 1 of 4 files');
  });

  it('sums up what was found', () => {
    const state = run({
      names: { hits: [hit('A')], more: false, pending: false },
      code: { groups: [group(1, 2, 300), group(2)], done: 2, total: 2 },
      resources: { groups: [group(3, 1, 39)], done: 1, total: 1 },
      failed: 3,
    });
    expect(statusOf(state).announced).toBe(
      '1 name. 340 matches in 2 classes and 1 file. 3 could not be searched.',
    );
  });

  it('says when a file was searched only in part, also with nothing found', () => {
    expect(statusOf(run({ partial: 1 })).shown).toBe(
      'No results. 1 Hermes file was searched only in part.',
    );
    expect(statusOf(run({ partial: 2 })).shown).toContain('2 Hermes files were searched');
  });

  it('says why it ended', () => {
    expect(statusOf(run({})).shown).toBe('No results.');
    expect(statusOf(run({ phase: 'stopped' })).shown).toBe('Stopped.');
    expect(statusOf(run({ phase: 'capped' })).shown).toContain('Stopped at 10,000 results.');
    expect(statusOf(run({ phase: 'failed', error: 'gone' })).shown).toBe('The search failed: gone');
  });
});
