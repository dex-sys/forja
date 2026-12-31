import { describe, expect, it, vi } from 'vitest';
import type { FridaAnswer, FridaApp, FridaEvent, FridaStatus } from '@shared/frida';
import type { ScriptState } from '@shared/scripts';
import { parseAttachArgs, parseDeviceArgs, parseNamesArgs, parseScriptIdArgs, parseTalkArgs } from './args';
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
    // One after another begins, from the 12, until one is it.
    catch: vi.fn(async (_s: number, _d: string, name: string, close: number | null, signal: AbortSignal, isIt: (pid: number) => Promise<boolean>) => {
      if (name.endsWith(':never')) {
        return new Promise<number>((_, no) => { signal.addEventListener('abort', () => { no(new FridaError('cancelled', '')); }); });
      }
      await did(`catch ${name} ${String(close)}`);
      let pid = 12;
      while (!(await isIt(pid))) pid++;
      return pid;
    }),
    resume: vi.fn(() => did('resume').then(() => false)),
    detach: vi.fn(() => did('detach')),
    load: vi.fn<(s: number, n: number, name: string, source: string) => Promise<number[]>>((_s, n, name) => did(`load ${String(n)} ${name}`).then(() => [])),
    unload: vi.fn<(s: number, n: number) => Promise<number[]>>((_s, n) => did(`unload ${String(n)}`).then(() => [])),
    run: vi.fn<(s: number, n: number, source: string, signal: AbortSignal) => Promise<FridaAnswer>>((_s, n, source) =>
      did(`run ${String(n)} ${source}`).then(() => ({ kind: 'number', text: '7', cut: false })),
    ),
    call: vi.fn((_s: number, n: number, name: string, args: readonly unknown[]) =>
      did(`call ${String(n)} ${name} ${JSON.stringify(args)}`).then(() => ({ kind: 'string', text: '"ok"', cut: true })),
    ),
    functions: vi.fn((_s: number, n: number) => (n === 1 ? Promise.resolve(['check']) : Promise.reject(new Error('gone')))),
    names: vi.fn((_s: number, _n: number, path: readonly string[], start: string) =>
      Promise.resolve(path.length > 0 ? [`${start}x`] : [`${start}Z`]),
    ),
    post: vi.fn((_s: number, n: number, message: unknown) => did(`post ${String(n)} ${JSON.stringify(message)}`)),
  };
  const state = { scripts: scripts as ScriptState[] | null, server: false };
  const leaves = vi.fn<(device: string) => Promise<boolean>>(() => Promise.resolve(false));
  const uidOf = vi.fn<(device: string, app: string, pid: number) => Promise<number | null>>(() => Promise.resolve(10_100));
  const uidAt = vi.fn<(device: string, pid: number) => Promise<number | null>>(() => Promise.resolve(10_100));
  const live = new LiveSession({
    bridge,
    apps: () => Promise.resolve(apps),
    scripts: () => Promise.resolve(state.scripts),
    script: (_project, id) => Promise.resolve(state.scripts?.find((s) => s.id === id) ?? null),
    leaves,
    hasServer: () => state.server,
    uidOf,
    uidAt,
  });
  return {
    live, bridge, order, state, apps, leaves, uidOf, uidAt,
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

  it('waits for a process of the app, that nobody can open, and is in it before it does anything', async () => {
    const other = (id: string, pid: number): FridaApp => ({ id, name: id, pid, of: APP });
    const t = setUp([script('a')], [other(`${APP}:x`, 0), other(`${APP}:y`, 7), other(`${APP}:never`, 0)]);
    const go = (name: string, how: 'attach' | 'open' | 'any') => t.live.attach(1, 'D', `${APP}:${name}`, how);
    await go('x', 'any');
    expect(t.order).toEqual([`catch ${APP}:x null`, 'load 1 a.js', 'resume']);
    expect(t.said()).toEqual([
      `Waiting for ${APP}:x to begin: open on the device what runs in it.`,
      `Attached to ${APP}:x (12)`,
      'Loaded a.js',
    ]);
    await t.live.detach();
    t.order.length = 0;
    // One that is running: as it is, or closed first.
    await go('y', 'any');
    await t.live.detach();
    await go('y', 'open');
    await t.live.detach();
    expect(t.order.filter((o) => /^(attach|catch)/.test(o))).toEqual(['attach', `catch ${APP}:y 7`]);
    // Until it is given up.
    const waiting = go('never', 'open');
    await vi.waitFor(() => { expect(t.live.live.session).toMatchObject({ state: 'joining', waiting: true }); });
    await t.live.detach();
    await waiting;
    expect(t.live.live.session).toEqual({ state: 'none' });
  });

  it('puts nothing in a process of another app that is called the same, and goes on waiting', async () => {
    const t = setUp([script('a')], [{ id: APP, name: 'App', pid: 7 }, { id: 'x.y', name: 'x.y', pid: 8, of: APP }]);
    // Of another app, of this one for another user, one that ended, and an isolated one of who knows whom.
    t.uidAt.mockResolvedValueOnce(10_999).mockResolvedValueOnce(1_010_100).mockResolvedValueOnce(null).mockResolvedValueOnce(99_001);
    await t.live.attach(1, 'D', 'x.y', 'open');
    expect(t.uidOf).toHaveBeenCalledWith('D', APP, 7);
    expect(t.order).toEqual(['catch x.y 8', 'load 1 a.js', 'resume']);
    expect(t.said()).toEqual([
      'Waiting for x.y to begin: open on the device what runs in it.',
      `One called x.y began that is not of ${APP}: nothing was put in it. Still waiting.`,
      'Attached to x.y (16)',
      'Loaded a.js',
    ]);
  });

  it('knows an isolated process of the app, which has a user of its own', async () => {
    const t = setUp([], [{ id: `${APP}:x`, name: '', pid: 0, of: APP }]);
    // For another user of the device, and for this one.
    t.uidAt.mockResolvedValueOnce(1_099_001).mockResolvedValueOnce(99_001);
    await t.live.attach(1, 'D', `${APP}:x`, 'open');
    expect(t.live.live.session).toMatchObject({ state: 'attached', pid: 13 });
  });

  it('asks again whose a process is, and fails if nobody says it: it does not go on in silence', async () => {
    const t = setUp([], [{ id: `${APP}:x`, name: '', pid: 0, of: APP }]);
    t.uidAt.mockRejectedValueOnce(new Error('adb'));
    await t.live.attach(1, 'D', `${APP}:x`, 'open');
    expect(t.live.live.session).toMatchObject({ state: 'attached', pid: 12 });
    await t.live.detach();
    t.uidAt.mockRejectedValue(new Error('adb'));
    await t.live.attach(1, 'D', `${APP}:x`, 'open');
    expect(t.live.live.session).toMatchObject({ state: 'failed', message: 'adb' });
  });

  it('does not wait for a process if nobody says which app is which', async () => {
    const t = setUp([script('a')], [{ id: 'x.y', name: 'x.y', pid: 0, of: APP }]);
    t.uidOf.mockResolvedValueOnce(null);
    await t.live.attach(1, 'D', 'x.y', 'open');
    expect(t.uidOf).toHaveBeenCalledWith('D', APP, 0);
    expect(t.order).toEqual([]);
    expect(t.live.live.session).toMatchObject({ state: 'failed' });
  });

  it('gives up waiting only once nothing is stopped in the device', async () => {
    const t = setUp([], [{ id: `${APP}:never`, name: '', pid: 0, of: APP }]);
    const waiting = t.live.attach(1, 'D', `${APP}:never`, 'open');
    await vi.waitFor(() => { expect(t.bridge.catch).toHaveBeenCalled(); });
    let closed: () => void = () => undefined;
    t.bridge.detach.mockImplementationOnce(() => new Promise((done) => { closed = () => { done(undefined); }; }));
    let over = false;
    const left = t.live.detach().then(() => { over = true; });
    await waiting;
    expect(over).toBe(false);
    // Nor does another begin: what the first one closes is of the whole device.
    t.apps[0] = { id: `${APP}:x`, name: '', pid: 0, of: APP };
    const next = t.live.attach(1, 'D', `${APP}:x`, 'open');
    await new Promise((done) => { setTimeout(done, 20); });
    expect(t.order).toEqual([]);
    closed();
    await left;
    await next;
    expect(t.live.live.session).toMatchObject({ state: 'attached' });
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
    ['flooded', null, 'flooded'],
    ['who knows', null, 'unknown'],
  ])('says why it ended: %s', async (reason, crash, why) => {
    const t = setUp([script('a')]);
    await t.attach();
    t.say({ kind: 'detached', session: 1, reason, crash });
    await vi.waitFor(() => {
      expect(t.live.live).toEqual({ session: { state: 'ended', device: 'D', app: APP, why }, loaded: [] });
    });
    if (crash) expect(t.said()).toContain(`The device says:\n${crash}`);
    // And again is one more session.
    await t.attach('any');
    expect(t.live.live.session.state).toBe('attached');
  });

  it('does not put an old version over what the user loaded while the first ones went in', async () => {
    const t = setUp([script('a'), script('b'), script('c')]);
    const { promise, resolve } = Promise.withResolvers<number[]>();
    t.bridge.load.mockReturnValueOnce(promise);
    const attached = t.attach();
    await vi.waitFor(() => {
      expect(t.bridge.load).toHaveBeenCalledTimes(1);
    });
    t.state.scripts = [script('a'), script('b', { text: '// new b' }), script('c', { enabled: false })];
    await t.live.load(1, 'b');
    resolve([]);
    await attached;
    expect(t.bridge.load.mock.calls.map((c) => c[3])).toEqual(['// a', '// new b']);
  });

  it('does not put back what the user took out while the first ones went in', async () => {
    const t = setUp([script('a'), script('b')]);
    const { promise, resolve } = Promise.withResolvers<number[]>();
    t.bridge.load.mockReturnValueOnce(promise);
    const attached = t.attach();
    await vi.waitFor(() => {
      expect(t.bridge.load).toHaveBeenCalledTimes(1);
    });
    await t.live.load(1, 'b');
    await t.live.unload('b');
    resolve([]);
    await attached;
    expect(t.loaded()).toEqual(['a']);
  });

  it('does not wait to see why where there is a server, that says it right', async () => {
    const t = setUp();
    t.state.server = true;
    await t.attach();
    t.say({ kind: 'detached', session: 1, reason: 'process-terminated', crash: null });
    expect(t.live.live.session).toMatchObject({ state: 'ended', why: 'closed' });
    expect(t.leaves).not.toHaveBeenCalled();
  });

  it('puts in the last of two asked for at once', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    const first = t.live.load(1, 'a');
    const second = t.live.load(1, 'a');
    t.state.scripts = [script('a', { text: '// last' })];
    await Promise.all([first, second]);
    await vi.waitFor(() => {
      expect(t.bridge.load.mock.lastCall?.[3]).toBe('// last');
    });
    expect(t.bridge.load).toHaveBeenCalledTimes(3);
  });

  it('says that the device went away when Frida says that the app was closed (#232)', async () => {
    const t = setUp([script('a')]);
    await t.attach();
    t.live.take();
    const { promise, resolve } = Promise.withResolvers<boolean>();
    t.leaves.mockReturnValueOnce(promise);
    t.say({ kind: 'detached', session: 1, reason: 'process-terminated', crash: null });
    // Nothing is asked of an app where Frida is not any more, and nothing is said until it is known.
    await t.live.load(1, 'a');
    expect(await t.live.talk({ kind: 'run', script: null, source: '1' })).toEqual({
      refused: 'The session has ended.',
    });
    expect(t.bridge.run).not.toHaveBeenCalled();
    expect(t.said()).toEqual([]);
    resolve(true);
    await vi.waitFor(() => {
      expect(t.live.live.session).toMatchObject({ state: 'ended', why: 'unplugged' });
    });
    expect(t.leaves).toHaveBeenCalledWith('D');
    expect(t.said()).toEqual(['The device is not connected any more. The session has ended.']);
  });

  it('says nothing of a session that was left while it was seen why it ended', async () => {
    const t = setUp();
    await t.attach();
    const { promise, resolve } = Promise.withResolvers<boolean>();
    t.leaves.mockReturnValueOnce(promise);
    t.say({ kind: 'detached', session: 1, reason: 'process-terminated', crash: null });
    await t.live.detach();
    await t.attach();
    resolve(true);
    await promise;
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

describe('the terminal', () => {
  const lines = (t: ReturnType<typeof setUp>) =>
    t.live.take().lines.map(({ level, script: from, text }) => `${from?.file ?? '-'} ${level} ${text}`);
  async function inApp(...scripts: ScriptState[]) {
    const t = setUp(scripts);
    await t.attach();
    t.order.length = 0;
    t.live.take();
    return t;
  }

  it('runs what is written where it is said, and says both', async () => {
    const t = await inApp(script('a'));
    expect(await t.live.talk({ kind: 'run', script: null, source: '3 + 4' })).toBeNull();
    await t.live.talk({ kind: 'run', script: 'a', source: 'x' });
    await t.live.talk({ kind: 'call', script: 'a', name: 'check', args: ' "alice", [1] ' });
    await t.live.talk({ kind: 'post', script: 'a', message: '{"type":"go"}' });
    expect(t.order).toEqual(['run 0 3 + 4', 'run 1 x', 'call 1 check ["alice",[1]]', 'post 1 {"type":"go"}']);
    expect(lines(t)).toEqual([
      '- input 3 + 4', '- value 7',
      'a.js input x', 'a.js value 7',
      'a.js input check("alice", [1])', 'a.js value "ok"…',
      'a.js input post({"type":"go"})',
    ]);
  });

  it('asks for nothing that cannot be asked', async () => {
    const t = setUp([script('a')]);
    expect(await t.live.talk({ kind: 'run', script: null, source: '1' })).toBeNull();
    expect(await t.live.functions()).toEqual([]);
    expect(await t.live.names(null, 'P')).toEqual([]);
    await t.attach();
    t.order.length = 0;
    t.live.take();
    expect(await t.live.talk({ kind: 'call', script: 'a', name: 'f', args: 'alice' })).toHaveProperty('refused');
    expect(await t.live.talk({ kind: 'call', script: 'a', name: 'f', args: '1],[2' })).toHaveProperty('refused');
    expect(await t.live.talk({ kind: 'post', script: 'a', message: '{type: 1}' })).toHaveProperty('refused');
    expect(await t.live.talk({ kind: 'run', script: 'b', source: '1' })).toHaveProperty('refused');
    expect(t.order).toEqual([]);
    expect(lines(t)).toEqual([]);
  });

  it('waits for as long as it takes, one thing at a time, until it is given up', async () => {
    const t = await inApp(script('a'));
    t.bridge.run.mockImplementationOnce(
      (_s, _n, _source, signal) =>
        new Promise((_done, reject) => {
          signal.addEventListener('abort', () => { reject(new FridaError('cancelled', 'Cancelled.')); });
        }),
    );
    const asked = t.live.talk({ kind: 'run', script: null, source: 'slow' });
    await t.live.talk({ kind: 'run', script: null, source: 'other' });
    t.live.giveUp();
    await asked;
    expect(lines(t)).toEqual(['- input slow', '- note Stopped waiting for the answer.']);
    await t.live.talk({ kind: 'run', script: null, source: 'next' });
    expect(t.order).toEqual(['run 0 next']);
  });

  it('says what the app says went wrong, and what Frida does', async () => {
    const t = await inApp(script('a'));
    t.bridge.run.mockResolvedValueOnce({ kind: 'error', text: 'TypeError: not a function', cut: false });
    await t.live.talk({ kind: 'run', script: null, source: 'f()' });
    t.bridge.run.mockRejectedValueOnce(new FridaError('invalid-operation', 'script has been destroyed'));
    await t.live.talk({ kind: 'run', script: 'a', source: 'g()' });
    expect(lines(t)).toEqual([
      '- input f()', '- error TypeError: not a function', 'a.js input g()', 'a.js error script has been destroyed',
    ]);
    t.say({ kind: 'interrupted', session: 1, script: 0 });
    t.say(log(1, 'from the terminal', 0));
    expect(lines(t)).toEqual(['- warning The terminal did not answer, and was interrupted.', '- info from the terminal']);
  });

  it('forgets the answer of a session that has ended', async () => {
    const t = await inApp(script('a'));
    const { promise, resolve } = Promise.withResolvers<FridaAnswer>();
    t.bridge.run.mockReturnValueOnce(promise);
    const asked = t.live.talk({ kind: 'run', script: null, source: 'late' });
    await t.live.detach();
    t.live.take();
    resolve({ kind: 'number', text: '1', cut: false });
    await asked;
    expect(lines(t)).toEqual([]);
  });

  it.each(['detach', 'close', 'end'] as const)('gives up what is asked when the session is over: %s', async (how) => {
    const t = await inApp(script('a'));
    let given: AbortSignal | undefined;
    t.bridge.run.mockImplementationOnce((_s, _n, _source, signal) => {
      given = signal;
      return new Promise(() => undefined);
    });
    void t.live.talk({ kind: 'run', script: null, source: 'while (true) {}' });
    if (how === 'detach') void t.live.detach();
    else if (how === 'close') t.live.close();
    else t.say({ kind: 'detached', session: 1, reason: 'process-terminated', crash: null });
    expect(given?.aborted).toBe(true);
  });

  it('gives the functions of each script, and the names to go on', async () => {
    const t = await inApp(script('a', { text: 'const Pin = 1;\nfunction Print() {\n  const Pinned = 1;\n}' }), script('b'));
    expect(await t.live.functions()).toEqual([{ script: 'a', names: ['check'] }, { script: 'b', names: null }]);
    expect(await t.live.names('a', 'f(P')).toEqual(['PZ', 'Pin', 'Print']);
    expect(await t.live.names(null, 'P')).toEqual(['PZ']);
    expect(await t.live.names('a', 'x = Process.enumerateM')).toEqual(['enumerateMx']);
    expect(t.bridge.names).toHaveBeenLastCalledWith(1, 1, ['Process'], 'enumerateM', expect.anything());
    expect(await t.live.names('a', 'f().')).toEqual([]);
    // What the terminal declares, until the script begins again.
    await t.live.talk({ kind: 'run', script: 'a', source: 'let Pocket = 1' });
    expect(await t.live.names('a', 'Po')).toEqual(['PoZ', 'Pocket']);
    await t.live.load(1, 'a');
    expect(await t.live.names('a', 'Po')).toEqual(['PoZ']);
  });

  it('takes from the window only what it may ask', () => {
    const run = { kind: 'run', script: null, source: '1' };
    expect(parseTalkArgs([{ ...run, more: 1 }])).toEqual([run]);
    // As long as those a project may have.
    const longId = 'x'.repeat(4_096);
    expect(parseTalkArgs([{ ...run, script: longId }])).toEqual([{ ...run, script: longId }]);
    expect(parseScriptIdArgs([longId])).toEqual([longId]);
    for (const args of [[], [1], [''], ['a', 'b']]) expect(() => parseScriptIdArgs(args)).toThrow();
    expect(parseTalkArgs([{ kind: 'call', script: 'a', name: 'f', args: '' }])).toHaveLength(1);
    expect(parseTalkArgs([{ kind: 'post', script: null, message: '1' }])).toHaveLength(1);
    expect(parseNamesArgs([null, 'P'])).toEqual([null, 'P']);
    const long = 'x'.repeat(200_001);
    for (const args of [
      [], [null], [run, 1], [{ ...run, source: long }], [{ ...run, script: 1 }], [{ ...run, kind: 'eval' }],
      [{ kind: 'call', script: null, name: 'f', args: '' }], [{ kind: 'call', script: 'a', name: '', args: '' }],
    ]) {
      expect(() => parseTalkArgs(args)).toThrow();
    }
    for (const args of [[], [null], [1, ''], [null, long]]) expect(() => parseNamesArgs(args)).toThrow();
  });
});
