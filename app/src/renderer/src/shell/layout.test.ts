import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, LAYOUT_KEY, loadLayout, parseLayout, saveLayout, SIDEBAR } from './layout';

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('window layout', () => {
  it('reads back what it saved', () => {
    const store = memoryStore();
    saveLayout(store, { sidebar: 333 });
    expect(loadLayout(store)).toEqual({ sidebar: 333 });
  });

  it('starts from the defaults when nothing was saved', () => {
    expect(loadLayout(memoryStore())).toEqual(DEFAULT_LAYOUT);
  });

  it('keeps saved sizes within the limits', () => {
    expect(parseLayout('{"sidebar": 20}')).toEqual({ sidebar: SIDEBAR.min });
    expect(parseLayout('{"sidebar": 99999}')).toEqual({ sidebar: SIDEBAR.max });
    expect(parseLayout('{"sidebar": 300.6}')).toEqual({ sidebar: 301 });
  });

  it('ignores damaged or foreign values', () => {
    for (const raw of ['', 'not json', 'null', '42', '[]', '{}', '{"sidebar":"wide"}',
      '{"sidebar":null}', '{"sidebar":1e999}']) {
      expect(parseLayout(raw), raw).toEqual(DEFAULT_LAYOUT);
    }
  });

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadLayout(broken)).toEqual(DEFAULT_LAYOUT);
    expect(() => {
      saveLayout(broken, { sidebar: 300 });
    }).not.toThrow();
  });

  it('stores under a versioned key', () => {
    const store = memoryStore();
    saveLayout(store, { sidebar: 300 });
    expect([...store.data.keys()]).toEqual([LAYOUT_KEY]);
  });
});
