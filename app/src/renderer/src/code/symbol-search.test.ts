import { describe, expect, it } from 'vitest';
import type { SymbolHit } from '@shared/protocol';
import { definitionOfHit, freshHits, type SymbolSearch } from './symbol-search';

describe('freshHits', () => {
  const done = (query: string): SymbolSearch => ({
    kind: 'done',
    query,
    result: { hits: [], more: false },
  });

  it('are the hits of the query typed, spaces aside', () => {
    expect(freshHits(done('MainAct'), ' MainAct ')).toEqual([]);
  });

  it('are none while the answer on show is for an earlier query', () => {
    expect(freshHits(done('Main'), 'MainAct')).toBeNull();
    expect(freshHits({ kind: 'searching' }, 'MainAct')).toBeNull();
    expect(freshHits({ kind: 'failed', message: 'x' }, 'MainAct')).toBeNull();
  });
});

describe('definitionOfHit', () => {
  it('leads to the declaration, in the class that holds it', () => {
    const hit: SymbolHit = {
      id: 'Lcom/a/B;->run()V',
      kind: 'method',
      name: 'run',
      detail: '()',
      owner: 'com.a.B',
      classId: 'Lcom/a/B;',
      marks: [0],
      byOriginal: false,
    };
    expect(definitionOfHit(hit)).toEqual({
      nodeId: 'Lcom/a/B;->run()V',
      classId: 'Lcom/a/B;',
      name: 'run',
    });
  });
});
