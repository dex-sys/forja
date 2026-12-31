import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { FridaEvent, FridaStatus } from '@shared/frida';
import { FridaBridge, type FridaBridgeOptions, FridaError } from './frida-bridge';
import { FridaUnavailableError } from './locate';

const FAKE = fileURLToPath(new URL('./__fixtures__/fake-bridge.mjs', import.meta.url));

let bridge: FridaBridge | undefined;
afterEach(async () => {
  await bridge?.stop();
  bridge = undefined;
});

function fake(flags: readonly string[] = [], options: FridaBridgeOptions = {}): FridaBridge {
  bridge = new FridaBridge(
    () => ({ command: process.execPath, args: [FAKE, ...flags], env: process.env }),
    { stopTimeoutMs: 500, ...options },
  );
  return bridge;
}

function next(b: FridaBridge, state: FridaStatus['state']): Promise<FridaStatus> {
  return new Promise((resolve) => {
    const off = b.onStatus((status) => {
      if (status.state !== state) return;
      off();
      resolve(status);
    });
  });
}

const codeOf = (run: Promise<unknown>) =>
  run.then(
    () => 'no error',
    (e: unknown) => (e instanceof FridaError ? e.code : String(e)),
  );

describe('FridaBridge', () => {
  it('starts once, and says which Frida it found', async () => {
    const b = fake();
    const seen: string[] = [];
    b.onStatus((status) => seen.push(status.state));

    const [status] = await Promise.all([b.start(), b.start()]);

    expect(status).toEqual({
      state: 'ready',
      info: { frida: '17.31.1', python: '3.13.5', java: true },
    });
    await b.start();
    expect(seen).toEqual(['starting', 'ready']);
  });

  it.each([
    ['an older Frida', ['--version=16.7.19'], 'old', '16.7.19'],
    ['a version that is not one', ['--version=what'], 'old', 'what'],
    ['a Python without it', ['--no-module'], 'missing', 'No module'],
    ['one that does not load', ['--dies'], 'broken', 'libfrida \\u{1b}[2J is broken'],
    ['no answer', ['--mute'], 'broken', 'did not answer'],
  ])('does not use %s, and says why', async (_what, flags, reason, message) => {
    const b = fake(flags, { startTimeoutMs: 1_500 });
    expect(await b.start()).toEqual({
      state: 'unavailable',
      reason,
      message: expect.stringContaining(message),
    });
    expect(await codeOf(b.devices())).toBe('not-ready');
  });

  it('waits for a process until one is it, and fails if nobody can say which is', async () => {
    const b = fake();
    await b.start();
    const asked: number[] = [];
    const wait = (isIt: (pid: number) => Promise<boolean>) =>
      b.catch(5, 'begins', 'x.y', null, new AbortController().signal, isIt);
    const pid = await wait((of) => {
      asked.push(of);
      return Promise.resolve(of === 4);
    });
    expect(pid).toBe(4);
    expect(asked).toEqual([3, 4]); // and not the one of another session
    await expect(wait(() => Promise.reject(new Error('who knows')))).rejects.toThrow('who knows');
  });

  it('says that Frida is missing, and looks again when asked', async () => {
    let there = false;
    bridge = new FridaBridge(() => {
      if (!there) throw new FridaUnavailableError('missing', 'Frida is not installed.');
      return { command: process.execPath, args: [FAKE], env: process.env };
    });
    expect(await bridge.start()).toMatchObject({ state: 'unavailable', reason: 'missing' });
    there = true;
    expect(await bridge.start()).toMatchObject({ state: 'ready' });
  });

  it('says that the Python found cannot run', async () => {
    bridge = new FridaBridge(() => ({ command: '/nowhere/python3', args: [], env: {} }));
    expect(await bridge.start()).toMatchObject({
      state: 'unavailable',
      reason: 'broken',
      message: expect.stringContaining('ENOENT'),
    });
  });

  it('says when it dies, lets go of who waits, and starts again', async () => {
    const b = fake();
    await b.start();
    const crashed = next(b, 'crashed');
    const waiting = codeOf(b.apps('silent'));

    expect(await codeOf(b.apps('crash'))).toBe('ended');

    expect(await waiting).toBe('ended');
    expect(await crashed).toEqual({
      state: 'crashed',
      exitCode: 139,
      signal: null,
      stderrTail: ['Segmentation fault'],
    });
    expect(await b.restart()).toMatchObject({ state: 'ready' });
  });

  it('is killed when it does not want to end', async () => {
    const b = fake(['--stays']);
    await b.start();
    await b.stop();
    expect(b.status).toEqual({ state: 'stopped' });
  });

  it('can be stopped while it starts', async () => {
    const b = fake(['--mute']);
    const starting = b.start();
    await b.stop();
    expect(await starting).toEqual({ state: 'stopped' });
    expect(b.status).toEqual({ state: 'stopped' });
  });

  it('starts again when it is asked to while it stops, and not if it is stopped after', async () => {
    const b = fake();
    await b.start();
    await b.apps('slowEnd');
    const seen: string[] = [];
    b.onStatus((status) => seen.push(status.state));

    const stopping = b.stop();
    const starting = b.start();
    await stopping;
    expect(await starting).toMatchObject({ state: 'ready' });
    expect(await b.apps('cancelled')).toHaveLength(1);
    expect(seen).toEqual(['stopped', 'starting', 'ready']);

    await b.apps('slowEnd');
    const last = [b.stop(), b.start(), b.stop()];
    await Promise.all(last);
    expect(b.status).toEqual({ state: 'stopped' });
  });

  it('starts again when the start it had under way was stopped', async () => {
    let flags = ['--mute'];
    bridge = new FridaBridge(
      () => ({ command: process.execPath, args: [FAKE, ...flags], env: process.env }),
      { stopTimeoutMs: 500 },
    );
    const first = bridge.start();
    const stopping = bridge.stop();
    flags = [];
    const second = bridge.start();
    expect(await first).toEqual({ state: 'stopped' });
    await stopping;
    expect(await second).toMatchObject({ state: 'ready' });
    expect(bridge.status.state).toBe('ready');
  });

  it('says that what it is told to run is not even a command', async () => {
    bridge = new FridaBridge(() => ({ command: '', args: [], env: {} }));
    expect(await bridge.start()).toMatchObject({ state: 'unavailable', reason: 'broken' });
  });

  it('gives up what takes too long, or what is cancelled, in the bridge too', async () => {
    const b = fake([], { requestTimeoutMs: 200 });
    await b.start();
    const abort = new AbortController();
    const session = b.newSession();
    const cancelled = codeOf(b.attach(session, 'silent', 1, abort.signal));
    abort.abort();

    expect(await cancelled).toBe('cancelled');
    expect(await codeOf(b.attach(b.newSession(), 'silent', 1, abort.signal))).toBe('cancelled');
    expect(await codeOf(b.apps('silent'))).toBe('timed-out');
    expect(await b.apps('cancelled')).toEqual([{ id: 'cancelled', name: '', pid: 2 }]);
  });

  it('gives the error of Frida, with its line', async () => {
    const b = fake();
    await b.start();
    await expect(b.apps('fails')).rejects.toMatchObject({
      code: 'protocol',
      message: 'other version',
      line: 4,
    });
    await expect(b.apps('failsOddly')).rejects.toMatchObject({ code: 'failed', line: null });
  });

  it('leaves out what is not a message, and goes on (RNF-18)', async () => {
    const logged: string[] = [];
    const b = fake([], { onLog: (line) => logged.push(line) });
    const events: FridaEvent[] = [];
    b.onEvent((event) => events.push(event));
    await b.start();

    expect(await b.apps('hostile')).toEqual([]);

    expect(events).toEqual([
      {
        kind: 'message',
        message: { session: 1, script: 1, cut: false, kind: 'log', level: 'info', text: 'still here' },
      },
    ]);
    expect(logged).toHaveLength(11);
    await expect(b.apps('wrongShape')).rejects.toThrow("'pid' is not a number");
    expect(b.status.state).toBe('ready');
  });

  it('does not keep a line that never ends (RNF-18)', async () => {
    const b = fake();
    const events: FridaEvent[] = [];
    b.onEvent((event) => events.push(event));
    await b.start();
    expect(await b.apps('huge')).toEqual([]);
    expect(events).toEqual([{ kind: 'dropped', count: 1 }]);
  });
});
