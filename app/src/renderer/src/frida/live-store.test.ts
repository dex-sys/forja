import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsoleBatch, ConsoleLine, FridaApps, FridaLive } from '@shared/frida';
import { LiveStore, OUTPUT_EVERY_MS, type LiveApi } from './live-store';
import type { ScriptsStore } from './scripts-store';

const line = (text: string): ConsoleLine => ({
  at: 0, level: 'info', script: null, text, more: 0, line: null, column: null,
});
const batch = (text: string, more = false): ConsoleBatch => ({ lines: [line(text)], lost: 0, more });
const ATTACHED: FridaLive = { session: { state: 'attached', device: 'D', app: 'a.b', pid: 1 }, loaded: [] };

function setUp() {
  let onLive: (live: FridaLive) => void = () => undefined;
  let onOutput: () => void = () => undefined;
  const api = {
    apps: vi.fn<LiveApi['apps']>(() => Promise.resolve({ apps: [], own: null })),
    live: vi.fn(() => Promise.resolve(ATTACHED)),
    attach: vi.fn(() => Promise.resolve()),
    detach: vi.fn(() => Promise.resolve()),
    load: vi.fn(() => Promise.resolve()),
    unload: vi.fn(() => Promise.resolve()),
    output: vi.fn<LiveApi['output']>(() => Promise.resolve(batch('x'))),
    clear: vi.fn(() => Promise.resolve()),
    save: vi.fn(() => Promise.reject(new Error('full'))),
    showSaved: vi.fn(() => Promise.resolve()),
    talk: vi.fn(() => Promise.resolve(null)),
    giveUp: vi.fn(() => Promise.resolve()),
    functions: vi.fn(() => Promise.resolve([])),
    names: vi.fn(() => Promise.resolve([])),
    onLive: (l: typeof onLive) => ((onLive = l), () => undefined),
    onOutput: (l: typeof onOutput) => ((onOutput = l), () => undefined),
  } satisfies LiveApi;
  const store = new LiveStore(api);
  store.run();
  return {
    store, api,
    live: (live: FridaLive) => { onLive(live); },
    output: () => { onOutput(); },
    said: () => store.console.doc.toString().split('\n').map((l) => l.slice(10)),
  };
}
const writeAll = vi.fn(() => Promise.resolve());
const scripts = (item: object) =>
  ({ session: 3, write: () => Promise.resolve(), writeAll, item: () => item }) as unknown as ScriptsStore;

describe('LiveStore', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('takes the output by turns, while there is more', async () => {
    const t = setUp();
    t.api.output.mockResolvedValueOnce(batch('one', true)).mockResolvedValueOnce(batch('two'));
    t.output();
    t.output();
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS);
    expect(t.said()).toEqual(['one']);
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS * 5);
    expect(t.said()).toEqual(['one', 'two']);
    expect(t.api.output).toHaveBeenCalledTimes(2);
  });

  it('comes back for what is ready while a batch is on its way', async () => {
    const t = setUp();
    let give: (b: ConsoleBatch) => void = () => undefined;
    t.api.output.mockImplementationOnce(() => new Promise((done) => (give = done)));
    t.output();
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS);
    t.output(); // main says it once, and waits for the window
    give(batch('one'));
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS);
    expect(t.said()).toEqual(['one', 'x']);
  });

  it('leaves out what was on its way when it was cleared, or closed', async () => {
    const t = setUp();
    let give: (b: ConsoleBatch) => void = () => undefined;
    t.api.output.mockImplementationOnce(() => new Promise((done) => (give = done)));
    t.output();
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS);
    t.store.clear();
    give(batch('old'));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.said()).toEqual(['']);
    t.output();
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS);
    expect(t.said()).toEqual(['x']);
    t.output();
    t.store.close();
    await vi.advanceTimersByTimeAsync(OUTPUT_EVERY_MS * 3);
    expect(t.api.output).toHaveBeenCalledTimes(2);
    expect(t.store.console.snapshot().total).toBe(0);
  });

  it('knows the apps of the device on screen, the last that were asked for', async () => {
    const t = setUp();
    let first: (a: FridaApps) => void = () => undefined;
    t.api.apps.mockImplementationOnce(() => new Promise((done) => (first = done)));
    t.store.appsFor('A');
    t.store.appsFor('A');
    expect(t.api.apps).toHaveBeenCalledTimes(1);
    t.api.apps.mockResolvedValue({ apps: [{ id: 'b.b', name: '', pid: 0 }], own: 'b.b' });
    t.store.appsFor('B');
    await vi.advanceTimersByTimeAsync(0);
    first({ apps: [], own: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.store.snapshot()).toMatchObject({ apps: [{ id: 'b.b' }], own: 'b.b' });
    t.live(ATTACHED); // it changes which are running
    expect(t.api.apps).toHaveBeenCalledTimes(3);
    t.live({ ...ATTACHED, loaded: [{ id: '1', stamp: { mtimeMs: 1, size: 1 }, busy: true }] });
    expect(t.api.apps).toHaveBeenCalledTimes(3);
    // Another Frida there, or the user looked again.
    t.store.appsFor('B', 'server');
    t.store.appsFor('B', 'server');
    expect(t.api.apps).toHaveBeenCalledTimes(4);
    t.store.appsFor('B', 'server', true);
    expect(t.api.apps).toHaveBeenCalledTimes(5);
    t.store.appsFor(null);
    expect(t.store.snapshot().apps).toEqual([]);
  });

  it('writes what is typed first, and loads nothing that could not be written', async () => {
    const t = setUp();
    const good = scripts({ draft: null, conflict: false });
    await t.store.load(good, '1');
    expect(t.api.load).not.toHaveBeenCalled(); // in no app
    t.live(ATTACHED);
    await t.store.load(good, '1');
    expect(t.api.load).toHaveBeenCalledWith(3, '1');
    for (const item of [{ draft: 'typed', conflict: false }, { draft: null, conflict: true }]) {
      await t.store.load(scripts(item), '1');
    }
    expect(t.api.load).toHaveBeenCalledTimes(1);
    await t.store.attach(good, 'D', 'a.b', 'any');
    expect(writeAll).toHaveBeenCalled();
    expect(t.api.attach).toHaveBeenCalledWith(3, 'D', 'a.b', 'any');
  });

  it('says why it was not saved', async () => {
    const t = setUp();
    await t.store.save(scripts({}));
    expect(t.store.snapshot().saved).toEqual({ failed: 'full' });
  });
});
