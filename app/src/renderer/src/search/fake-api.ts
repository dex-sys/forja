// For the tests: the search calls, answered by hand.
import type { SearchGroup, SearchTextResult, SymbolHit, TextScope } from '@shared/protocol';
import type { SymbolSearchResult } from '@shared/protocol';
import type { SearchApi } from './runner';

interface Call<R> {
  readonly resolve: (value: R | null) => void;
  readonly reject: (error: unknown) => void;
}

export interface TextCall extends Call<SearchTextResult> {
  readonly scope: TextScope;
  readonly from: number;
  readonly to: number;
}

export function fakeApi() {
  const names: Call<SymbolSearchResult>[] = [];
  const texts: TextCall[] = [];
  const count = { started: 0, stopped: 0 };
  const api: SearchApi = {
    searchStart: () => Promise.resolve(++count.started),
    searchNames: () =>
      new Promise((resolve, reject) => {
        names.push({ resolve, reject });
      }),
    searchText: (_search, scope, from, to) =>
      new Promise((resolve, reject) => {
        texts.push({ scope, from, to, resolve, reject });
      }),
    searchStop: () => {
      count.stopped++;
      return Promise.resolve();
    },
  };
  return { api, names, texts, count };
}

export const group = (index: number, places = 1, count = places): SearchGroup => ({
  index,
  node: {
    id: `Lcom/a/C${String(index)};`,
    kind: 'class',
    name: `C${String(index)}`,
    hasChildren: false,
  },
  places: Array.from({ length: places }, (_, i) => ({
    start: i * 10,
    end: i * 10 + 3,
    line: i + 1,
    text: 'key',
    from: 0,
    to: 3,
  })),
  count,
});

export const hit = (name: string): SymbolHit => ({
  id: `Lcom/a/${name};`,
  kind: 'class',
  name,
  owner: 'com.a',
  classId: `Lcom/a/${name};`,
  marks: [0],
  byOriginal: false,
});

export const answer = (
  next: number,
  total: number,
  groups: readonly SearchGroup[] = [],
  failed = 0,
): SearchTextResult => ({ groups, next, total, failed, partial: 0 });
