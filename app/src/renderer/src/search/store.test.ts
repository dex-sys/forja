import { ENGINE_STOPPED } from '@shared/project';
import { describe, expect, it, vi } from 'vitest';
import { answer, fakeApi, group } from './fake-api';
import { SearchStore } from './store';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const fake = fakeApi();
  const store = new SearchStore(fake.api);
  return { ...fake, store };
}

describe('SearchStore', () => {
  it('does not search as the query is typed, nor a blank one', () => {
    const { store, count } = setup();
    store.setQuery('  ');
    store.run();
    store.setQuery('key');
    store.toggle('matchCase');
    expect(count.started).toBe(0);
  });

  it('after a search, a change of options searches again, replacing it', async () => {
    const { store, count } = setup();
    store.setQuery('key');
    store.run();
    store.toggle('regex');
    await tick();
    expect(count).toEqual({ started: 2, stopped: 1 });
    expect(store.snapshot().run?.phase).toBe('running');
  });

  it('says a search of the code is the first until one finishes', async () => {
    const { store, names, texts } = setup();
    store.setQuery('key');
    store.run();
    expect(store.snapshot().firstCode).toBe(true);
    await tick();
    names[0]?.resolve({ hits: [], more: false });
    await tick();
    for (const t of texts) t.resolve(answer(Math.min(t.to, 1), 1));
    await vi.waitFor(() => {
      expect(store.snapshot().run?.phase).toBe('done');
    });
    store.run();
    expect(store.snapshot().firstCode).toBe(false);
  });

  it('opened again with an engine that runs, forgets that the last one stopped it and keeps the query', async () => {
    const t = setup();
    t.store.setQuery('password');
    t.store.run();
    await tick();
    t.names[0]?.reject(new Error(ENGINE_STOPPED));
    await vi.waitFor(() => {
      expect(t.store.snapshot().run?.error).toBe(ENGINE_STOPPED);
    });
    t.store.stop();
    t.store.reopened();
    expect(t.store.snapshot()).toMatchObject({ run: null, query: 'password' });
    expect(t.count.started).toBe(1);
  });

  describe('when the engine is back', () => {
    const lost = async () => {
      const t = setup();
      t.store.setQuery('password');
      t.store.run();
      await tick();
      t.names[0]?.reject(new Error(ENGINE_STOPPED));
      await vi.waitFor(() => {
        expect(t.store.snapshot().run?.error).toBe(ENGINE_STOPPED);
      });
      return t;
    };

    it('runs again the search it took with it', async () => {
      const { store, count } = await lost();
      store.engineBack();
      expect(count.started).toBe(2);
    });

    it('does not search for what is being typed instead', async () => {
      const { store, count } = await lost();
      store.setQuery('to');
      store.engineBack();
      expect(count.started).toBe(1);
    });

    it('does not search for a tab that was closed', async () => {
      const { store, count } = await lost();
      store.stop();
      store.engineBack();
      expect(count.started).toBe(1);
    });
  });

  it('a changed query takes back the complaint about the regex', async () => {
    const { store, names } = setup();
    store.setQuery('(');
    store.run();
    await tick();
    names[0]?.reject(new Error('Not a valid regular expression: Unclosed group'));
    await vi.waitFor(() => {
      expect(store.snapshot().run?.invalid).toBeTruthy();
    });
    store.setQuery('()');
    expect(store.snapshot().run).toBeNull();
  });

  it('keeps what the user opened and closed', async () => {
    const { store, texts } = setup();
    store.toggleScope('names');
    store.setQuery('key');
    store.run();
    await tick();
    texts[1]?.resolve(answer(256, 256, [group(1)]));
    await vi.waitFor(() => {
      expect(store.snapshot().expansion.get('code:Lcom/a/C1;')).toBe(true);
    });
    store.setExpanded(new Set(['section:code']));
    expect(store.snapshot().expansion.get('code:Lcom/a/C1;')).toBe(false);
  });

  describe('after a rename (#163)', () => {
    it('says so, and runs the last search with the text typed since left alone', async () => {
      const { store, count, api } = setup();
      const started = vi.spyOn(api, 'searchStart');
      store.renamed(false);
      expect(store.snapshot().oldNames).toBe(false);
      store.setQuery('key');
      store.run();
      await tick();
      store.stop();
      store.setQuery('other');
      store.renamed(false);
      expect(store.snapshot().oldNames).toBe(true);
      store.again();
      await tick();
      expect(count.started).toBe(2);
      expect(started.mock.calls[1]).toEqual(started.mock.calls[0]);
      expect(store.snapshot()).toMatchObject({ query: 'other', oldNames: false });
    });

    it('only if what was searched may have changed', () => {
      const { store } = setup();
      store.setQuery('key');
      store.toggleScope('code');
      store.run();
      // A local is only in the code.
      store.renamed(true);
      expect(store.snapshot().oldNames).toBe(false);
      store.renamed(false);
      expect(store.snapshot().oldNames).toBe(true);
    });
  });
});
