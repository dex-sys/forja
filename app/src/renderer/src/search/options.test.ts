import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, isRunnable, seedQuery, toggleFlag, toggleScope } from './options';

describe('search options', () => {
  it('starts with every scope on and no option', () => {
    expect(DEFAULT_OPTIONS.scopes).toEqual({ names: true, code: true, resources: true });
    expect(toggleFlag(DEFAULT_OPTIONS, 'regex').regex).toBe(true);
  });
  it('keeps the last scope on', () => {
    const one = toggleScope(toggleScope(DEFAULT_OPTIONS, 'names'), 'code');
    expect(one.scopes).toEqual({ names: false, code: false, resources: true });
    expect(toggleScope(one, 'resources')).toBe(one);
  });
  it('runs a query with spaces, not a blank or a many-lined one', () => {
    expect(isRunnable(' a ')).toBe(true);
    expect(isRunnable('  ')).toBe(false);
    expect(isRunnable('a\nb')).toBe(false);
    expect(isRunnable('x'.repeat(513))).toBe(false);
  });
  it('takes a one-line selection for the query', () => {
    expect(seedQuery('a.b', 'old', false)).toBe('a.b');
    expect(seedQuery('a.b', 'old', true)).toBe('a\\.b');
    expect(seedQuery('', 'old', false)).toBe('old');
    expect(seedQuery('a\nb', 'old', false)).toBe('old');
  });
});
