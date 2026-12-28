import { describe, expect, it, vi } from 'vitest';
import { ENGINE_STOPPED } from '@shared/project';
import type { HermesContentResult } from '@shared/protocol';
import { HermesStore, type HermesApi } from './hermes-store';
import { TableStore } from './table-store';

const slice = (from: number, functions: number, strings: number): HermesContentResult => ({
  version: 96,
  functionCount: 3,
  stringCount: 2,
  functionRows: 3,
  stringRows: 2,
  cut: false,
  functions: Array.from(
    { length: Math.max(0, Math.min(functions, 3 - from)) },
    (_, i) => [from + i === 1 ? '' : `f${String(from + i)}`, 0, 1, 128] as const,
  ),
  strings: Array.from(
    { length: Math.max(0, Math.min(strings, 2 - from)) },
    (_, i) => [`s${String(from + i)}`, false] as const,
  ),
});

const api = (hermes: HermesApi['hermes']): HermesApi => ({
  hermes,
  cancel: vi.fn(() => Promise.resolve()),
});

const settled = (store: HermesStore, status: string) =>
  vi.waitFor(() => {
    expect(store.snapshot().status).toBe(status);
  });

describe('the tables of a Hermes file', () => {
  it('asks slice after slice until both tables are whole', async () => {
    const asked: number[] = [];
    const store = new HermesStore(
      api((_request, _id, from) => {
        asked.push(from);
        return Promise.resolve(slice(from, 2, 2));
      }),
      'res:a',
    );
    store.run();
    await settled(store, 'done');
    expect(asked).toEqual([0, 2]);
    expect(store.strings.rows).toHaveLength(2);
    expect(store.functions.rows).toHaveLength(3);
  });

  it('filters by the name shown, anonymous ones too', async () => {
    const store = new HermesStore(
      api((_r, _i, from) => Promise.resolve(slice(from, 5, 5))),
      'res:a',
    );
    store.run();
    await settled(store, 'done');
    store.functions.setFilter('anonymous');
    expect(store.functions.snapshot().shown.count).toBe(1);
    expect(store.functions.current()).toBe(1);
  });

  it('shows the row a search found, once it has arrived, without the filter', async () => {
    const answers: (() => void)[] = [];
    const store = new HermesStore(
      api(
        (_r, _i, from) =>
          new Promise((resolve) => {
            answers.push(() => {
              resolve(slice(from, 2, 2));
            });
          }),
      ),
      'res:a',
    );
    store.functions.setFilter('f0');
    store.show('functions', 2);
    expect(store.snapshot().tab).toBe('functions');
    expect(store.functions.snapshot().filter).toBe('');
    store.run();
    answers[0]?.();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    expect(store.functions.takeShow()).toBe(false); // the third row is in the next slice
    answers[1]?.();
    await settled(store, 'done');
    expect(store.functions.snapshot().current).toBe(2);
    expect(store.functions.takeShow()).toBe(true);
    expect(store.functions.takeShow()).toBe(false);

    // Already there: at once, also the same one again.
    store.show('functions', 2);
    expect(store.functions.takeShow()).toBe(true);
    store.show('strings', 1);
    expect(store.snapshot().tab).toBe('strings');
    expect(store.strings.current()).toBe(1);
  });

  it('leaves the choice to the user who went on before the row arrived', async () => {
    const store = new HermesStore(
      api((_r, _i, from) => Promise.resolve(slice(from, 5, 5))),
      'res:a',
    );
    store.show('strings', 1);
    store.strings.forgetWanted();
    store.run();
    await settled(store, 'done');
    expect(store.strings.takeShow()).toBe(false);
    expect(store.strings.current()).toBe(0);
  });

  it('keeps everything selected when a row still to arrive does', async () => {
    const store = new HermesStore(
      api((_r, _i, from) => Promise.resolve(slice(from, 5, 5))),
      'res:a',
    );
    store.show('strings', 1);
    store.strings.selectAll();
    store.run();
    await settled(store, 'done');
    expect(store.strings.snapshot().all).toBe(true);
    expect(store.strings.takeShow()).toBe(false);
  });

  it('says why it failed, and does not wait for an answer that will not come', async () => {
    const failing = new HermesStore(
      api(() => Promise.reject(new Error('cut short'))),
      'res:a',
    );
    failing.run();
    await settled(failing, 'failed');
    expect(failing.snapshot().error).toContain('cut short');

    const dropped = new HermesStore(
      api(() => Promise.resolve(null)),
      'res:a',
    );
    dropped.run();
    await settled(dropped, 'failed');
    expect(dropped.snapshot().error).toBeNull();
  });

  it('drops the answer of a request it cancelled, and goes on later', async () => {
    let release: (value: HermesContentResult) => void = () => undefined;
    const hermes = vi.fn(
      (_r: number, _i: string, from: number) =>
        new Promise<HermesContentResult>((resolve) => {
          release = () => {
            resolve(slice(from, 5, 5));
          };
        }),
    );
    const cancel = vi.fn(() => Promise.resolve());
    const store = new HermesStore({ hermes, cancel }, 'res:a');
    store.run();
    const late = release;
    store.close();
    expect(cancel).toHaveBeenCalledOnce();
    late(slice(0, 5, 5));
    await Promise.resolve();
    expect(store.strings.rows).toHaveLength(0);
    store.run();
    release(slice(0, 5, 5));
    await settled(store, 'done');
  });

  it('goes on when it is on show again before its pane had gone', async () => {
    const answers: ((value: HermesContentResult | null) => void)[] = [];
    const store = new HermesStore(
      api(() => new Promise((resolve) => answers.push(resolve))),
      'res:a',
    );
    store.resume();
    expect(answers).toHaveLength(0); // never asked for: its pane does
    store.run();
    store.close();
    store.resume();
    store.resume();
    expect(answers).toHaveLength(2);
    answers[0]?.(null);
    answers[1]?.(slice(0, 5, 5));
    await settled(store, 'done');
  });

  it('reads the file again after an answer dropped by opening the APK again', async () => {
    let dropped = true;
    const store = new HermesStore(
      api((_r, _i, from) => Promise.resolve(dropped ? null : slice(from, 5, 5))),
      'res:a',
    );
    store.run();
    await settled(store, 'failed');
    dropped = false;
    store.run();
    await settled(store, 'done');
  });

  it('asks again when the engine is back, if that was why it failed', async () => {
    let why: string | null = ENGINE_STOPPED;
    const hermes = vi.fn((_r: number, _i: string, from: number) =>
      why === null ? Promise.resolve(slice(from, 5, 5)) : Promise.reject(new Error(why)),
    );
    const store = new HermesStore(api(hermes), 'res:a');
    store.run();
    await settled(store, 'failed');
    why = null;
    store.engineBack();
    await settled(store, 'done');

    why = 'cut short';
    const broken = new HermesStore(api(hermes), 'res:b');
    broken.run();
    await settled(broken, 'failed');
    const asked = hermes.mock.calls.length;
    broken.engineBack();
    broken.run();
    expect(hermes).toHaveBeenCalledTimes(asked);
  });

  it('never has the number of a request of the strings table, which would cancel it', async () => {
    const numbers: number[] = [];
    const hermes = new HermesStore(
      api((request, _i, from) => {
        numbers.push(request);
        return Promise.resolve(slice(from, 5, 5));
      }),
      'res:a',
    );
    const strings = new TableStore({
      strings: (request) => {
        numbers.push(request);
        return Promise.resolve(null);
      },
      cancel: () => Promise.resolve(),
    });
    hermes.run();
    strings.run();
    await settled(hermes, 'done');
    expect(new Set(numbers).size).toBe(2);
  });
});
