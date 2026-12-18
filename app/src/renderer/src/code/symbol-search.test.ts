import { describe, expect, it } from 'vitest';
import type { SymbolHit } from '@shared/protocol';
import { definitionOfHit, freshHits, pieces, type SymbolSearch } from './symbol-search';

describe('pieces', () => {
  it('marks the letters the query matched, in runs', () => {
    expect(pieces('BarcodeActivity', [0, 7, 8, 9])).toEqual([
      { text: 'B', marked: true },
      { text: 'arcode', marked: false },
      { text: 'Act', marked: true },
      { text: 'ivity', marked: false },
    ]);
  });

  it('leaves a name without marks whole', () => {
    expect(pieces('run', [])).toEqual([{ text: 'run', marked: false }]);
  });

  it('ignores marks outside the name', () => {
    expect(pieces('ab', [-1, 1, 5])).toEqual([
      { text: 'a', marked: false },
      { text: 'b', marked: true },
    ]);
  });
});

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
