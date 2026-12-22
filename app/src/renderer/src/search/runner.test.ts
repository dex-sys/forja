import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, fakeApi, group, hit } from './fake-api';
import { DEFAULT_OPTIONS, type SearchScopes } from './options';
import { PUBLISH_MS, runSearch, type RunState } from './runner';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(PUBLISH_MS);

async function start(scopes: Partial<SearchScopes> = {}) {
  const fake = fakeApi();
  const states: RunState[] = [];
  const run = runSearch(
    fake.api,
    'key',
    { ...DEFAULT_OPTIONS, scopes: { ...DEFAULT_OPTIONS.scopes, ...scopes } },
    (s) => states.push(s),
  );
  await flush();
  const last = () => {
    const state = states.at(-1);
    if (!state) throw new Error('Nothing published');
    return state;
  };
  return { ...fake, run, states, last };
}

describe('runSearch', () => {
  it('searches names first, then resources and four ranges of code at once', async () => {
    const { names, texts, last } = await start();
    expect(texts).toHaveLength(0);
    names[0]?.resolve({ hits: [hit('Key')], more: true });
    await flush();
    expect(last().names).toMatchObject({ more: true, pending: false });
    expect(texts.map((t) => [t.scope, t.from, t.to])).toEqual([
      ['resources', 0, 256],
      ['code', 0, 256],
      ['code', 256, 512],
      ['code', 512, 768],
      ['code', 768, 1024],
    ]);
  });

  it('asks again from next until its range is done, then takes another', async () => {
    const { texts, last } = await start({ names: false, resources: false });
    texts[0]?.resolve(answer(10, 1100, [group(3)]));
    await flush();
    expect(texts[4]).toMatchObject({ from: 10, to: 256 });
    texts[4]?.resolve(answer(256, 1100, [group(1)]));
    await flush();
    expect(texts[5]).toMatchObject({ from: 1024, to: 1280 });
    expect(last().code).toMatchObject({ done: 256, total: 1100 });
    expect(last().code?.groups.map((g) => g.index)).toEqual([1, 3]);
  });

  it('is done when every range is, ranges past the end included', async () => {
    const { texts, last } = await start({ names: false, resources: false });
    for (const [i, call] of texts.entries()) {
      // Ranges past the total answer empty, with next at the total.
      call.resolve(answer(Math.min(call.to, 300), 300, [], i === 0 ? 2 : 0));
    }
    await flush();
    expect(texts).toHaveLength(4);
    expect(last()).toMatchObject({ phase: 'done', failed: 2, code: { done: 300, total: 300 } });
  });

  it('publishes at most every PUBLISH_MS while results come', async () => {
    const { texts, states } = await start({ names: false, resources: false });
    const before = states.length;
    for (const call of texts.slice(0, 3)) call.resolve(answer(call.to, 5000, [group(call.from)]));
    await vi.advanceTimersByTimeAsync(0);
    expect(states.length).toBeLessThanOrEqual(before + 1);
    await flush();
    expect(states.length).toBeLessThanOrEqual(before + 2);
    expect(states.at(-1)?.code?.groups).toHaveLength(3);
  });

  it('stop keeps what was found and ignores what comes after', async () => {
    const { texts, run, count, last } = await start({ names: false, resources: false });
    texts[0]?.resolve(answer(256, 5000, [group(1)]));
    await flush();
    run.stop();
    texts[1]?.resolve(answer(512, 5000, [group(2)]));
    await flush();
    expect(count.stopped).toBe(1);
    expect(last()).toMatchObject({ phase: 'stopped' });
    expect(last().code?.groups).toHaveLength(1);
  });

  it('ends by itself at 10,000 places', async () => {
    const { texts, count, last } = await start({ names: false, resources: false });
    const many = Array.from({ length: 100 }, (_, i) => group(i, 100));
    texts[0]?.resolve(answer(256, 5000, many));
    await flush();
    expect(last().phase).toBe('capped');
    expect(count.stopped).toBe(1);
  });

  it('a failed request ends the search and stops the rest', async () => {
    const { texts, count, last } = await start({ names: false });
    texts[0]?.reject(new Error("Error invoking remote method 'code:search-text': Error: gone"));
    await flush();
    expect(last()).toMatchObject({ phase: 'failed', error: 'gone', invalid: null });
    expect(count.stopped).toBe(1);
  });

  it('tells a bad regex from other failures', async () => {
    const { names, texts, last } = await start();
    names[0]?.reject(new Error('X: ResponseError: Not a valid regular expression: Unclosed group'));
    await flush();
    expect(last().invalid).toBe('Not a valid regular expression: Unclosed group');
    expect(texts).toHaveLength(0);
  });

  it('is stopped when the main process has replaced it', async () => {
    const { names, last } = await start();
    names[0]?.resolve(null);
    await flush();
    expect(last().phase).toBe('stopped');
  });
});
