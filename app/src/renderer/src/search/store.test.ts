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
});
