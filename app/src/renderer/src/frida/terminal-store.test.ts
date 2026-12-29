import { describe, expect, it, vi } from 'vitest';
import type { LoadedScript, ScriptFunctions } from '@shared/frida';
import { common, TerminalStore, type TerminalApi } from './terminal-store';

const loaded = (id: string, busy = false): LoadedScript => ({ id, busy, stamp: { mtimeMs: 1, size: 1 } });
const settled = () => new Promise((done) => setTimeout(done, 0));

function setUp(functions: readonly ScriptFunctions[] = []) {
  const state = { functions };
  const api = {
    talk: vi.fn<TerminalApi['talk']>(() => Promise.resolve(null)),
    giveUp: vi.fn(() => Promise.resolve()),
    functions: vi.fn(() => Promise.resolve(state.functions)),
    names: vi.fn(() => Promise.resolve(['a'])),
  } satisfies TerminalApi;
  return { api, state, store: new TerminalStore(api) };
}

describe('TerminalStore', () => {
  it('asks for what is confirmed, one at a time', async () => {
    const { store, api } = setUp();
    store.type('1 + 1');
    expect(api.talk).not.toHaveBeenCalled();
    expect(store.submit('  ')).toBe(false);
    expect(store.submit('1 + 1')).toBe(true);
    expect(store.text).toBe('');
    expect(store.snapshot().waiting).toBe(true);
    expect(store.submit('2')).toBe(false);
    await settled();
    expect(store.snapshot().waiting).toBe(false);
    expect(api.talk.mock.calls).toEqual([[{ kind: 'run', script: null, source: '1 + 1' }]]);
  });

  it('goes through what was run, and comes back to what was being written', async () => {
    const { store, api } = setUp();
    for (const text of ['a', 'b', 'b', 'c']) {
      store.submit(text);
      await settled();
    }
    store.type('half');
    expect([store.move(-1), store.move(-1), store.move(-1), store.move(-1)]).toEqual(['c', 'b', 'a', null]);
    expect(store.text).toBe('a');
    // Putting it on screen is not writing it.
    store.type('a');
    expect([store.move(1), store.move(1), store.move(1), store.move(1)]).toEqual(['b', 'c', 'half', null]);
    store.move(-1);
    store.type('c2');
    expect(store.move(1)).toBeNull();
    expect(store.move(-1)).toBe('c');
    expect(api.talk).toHaveBeenCalledTimes(4);
    // Each thing it does has its own.
    store.setMode('post');
    expect(store.text).toBe('');
    expect(store.move(-1)).toBeNull();
  });

  it('says what is not JSON before asking, and keeps it', async () => {
    const { store, api } = setUp([{ script: 's', names: ['check'] }]);
    store.setMode('post');
    store.type('{type: 1}');
    expect(store.submit('{type: 1}')).toBe(false);
    expect(store.snapshot().refused).toContain('JSON');
    expect(store.text).toBe('{type: 1}');
    store.type('{"type": 1}');
    expect(store.snapshot().refused).toBeNull();
    expect(store.submit('{"type": 1}')).toBe(true);
    await settled();
    store.setMode('call');
    expect(store.submit('')).toBe(false);
    expect(store.snapshot().refused).toContain('function');
    await settled();
    expect(store.submit('alice')).toBe(false);
    expect(store.submit('')).toBe(true);
    expect(api.talk).toHaveBeenLastCalledWith({ kind: 'call', script: 's', name: 'check', args: '' });
    await settled();
    api.talk.mockResolvedValueOnce({ refused: 'gone' });
    store.submit('');
    await settled();
    expect(store.snapshot()).toMatchObject({ refused: 'gone', waiting: false, back: { text: '' } });
    store.setMode('run');
    expect(store.submit('x'.repeat(200_001))).toBe(false);
    expect(store.snapshot().refused).toContain('too long');
    api.talk.mockResolvedValueOnce({ refused: 'gone' });
    store.submit('1 + 1');
    await settled();
    expect(store.snapshot().back).toEqual({ text: '1 + 1' });
    expect(store.snapshot().waiting).toBe(false);
  });

  it('keeps the function that is chosen while it is there', async () => {
    const { store, state } = setUp([{ script: 'a', names: [] }, { script: 'b', names: ['x', 'y'] }]);
    store.setMode('call');
    await settled();
    expect(store.snapshot().chosen).toEqual({ script: 'b', name: 'x' });
    store.choose({ script: 'b', name: 'y' });
    await store.look();
    expect(store.snapshot().chosen).toEqual({ script: 'b', name: 'y' });
    // It is going in again, and does not say what it has.
    state.functions = [{ script: 'a', names: ['z'] }, { script: 'b', names: null }];
    store.follow([loaded('a'), loaded('b', true)]);
    await settled();
    expect(store.snapshot().chosen).toEqual({ script: 'b', name: 'y' });
    // Gone, no other takes its place: nobody chose it.
    state.functions = [{ script: 'a', names: ['z'] }, { script: 'b', names: ['x'] }];
    store.follow([loaded('a'), loaded('b')]);
    await settled();
    expect(store.snapshot().chosen).toBeNull();
    await store.look();
    expect(store.snapshot().chosen).toBeNull();
    expect(store.submit('')).toBe(false);
  });

  it('leaves a script that is not in the app any more', () => {
    const { store } = setUp();
    store.follow([loaded('a')]);
    store.setPlace('a');
    store.follow([loaded('a', true)]);
    expect(store.snapshot().place).toBe('a');
    store.follow([]);
    expect(store.snapshot().place).toBeNull();
    store.type('secret');
    store.forget();
    expect(store.text).toBe('');
  });

  it('waits for nothing of a session that is over', async () => {
    const { store, api } = setUp();
    const { promise, resolve } = Promise.withResolvers<null>();
    api.talk.mockReturnValueOnce(promise);
    store.submit('old');
    store.forget();
    expect(store.snapshot().waiting).toBe(false);
    store.submit('new');
    resolve(null);
    await settled();
    expect(api.talk).toHaveBeenCalledTimes(2);
  });

  it('knows what names begin by', () => {
    expect(common(['enumerateMallocRanges', 'enumerateModules'])).toBe('enumerateM');
    expect(common(['a', 'b'])).toBe('');
    expect(common([])).toBe('');
  });
});
