import { ENGINE_STOPPED } from '@shared/project';
import type { ApkSummaryResult } from '@shared/protocol';
import { describe, expect, it } from 'vitest';
import { ROWS_AT_ONCE, SummaryStore, type SummaryApi } from './summary-store';

const SUMMARY: ApkSummaryResult = {
  status: 'ok',
  target: 34,
  odd: false,
  permissions: [],
  components: [],
  processes: [],
  permissionsLeft: 0,
  componentsLeft: 0,
};

/** An engine whose answers are given by hand. */
function engine() {
  const asked: PromiseWithResolvers<ApkSummaryResult | null>[] = [];
  const cancelled: number[] = [];
  const api: SummaryApi = {
    summary: () => {
      const answer = Promise.withResolvers<ApkSummaryResult | null>();
      asked.push(answer);
      return answer.promise;
    },
    cancel: (request) => {
      cancelled.push(request);
      return Promise.resolve();
    },
  };
  return { asked, cancelled, store: new SummaryStore(api) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the summary of the APK', () => {
  it('is asked for once', async () => {
    const { asked, store } = engine();
    store.run();
    store.run();
    expect(store.snapshot().status).toBe('loading');
    asked[0]?.resolve(SUMMARY);
    await settle();
    store.run();
    expect(asked).toHaveLength(1);
    expect(store.snapshot()).toMatchObject({ status: 'done', summary: SUMMARY });
  });

  it('that failed says why, and can be asked for again', async () => {
    const { asked, store } = engine();
    store.run();
    asked[0]?.reject(new Error('broken'));
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: 'broken' });
    // Only the user asks again: the engine did not stop.
    store.engineBack();
    expect(asked).toHaveLength(1);
    store.retry();
    asked[1]?.resolve(SUMMARY);
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'done', error: null });
  });

  it('cancelled by others does not stay as being read', async () => {
    const { asked, store } = engine();
    store.run();
    asked[0]?.resolve(null);
    await settle();
    expect(store.snapshot()).toMatchObject({ status: 'failed', error: null });
  });

  it('is asked for again when the engine is back', async () => {
    const { asked, store } = engine();
    store.run();
    asked[0]?.reject(new Error(ENGINE_STOPPED));
    await settle();
    store.engineBack();
    expect(asked).toHaveLength(2);
  });

  it('of a closed tab is cancelled, its late answer dropped, and asked again on coming back', async () => {
    const { asked, cancelled, store } = engine();
    store.run();
    store.close();
    expect(cancelled).toHaveLength(1);
    store.run();
    asked[0]?.resolve({ ...SUMMARY, target: 1 });
    await settle();
    expect(store.snapshot().status).toBe('loading');
    asked[1]?.resolve(SUMMARY);
    await settle();
    expect(store.snapshot().summary?.target).toBe(34);
    // With nothing under way there is nothing to cancel, and what was read stays.
    store.close();
    expect(cancelled).toHaveLength(1);
    expect(store.snapshot().status).toBe('done');
  });

  it('draws more rows of the list that is asked for', () => {
    const { store } = engine();
    store.more('permissions');
    expect(store.snapshot().drawn).toEqual({
      components: ROWS_AT_ONCE,
      permissions: 2 * ROWS_AT_ONCE,
    });
  });
});
