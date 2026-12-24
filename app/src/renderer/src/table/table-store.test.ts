import { ENGINE_STOPPED } from '@shared/project';
import type { ResourceStringsResult, StringRow } from '@shared/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyOf } from './table-model';
import {
  currentOf,
  FILTER_SLICE_MS,
  isBusy,
  rangeOf,
  selectedRows,
  TableStore,
  type TableApi,
} from './table-store';

const row = (name: string, value = name): StringRow => ({
  name,
  value,
  kind: 'string',
  line: 1,
  file: 'res:res/values/strings.xml',
});

/** An engine with these languages, giving `slice` rows at a time. */
function engine(tables: Record<string, StringRow[]>, slice = 2) {
  const asked: [string, number][] = [];
  const cancelled: number[] = [];
  const api: TableApi = {
    strings: (_request, locale, from) => {
      asked.push([locale, from]);
      const rows = tables[locale] ?? [];
      const answer: ResourceStringsResult = {
        locales: Object.entries(tables).map(([id, r]) => ({ id, count: r.length })),
        strings: rows.slice(from, from + slice),
        total: rows.length,
        left: 0,
        unread: 0,
      };
      return Promise.resolve(answer);
    },
    cancel: (request) => {
      cancelled.push(request);
      return Promise.resolve();
    },
  };
  return { api, asked, cancelled };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const names = (store: TableStore) => {
  const { shown, loaded } = store.snapshot();
  return Array.from({ length: shown.count }, (_, i) => loaded.rows[shown.at(i)]?.name);
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the strings table', () => {
  const tables = { '': [row('a'), row('b'), row('c'), row('ab')], es: [row('a', 'hola')] };

  it('reads a language a slice at a time, then the default one', async () => {
    const run = engine(tables);
    const store = new TableStore(run.api, 'es');
    store.run();
    await settle();
    expect(run.asked).toEqual([['es', 0], ['', 0], ['', 2]]);
    expect(store.snapshot().loaded.status).toBe('done');
    expect(store.snapshot().defaults.rows).toHaveLength(4);
    store.run();
    expect(run.asked).toHaveLength(3);
  });

  it('asks again, when the engine is back, for what it could not answer', async () => {
    const run = engine(tables);
    let stopped = false;
    const store = new TableStore({
      ...run.api,
      strings: (request, locale, from) => {
        if (locale === '' && from === 2) stopped = true;
        return stopped
          ? Promise.reject(new Error(ENGINE_STOPPED))
          : run.api.strings(request, locale, from);
      },
    });
    store.run();
    await settle();
    expect(store.snapshot().loaded).toMatchObject({ status: 'failed', error: ENGINE_STOPPED });
    stopped = false;
    const asked = run.asked.length;
    store.engineBack();
    await settle();
    // Cut at the same place: it asked from the start.
    expect(run.asked.slice(asked)).toEqual([['', 0]]);
  });

  it('shows the first language of an APK without default values', async () => {
    const run = engine({ es: [row('a')] });
    const store = new TableStore(run.api);
    store.run();
    await settle();
    expect(store.snapshot().locale).toBe('es');
    expect(names(store)).toEqual(['a']);
  });

  it('filters, keeping the order and the selected row', async () => {
    const store = new TableStore(engine(tables).api);
    store.run();
    await settle();
    store.select(3);
    store.setFilter({ text: 'a' });
    expect(names(store)).toEqual(['a', 'ab']);
    expect(currentOf(store.snapshot())).toBe(3);
    store.setFilter({ text: 'c' });
    // The selected row is hidden: the first shown stands for it, and it comes back.
    expect(currentOf(store.snapshot())).toBe(2);
    store.setFilter({ text: '' });
    expect(currentOf(store.snapshot())).toBe(3);
  });

  it('selects a range and all that is shown', async () => {
    const store = new TableStore(engine(tables).api);
    store.run();
    await settle();
    store.select(1);
    store.select(2, true);
    store.select(3, true);
    expect(rangeOf(store.snapshot())).toEqual([1, 3]);
    expect(copyOf(selectedRows(store.snapshot()))).toBe('b\tb\nc\tc\nab\tab');
    store.setFilter({ text: 'a' });
    store.selectAll();
    expect(selectedRows(store.snapshot()).map((r) => r.name)).toEqual(['a', 'ab']);
    store.select(0);
    expect(copyOf(selectedRows(store.snapshot()))).toBe('a');
  });

  it('filters a long table in slices of time, letting the thread go', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => row(`s${String(i)}`));
    const store = new TableStore(engine({ '': many }, 1000).api);
    store.run();
    await settle();
    // Each look at the clock is a whole slice later: 64 rows a turn.
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += FILTER_SLICE_MS + 1));
    store.setFilter({ text: 's' });
    expect(store.snapshot().filtering).toBe(true);
    expect(isBusy(store.snapshot())).toBe(true);
    expect(store.snapshot().shown.count).toBe(64);
    for (let i = 0; i < 40; i++) await settle();
    expect(store.snapshot().filtering).toBe(false);
    expect(isBusy(store.snapshot())).toBe(false);
    expect(store.snapshot().shown.count).toBe(1000);
  });

  it('cancels what it reads, and reads on when run again', async () => {
    const run = engine(tables);
    const store = new TableStore(run.api);
    store.run();
    store.close();
    await settle();
    expect(run.cancelled).toHaveLength(1);
    expect(store.snapshot().loaded.rows).toHaveLength(0);
    store.run();
    await settle();
    expect(store.snapshot().loaded.rows).toHaveLength(4);
  });

  it('says a request that gives nothing was not finished, and tries again', async () => {
    let answers = false;
    const good = engine(tables).api;
    const store = new TableStore({
      ...good,
      strings: (...args) => (answers ? good.strings(...args) : Promise.resolve(null)),
    });
    store.run();
    await settle();
    expect(store.snapshot().loaded).toMatchObject({ status: 'failed', error: null });
    answers = true;
    store.retry();
    await settle();
    expect(store.snapshot().loaded.status).toBe('done');
  });
});
