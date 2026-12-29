import { describe, expect, it, vi } from 'vitest';
import type { FridaApp, FridaEvent, FridaStatus } from '@shared/frida';
import type { ScriptState } from '@shared/scripts';
import { parseAttachArgs, parseDeviceArgs } from './args';
import { FridaError } from './frida-bridge';
import { LiveSession } from './live-session';

const APP = 'com.example.app';
const script = (id: string, change: object = {}): ScriptState => ({
  id,
  file: `${id}.js`,
  enabled: true,
  createdAt: '',
  text: `// ${id}`,
  stamp: { mtimeMs: 1, size: 4 },
  approved: true,
  ...change,
});
const log = (session: number, text: string, number = 1): FridaEvent => ({
  kind: 'message',
  message: { session, script: number, cut: false, kind: 'log', level: 'info', text },
});

function setUp(scripts: ScriptState[] = [], apps: FridaApp[] = [{ id: APP, name: 'App', pid: 7 }]) {
  let onEvent: (event: FridaEvent) => void = () => undefined;
  let onStatus: (status: FridaStatus) => void = () => undefined;
  let last = 0;
  const order: string[] = [];
  const did = (what: string) => {
    order.push(what);
    return Promise.resolve();
  };
  const bridge = {
    onEvent: (l: typeof onEvent) => ((onEvent = l), () => undefined),
    onStatus: (l: typeof onStatus) => ((onStatus = l), () => undefined),
    newSession: () => ++last,
    attach: vi.fn<(session: number, device: string, pid: number, signal?: AbortSignal) => Promise<void>>(() => did('attach')),
    spawn: vi.fn(() => did('spawn').then(() => 9)),
    resume: vi.fn(() => did('resume').then(() => false)),
    detach: vi.fn(() => did('detach')),
    load: vi.fn<(s: number, n: number, name: string, source: string) => Promise<number[]>>((_s, n, name) => did(`load ${String(n)} ${name}`).then(() => [])),
    unload: vi.fn<(s: number, n: number) => Promise<number[]>>((_s, n) => did(`unload ${String(n)}`).then(() => [])),
  };
  const state = { scripts: scripts as ScriptState[] | null };
  const live = new LiveSession({
    bridge,
    apps: () => Promise.resolve(apps),
    scripts: () => Promise.resolve(state.scripts),
  });
  return {
    live, bridge, order, state, apps,
    say: (event: FridaEvent) => { onEvent(event); },
    status: (status: FridaStatus) => { onStatus(status); },
    said: () => live.take().lines.map((l) => l.text),
    attach: (how: 'attach' | 'open' | 'any' = 'attach') => live.attach(1, 'D', APP, how),
    loaded: () => live.live.loaded.map((l) => l.id),
  };
}

describe('LiveSession', () => {
  it('attaches to the app that is running, and loads what is on and has been read', async () => {
    const t = setUp([
      script('a'),
      script('off', { enabled: false }),
      script('new', { approved: false }),
      { id: 'gone', file: 'gone.js', enabled: true, createdAt: '', problem: 'missing' },
      script('b'),
    ]);
    await t.attach();
    expect(t.order).toEqual(['attach', 'load 1 a.js', 'load 2 b.js']);
    expect(t.live.live.session).toEqual({ state: 'attached', device: 'D', app: APP, pid: 7 });
    expect(t.loaded()).toEqual(['a', 'b']);
    expect(t.said()).toEqual([
      `Attached to ${APP} (7)`,
      'Loaded a.js',
      'new.js was not loaded: read it first.',
      'gone.js was not loaded: its file cannot be read.',
      'Loaded b.js',
    ]);
  });

  it('opens an app stopped, and lets it go on with the scripts in it', async () => {
    const t = setUp([script('a')]);
    await t.attach('open');
    expect(t.order).toEqual(['spawn', 'load 1 a.js', 'resume']);
    expect(t.live.live.session).toMatchObject({ state: 'attached', pid: 9 });
  });

  it('attaches again to what is running, or opens it', async () => {
    const t = setUp();
    await t.attach('any');
    await t.live.detach();
    t.apps[0] = { id: APP, name: '', pid: 0 };
    await t.attach('any');
    expect(t.order).toEqual(['attach', 'detach', 'spawn', 'resume']);
  });

  it('never loads what has not been read, asked by hand too', async () => {
    const t = setUp([script('a', { approved: false })]);
    await t.attach();
    await t.live.load(1, 'a');
    t.state.scripts = null;
    await t.live.load(1, 'a');
    expect(t.bridge.load).not.toHaveBeenCalled();
  });

  it('puts a new version in the place of the one before, and takes it out', async () => {
    const t = setUp([script('a'), script('b')]);
    await t.live.load(1, 'a');
    expect(t.bridge.load).not.toHaveBeenCalled(); // in no app
    await t.attach();
    t.state.scripts = [script('a', { text: 'two', stamp: { mtimeMs: 2, size: 3 } })];
    await t.live.load(1, 'a');
    expect(t.bridge.load).toHaveBeenLastCalledWith(1, 1, 'a.js', 'two');
    expect(t.live.live.loaded).toEqual([
      { id: 'a', stamp: { mtimeMs: 2, size: 3 }, busy: false },
      { id: 'b', stamp: { mtimeMs: 1, size: 4 }, busy: false },
    ]);
    await t.live.unload('a');
    await t.live.unload('a');
    expect(t.order.filter((o) => o.startsWith('unload'))).toEqual(['unload 1']);
    expect(t.loaded()).toEqual(['b']);
  });

  it('says where a script is wrong, and which version stays', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    t.live.take();
    t.bridge.load.mockRejectedValueOnce(new FridaError('script', 'unexpected token', 3));
    t.state.scripts = [script('a', { stamp: { mtimeMs: 2, size: 3 } })];
    await t.live.load(1, 'a');
    expect(t.live.take().lines).toMatchObject([
      { level: 'error', script: { id: 'a', file: 'a.js' }, line: 3, text: 'Not loaded: unexpected token (the one before is still loaded)' },
    ]);
    expect(t.live.live.loaded).toEqual([{ id: 'a', stamp: { mtimeMs: 1, size: 4 }, busy: false }]);
    // Anything else: the one before had been taken out already.
    t.bridge.load.mockRejectedValueOnce(new FridaError('timed-out', 'no answer'));
    await t.live.load(1, 'a');
    expect(t.loaded()).toEqual([]);
  });

  it('says what its scripts say, and nothing of another session', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    t.live.take();
    t.say(log(1, 'mine'));
    t.say(log(99, 'of another'));
    t.say(log(1, 'of no script', 50));
    t.say({ kind: 'dropped', count: 1200 });
    t.say({ kind: 'interrupted', session: 1, script: 1 });
    expect(t.live.take().lines.map((l) => [l.script?.file, l.text])).toEqual([
      ['a.js', 'mine'],
      [undefined, 'of no script'],
      [undefined, '1,200 messages were dropped here: they came too fast.'],
      [undefined, 'a.js did not answer, and was interrupted.'],
    ]);
    await t.live.detach();
    t.live.take();
    t.say(log(1, 'late'));
    expect(t.said()).toEqual([]);
  });

  it.each([
    ['process-terminated', null, 'closed'],
    ['process-terminated', 'signal 6', 'crashed'],
    ['device-lost', null, 'unplugged'],
    ['connection-terminated', null, 'server'],
    ['process-replaced', null, 'replaced'],
    ['who knows', null, 'unknown'],
  ])('says why it ended: %s', async (reason, crash, why) => {
    const t = setUp([script('a')]);
    await t.attach();
    t.say({ kind: 'detached', session: 1, reason, crash });
    expect(t.live.live).toEqual({ session: { state: 'ended', device: 'D', app: APP, why }, loaded: [] });
    if (crash) expect(t.said()).toContain(crash);
    // And again is one more session.
    await t.attach('any');
    expect(t.live.live.session.state).toBe('attached');
  });

  it('ends with the Frida of this computer', async () => {
    const t = setUp();
    await t.attach();
    t.status({ state: 'crashed', exitCode: 1, signal: null, stderrTail: [] });
    expect(t.live.live.session).toMatchObject({ state: 'ended', why: 'frida' });
  });

  it('does what was asked of a script while it was busy, once it is not', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    const first = Promise.withResolvers<number[]>();
    t.bridge.load.mockReturnValueOnce(first.promise);
    const loading = t.live.load(1, 'a');
    await vi.waitFor(() => { expect(t.live.live.loaded[0]?.busy).toBe(true); });
    await t.live.load(1, 'a');
    await t.live.load(1, 'a');
    expect(t.bridge.load).toHaveBeenCalledTimes(2);
    first.resolve([]);
    await loading;
    expect(t.bridge.load).toHaveBeenCalledTimes(3);
    expect(t.live.live.loaded).toMatchObject([{ id: 'a', busy: false }]);
  });

  it('leaves in the app none that was deleted while they went in', async () => {
    const t = setUp([script('a'), script('b')]);
    t.bridge.load.mockImplementationOnce(async () => {
      await t.live.remove('a');
      await t.live.remove('b');
      return [];
    });
    await t.attach();
    expect(t.bridge.load).toHaveBeenCalledTimes(1);
    expect(t.order).toEqual(['attach', 'unload 1']);
    expect(t.loaded()).toEqual([]);
    // Put back, it can go in.
    await t.live.load(1, 'b');
    expect(t.loaded()).toEqual(['b']);
  });

  it('says which did not come back, and does not go in before it has left', async () => {
    const t = setUp([script('a'), script('b')]);
    await t.attach();
    t.say({ kind: 'lost', session: 1, script: 2, why: 'no' });
    expect(t.loaded()).toEqual(['a']);
    expect(t.said().at(-1)).toBe('b.js did not go in again: no');
    let left: () => void = () => undefined;
    t.bridge.detach.mockReturnValueOnce(new Promise((done) => (left = done)));
    void t.live.detach();
    const again = t.attach();
    await new Promise((done) => setTimeout(done, 5));
    expect(t.bridge.attach).toHaveBeenCalledTimes(1);
    left();
    await again;
    expect(t.bridge.attach).toHaveBeenCalledTimes(2);
  });

  it('says which others had to start again', async () => {
    const t = setUp([script('a'), script('b')]);
    await t.attach();
    t.bridge.load.mockResolvedValueOnce([2]);
    await t.live.load(1, 'a');
    t.bridge.unload.mockResolvedValueOnce([1]);
    await t.live.unload('b');
    expect(t.live.take().lines.slice(-2).map(({ text }) => text)).toEqual([
      'Reloaded a.js, and started again b.js',
      'Unloaded b.js, and started again a.js',
    ]);
  });

  it('says that the beginning may be missing, if the app could not wait', async () => {
    const t = setUp();
    t.bridge.resume.mockResolvedValueOnce(true);
    await t.attach('open');
    expect(t.live.take().lines.at(-1)).toMatchObject({
      level: 'warning',
      text: expect.stringContaining('its first steps may be missing') as string,
    });
  });

  it('says what to do when Frida does not open it', async () => {
    const t = setUp();
    t.bridge.spawn.mockRejectedValueOnce(new FridaError('timed-out', 'Frida did not answer in 30 s.'));
    await t.attach('open');
    expect(t.live.live.session).toMatchObject({
      state: 'failed',
      message: 'Frida did not open it in time. Open it on the device, and attach to it.',
    });
  });

  it('says why it could not go in', async () => {
    const t = setUp();
    t.bridge.attach.mockRejectedValueOnce(new Error('refused'));
    await t.attach();
    expect(t.live.live.session).toMatchObject({ state: 'failed', message: 'refused' });
    t.apps[0] = { id: APP, name: '', pid: 0 };
    await t.attach();
    expect(t.live.live.session).toMatchObject({ state: 'failed', message: `${APP} is not running.` });
    t.apps.length = 0;
    await t.attach('any');
    expect(t.live.live.session).toMatchObject({ state: 'failed' });
    expect(t.bridge.spawn).not.toHaveBeenCalled();
  });

  it('gives up going in', async () => {
    const t = setUp([script('a')]);
    let signal: AbortSignal | undefined;
    t.bridge.attach.mockImplementationOnce((_s, _d, _p, given) => {
      signal = given;
      return new Promise((_done, fail) => given?.addEventListener('abort', () => { fail(new Error('cancelled')); }));
    });
    const going = t.attach();
    await vi.waitFor(() => { expect(signal).toBeDefined(); });
    void t.attach(); // one at a time
    await t.live.detach();
    await going;
    expect(signal?.aborted).toBe(true);
    expect(t.live.live.session).toEqual({ state: 'none' });
    expect(t.bridge.attach).toHaveBeenCalledTimes(1);
    expect(t.bridge.load).not.toHaveBeenCalled();
    expect(t.said()).toEqual([]);
  });

  it('stops loading when it is left half way', async () => {
    const t = setUp([script('a'), script('b')]);
    t.bridge.load.mockImplementationOnce(() => t.live.detach().then(() => []));
    await t.attach('open');
    expect(t.bridge.load).toHaveBeenCalledTimes(1);
    expect(t.bridge.resume).not.toHaveBeenCalled(); // leaving lets it go on
    expect(t.live.live).toEqual({ session: { state: 'none' }, loaded: [] });
  });

  it('forgets everything when nobody looks', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    t.live.close();
    expect(t.live.live).toEqual({ session: { state: 'none' }, loaded: [] });
    expect(t.live.saved()).toBeNull();
    t.status({ state: 'stopped' });
    expect(t.said()).toEqual([]);
  });
});

describe('what the window may ask', () => {
  it('is checked', () => {
    expect(parseAttachArgs([1, 'D', APP, 'open'])).toEqual([1, 'D', APP, 'open']);
    expect(parseDeviceArgs(['D'])).toEqual(['D']);
    for (const args of [[], [1, 'D', APP], [1, 'D', APP, 'run'], ['1', 'D', APP, 'open'], [1, '', APP, 'open'], [1, 'D', 'x'.repeat(301), 'open'], [1, 'D', APP, 'toString']]) {
      expect(() => parseAttachArgs(args)).toThrow();
    }
    for (const args of [[], [1], [''], ['a', 'b']]) expect(() => parseDeviceArgs(args)).toThrow();
  });
});
