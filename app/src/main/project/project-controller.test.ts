import { describe, expect, it, vi } from 'vitest';
import type { EngineStatus } from '@shared/engine-status';
import { ENGINE_STOPPED, type ProjectState } from '@shared/project';
import {
  ErrorCodes,
  type JadxOptions,
  type OpenProjectParams,
  type OpenProjectResult,
  type ProgressParams,
} from '@shared/protocol';
import type { FileCheck } from './open-file';
import { CRASH_LOOP_MS, describeOpenError, ProjectController } from './project-controller';

const READY: EngineStatus = {
  state: 'ready',
  engine: { version: '0.1.0', javaVersion: '25', pid: 1 },
};

function result(name: string): OpenProjectResult {
  return {
    project: { name, sizeBytes: 100, sha256: 'x', classCount: 7, loadMillis: 5, jadxVersion: '1.5.6' },
    roots: [{ id: 'pkg:com', kind: 'package', name: 'com', hasChildren: true }],
  };
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** An engine whose requests are answered by hand. */
function fakeEngine() {
  const progress = new Set<(p: ProgressParams) => void>();
  const status = new Set<(s: EngineStatus) => void>();
  const pending: {
    params: OpenProjectParams;
    signal: AbortSignal | undefined;
    resolve: (r: OpenProjectResult) => void;
    reject: (e: unknown) => void;
  }[] = [];
  let restartDone: () => void = () => undefined;
  /** While set, start() waits until the test calls releaseStart(). */
  let heldStart: ((s: EngineStatus) => void) | undefined;
  let holdStart = false;
  const engine = {
    startStatus: READY,
    start: vi.fn(() =>
      holdStart
        ? new Promise<EngineStatus>((resolve) => {
            heldStart = resolve;
          })
        : Promise.resolve(engine.startStatus),
    ),
    restart: vi.fn(
      () =>
        new Promise<EngineStatus>((resolve) => {
          restartDone = () => {
            resolve(READY);
          };
        }),
    ),
    stop: vi.fn(() => Promise.resolve()),
    request: <R,>(_method: string, params?: object, signal?: AbortSignal): Promise<R> =>
      new Promise<R>((resolve, reject) => {
        pending.push({
          params: params as OpenProjectParams,
          signal,
          resolve: (r) => {
            resolve(r as R);
          },
          reject,
        });
      }),
    onProgress: (l: (p: ProgressParams) => void) => {
      progress.add(l);
      return () => progress.delete(l);
    },
    onStatus: (l: (s: EngineStatus) => void) => {
      status.add(l);
      return () => status.delete(l);
    },
  };
  return {
    engine,
    pending,
    finishRestart: () => {
      restartDone();
    },
    holdStart: () => {
      holdStart = true;
    },
    releaseStart: (s: EngineStatus) => {
      holdStart = false;
      heldStart?.(s);
    },
    progress: (token: string, message?: string, percentage?: number) => {
      const said = { ...(message !== undefined && { message }), ...(percentage !== undefined && { percentage }) };
      for (const l of progress) l({ token, value: { kind: 'report', ...said } });
    },
    status: (s: EngineStatus) => {
      for (const l of status) l(s);
    },
  };
}

const ok = (path: string): Promise<FileCheck> =>
  Promise.resolve({ ok: true, name: path.split('/').at(-1) ?? path });
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(checkFile: (p: string) => Promise<FileCheck> = ok) {
  const fake = fakeEngine();
  const remember = vi.fn();
  const controller = new ProjectController({
    engine: fake.engine,
    checkFile,
    remember,
    now: () => 1000,
  });
  const states: ProjectState['kind'][] = [];
  controller.onState((s) => states.push(s.kind));
  return { ...fake, controller, remember, states };
}

describe('ProjectController', () => {
  it('starts an engine with the new memory for the next APK, before opening it (S3-07)', async () => {
    const fake = fakeEngine();
    const order: string[] = [];
    let outdated = true;
    fake.engine.stop.mockImplementation(() => {
      order.push('stop');
      outdated = false;
      return Promise.resolve();
    });
    fake.engine.start.mockImplementation(() => {
      order.push('start');
      return Promise.resolve(READY);
    });
    const controller = new ProjectController({
      engine: fake.engine,
      checkFile: ok,
      remember: vi.fn(),
      engineOutdated: () => outdated,
    });
    const first = controller.open('/re/a.apk');
    await flush();
    expect(order).toEqual(['stop', 'start']);
    fake.pending[0]?.resolve(result('a.apk'));
    await first;
    // The setting changes with an APK open: nothing happens to it until the next open.
    outdated = true;
    await flush();
    expect(order).toEqual(['stop', 'start']);
    expect(controller.state).toMatchObject({ kind: 'open', engine: 'ready' });
    const second = controller.open('/re/b.apk');
    await flush();
    expect(order).toEqual(['stop', 'start', 'stop', 'start']);
    fake.pending[1]?.resolve(result('b.apk'));
    await second;
    // The same memory: the engine is kept.
    const third = controller.open('/re/c.apk');
    await flush();
    expect(order).toEqual(['stop', 'start', 'stop', 'start', 'start']);
    fake.pending[2]?.resolve(result('c.apk'));
    await third;
  });

  it('opens a file, following the engine phases, and remembers it', async () => {
    const t = setup();
    const done = t.controller.open('/re/app.apk');
    await flush();
    expect(t.controller.state).toMatchObject({ kind: 'opening', name: 'app.apk', phase: null });
    const token = t.pending[0]?.params.progressToken ?? '';
    t.progress(token, 'loading');
    expect(t.controller.state).toMatchObject({ kind: 'opening', phase: 'loading' });
    expect(t.controller.state).toMatchObject({ whole: null });
    t.progress(token, undefined, 40);
    t.progress('open-of-another', undefined, 90);
    expect(t.controller.state).toMatchObject({ phase: 'loading', whole: 0.4 });
    t.progress(token, 'indexing', 94);
    expect(t.controller.state).toMatchObject({ phase: 'indexing', whole: 0.94 });
    t.progress(token, 'loading');
    t.progress(token, 'not-a-phase');
    expect(t.controller.state).toMatchObject({ phase: 'loading' });
    t.pending[0]?.resolve(result('app.apk'));
    await done;
    expect(t.controller.state).toMatchObject({ kind: 'open', path: '/re/app.apk' });
    expect(t.remember).toHaveBeenCalledWith({
      path: '/re/app.apk',
      name: 'app.apk',
      sizeBytes: 100,
      classCount: 7,
      openedAt: 1000,
    });
  });

  it('refuses a bad file without asking the engine, keeping an open project', async () => {
    let refuse = false;
    const t = setup((path) =>
      refuse
        ? Promise.resolve({ ok: false, name: 'notes.txt', message: 'notes.txt is not an Android app.' })
        : ok(path),
    );
    refuse = true;
    await t.controller.open('/re/notes.txt');
    expect(t.controller.state).toMatchObject({ kind: 'none', failure: { reason: 'unreadable' } });
    expect(t.pending).toHaveLength(0);

    refuse = false;
    const done = t.controller.open('/re/app.apk');
    await flush();
    t.pending[0]?.resolve(result('app.apk'));
    await done;
    refuse = true;
    await t.controller.open('/re/notes.txt');
    expect(t.controller.state).toMatchObject({
      kind: 'open',
      path: '/re/app.apk',
      failure: { name: 'notes.txt' },
    });
  });

  it('reports what the engine says when it cannot open the file', async () => {
    const t = setup();
    const done = t.controller.open('/re/bad.apk');
    await flush();
    t.pending[0]?.reject(new RpcError(ErrorCodes.InputUnreadable, 'bad.apk has no classes.'));
    await done;
    expect(t.controller.state).toEqual({
      kind: 'none',
      failure: { name: 'bad.apk', reason: 'unreadable', message: 'bad.apk has no classes.' },
    });
  });

  it('opens in a new engine if a class of the APK before does not end (#195)', async () => {
    const t = setup();
    const done = t.controller.open('/re/b.apk');
    await flush();
    t.pending[0]?.reject(new RpcError(ErrorCodes.ProjectBusy, 'busy'));
    await flush();
    expect(t.controller.state).toMatchObject({ kind: 'opening', path: '/re/b.apk' });
    expect(t.engine.restart).toHaveBeenCalledOnce();
    expect(t.pending).toHaveLength(1); // once the new one is up
    t.finishRestart();
    await flush();
    t.pending[1]?.resolve(result('b.apk'));
    await done;
    expect(t.controller.state).toMatchObject({ kind: 'open', path: '/re/b.apk' });
    expect(t.remember).toHaveBeenCalledOnce();
  });

  it('does not restart the engine for ever (#195)', async () => {
    const t = setup();
    const done = t.controller.open('/re/b.apk');
    await flush();
    t.pending[0]?.reject(new RpcError(ErrorCodes.ProjectBusy, 'busy'));
    await flush();
    t.finishRestart();
    await flush();
    t.pending[1]?.reject(new RpcError(ErrorCodes.ProjectBusy, 'Still busy.'));
    await done;
    expect(t.engine.restart).toHaveBeenCalledOnce();
    expect(t.controller.state).toMatchObject({ kind: 'none', failure: { message: 'Still busy.' } });
  });

  it('cancels by restarting the engine and ignores a late answer', async () => {
    const t = setup();
    const done = t.controller.open('/re/big.apk');
    await flush();
    const cancelled = t.controller.cancel();
    expect(t.controller.state).toMatchObject({ kind: 'opening', cancelling: true });
    expect(t.pending[0]?.signal?.aborted).toBe(true);
    expect(t.engine.restart).toHaveBeenCalledOnce();
    t.pending[0]?.resolve(result('big.apk'));
    await done;
    expect(t.controller.state.kind).toBe('opening');
    t.finishRestart();
    await cancelled;
    expect(t.controller.state).toEqual({ kind: 'none' });
    expect(t.remember).not.toHaveBeenCalled();
  });

  it('cancels quietly while the engine is still starting', async () => {
    const t = setup();
    t.holdStart();
    const done = t.controller.open('/re/app.apk');
    await flush();
    expect(t.controller.state).toMatchObject({ kind: 'opening', phase: null });
    const cancelled = t.controller.cancel();
    // The restart cuts the start short: it reports 'stopped'.
    t.releaseStart({ state: 'stopped' });
    await done;
    t.finishRestart();
    await cancelled;
    expect(t.controller.state).toEqual({ kind: 'none' });
    expect(t.pending).toHaveLength(0);
  });

  it('keeps the project when the answer arrived before the cancel', async () => {
    const t = setup();
    const done = t.controller.open('/re/app.apk');
    await flush();
    t.pending[0]?.resolve(result('app.apk'));
    await done;
    await t.controller.cancel();
    expect(t.engine.restart).not.toHaveBeenCalled();
    expect(t.controller.state.kind).toBe('open');
  });

  it('lets a new open wait for the restart of a cancel', async () => {
    const t = setup();
    void t.controller.open('/re/a.apk');
    await flush();
    const cancelled = t.controller.cancel();
    const second = t.controller.open('/re/b.apk');
    await flush();
    expect(t.pending).toHaveLength(1); // b.apk waits for the restart
    t.finishRestart();
    await cancelled;
    await flush();
    expect(t.pending).toHaveLength(2);
    t.pending[1]?.resolve(result('b.apk'));
    await second;
    expect(t.controller.state).toMatchObject({ kind: 'open', path: '/re/b.apk' });
  });

  it('shows only the newest open when one replaces another', async () => {
    const t = setup();
    const first = t.controller.open('/re/a.apk');
    await flush();
    const second = t.controller.open('/re/b.apk');
    await flush();
    expect(t.pending[0]?.signal?.aborted).toBe(true);
    t.progress(t.pending[0]?.params.progressToken ?? '', 'indexing');
    expect(t.controller.state).toMatchObject({ name: 'b.apk', phase: null });
    t.pending[0]?.reject(new RpcError(ErrorCodes.RequestCancelled, 'cancelled'));
    t.pending[1]?.resolve(result('b.apk'));
    await Promise.all([first, second]);
    expect(t.controller.state).toMatchObject({ kind: 'open', path: '/re/b.apk' });
  });

  it('fails clearly when the engine is not running', async () => {
    const t = setup();
    t.engine.startStatus = { state: 'unavailable', message: 'no java' };
    await t.controller.open('/re/app.apk');
    expect(t.controller.state).toMatchObject({ kind: 'none', failure: { reason: 'engineStopped' } });
    expect(t.pending).toHaveLength(0);
  });
});

describe('describeOpenError', () => {
  it('tells engine answers from a lost engine', () => {
    expect(describeOpenError(new RpcError(ErrorCodes.InternalError, 'jadx failed'), 'a.apk')).toEqual(
      { name: 'a.apk', reason: 'engine', message: 'jadx failed' },
    );
    // vscode-jsonrpc rejects pending requests with its own code when the connection closes.
    expect(describeOpenError(new RpcError(-32097, 'Pending response rejected'), 'a.apk')).toMatchObject(
      { reason: 'engineStopped', message: 'The engine stopped while opening a.apk.' },
    );
    expect(describeOpenError(new Error('EPIPE'), 'a.apk').reason).toBe('engineStopped');
  });
});

describe('ProjectController: the engine dies with a project open (S3-11)', () => {
  const crash = (stderrTail: readonly string[] = []): EngineStatus => ({
    state: 'crashed',
    exitCode: null,
    signal: 'SIGKILL',
    stderrTail,
  });

  async function opened(clock = { now: 1000 }) {
    const fake = fakeEngine();
    const controller = new ProjectController({
      engine: fake.engine,
      checkFile: ok,
      remember: vi.fn(),
      now: () => clock.now,
      heapMb: () => 4096,
    });
    const done = controller.open('/re/app.apk');
    await flush();
    fake.pending[0]?.resolve(result('app.apk'));
    await done;
    const now = () => {
      const state = controller.state;
      if (state.kind !== 'open') throw new Error(`not open: ${state.kind}`);
      return state;
    };
    /** Restart and, once the engine is asked to open, answer it. */
    const restart = async (answer = result('app.apk')) => {
      const recovering = controller.recover();
      await flush();
      fake.pending.at(-1)?.resolve(answer);
      await recovering;
    };
    return { ...fake, controller, now, restart, clock };
  }

  it('keeps the project on screen, stopped, and says how the engine ended', async () => {
    const t = await opened();
    const before = t.now();
    t.status(crash());
    expect(t.now()).toMatchObject({
      engine: 'stopped',
      life: 0,
      stop: { exit: { signal: 'SIGKILL' }, crashes: 1 },
    });
    // The same object: what is asked of it now still counts, and fails saying why.
    expect(t.now().project).toBe(before.project);
    await expect(t.controller.projectEngine.request('class/code')).rejects.toThrow(ENGINE_STOPPED);
  });

  it('a request the engine had when it died fails saying it is stopped', async () => {
    const t = await opened();
    const asked = t.controller.projectEngine.request('class/code');
    t.status(crash());
    t.pending.at(-1)?.reject(new Error('Pending response rejected'));
    await expect(asked).rejects.toThrow(ENGINE_STOPPED);
  });

  it('gives the new engine what the old one had before the project is ready again', async () => {
    const t = await opened();
    t.status(crash());
    const seen: number[] = [];
    const recovering = t.controller.recover(undefined, async (request) => {
      await request('renames/set');
      seen.push(t.now().life);
    });
    await flush();
    t.pending.at(-1)?.resolve(result('app.apk'));
    await flush();
    // Asked of the engine itself, with the project still not ready.
    expect(t.now()).toMatchObject({ engine: 'reopening', life: 0 });
    t.pending.at(-1)?.resolve(result('app.apk'));
    await recovering;
    expect(seen).toEqual([0]);
    expect(t.now()).toMatchObject({ engine: 'ready', life: 1 });
  });

  it('restarts with the memory of now, also an engine an earlier try left running (S3-07)', async () => {
    const fake = fakeEngine();
    let outdated = false;
    fake.engine.stop.mockImplementation(() => {
      outdated = false;
      return Promise.resolve();
    });
    const controller = new ProjectController({
      engine: fake.engine,
      checkFile: ok,
      remember: vi.fn(),
      engineOutdated: () => outdated,
    });
    const first = controller.open('/re/app.apk');
    await flush();
    fake.pending[0]?.resolve(result('app.apk'));
    await first;
    fake.status(crash());
    const failing = controller.recover();
    await flush();
    fake.pending[1]?.reject(new RpcError(ErrorCodes.InputUnreadable, 'Cannot read app.apk'));
    await failing;
    expect(controller.state).toMatchObject({ kind: 'open', engine: 'stopped' });
    expect(fake.engine.stop).not.toHaveBeenCalled();

    outdated = true;
    const again = controller.recover();
    await flush();
    expect(fake.engine.stop).toHaveBeenCalledOnce();
    fake.pending[2]?.resolve(result('app.apk'));
    await again;
    expect(controller.state).toMatchObject({ kind: 'open', engine: 'ready' });
  });

  it('says that an open ran out of memory, whichever comes first, the crash or the failure', async () => {
    const said =
      'The engine ran out of memory (1024 MB) while opening app.apk. You can give it more in Settings.';
    const noMemory = crash(['java.lang.OutOfMemoryError: Java heap space']);
    for (const crashFirst of [true, false]) {
      const fake = fakeEngine();
      const controller = new ProjectController({
        engine: fake.engine,
        checkFile: ok,
        remember: vi.fn(),
        heapMb: () => 1024,
      });
      const opening = controller.open('/re/app.apk');
      await flush();
      if (crashFirst) fake.status(noMemory);
      fake.pending[0]?.reject(new Error('closed'));
      await opening;
      if (!crashFirst) fake.status(noMemory);
      expect(controller.state).toMatchObject({
        kind: 'none',
        failure: { reason: 'engineStopped', message: said },
      });
      // The next one is another matter.
      const next = controller.open('/re/app.apk');
      await flush();
      fake.pending[1]?.reject(new Error('closed'));
      await next;
      fake.status(crash());
      expect(controller.state).toMatchObject({
        failure: { message: 'The engine stopped while opening app.apk.' },
      });
    }
  });

  it('restarts with the options it was opened with, not those of now (S3-07)', async () => {
    const fake = fakeEngine();
    const then: JadxOptions = { deobfuscation: true, commentsLevel: 'warn', showInconsistentCode: true };
    const now: JadxOptions = { ...then, deobfuscation: false };
    let chosen = then;
    const controller = new ProjectController({
      engine: fake.engine,
      checkFile: ok,
      remember: vi.fn(),
      jadxOptions: () => chosen,
    });
    const first = controller.open('/re/app.apk');
    await flush();
    expect(fake.pending[0]?.params.options).toEqual(then);
    chosen = now;
    fake.pending[0]?.resolve(result('app.apk'));
    await first;
    expect(controller.state).toMatchObject({ kind: 'open', options: then });

    fake.status(crash());
    const recovering = controller.recover();
    await flush();
    expect(fake.pending[1]?.params.options).toEqual(then);
    fake.pending[1]?.resolve(result('app.apk'));
    await recovering;
    expect(controller.state).toMatchObject({ kind: 'open', engine: 'ready', options: then });

    const again = controller.open('/re/app.apk');
    await flush();
    expect(fake.pending[2]?.params.options).toEqual(now);
    fake.pending[2]?.resolve(result('app.apk'));
    await again;
    expect(controller.state).toMatchObject({ kind: 'open', options: now });
  });

  it('tells the engine where to keep the code searched, as it is chosen at each open', async () => {
    const fake = fakeEngine();
    let folder: string | undefined = '/cache/forja';
    const controller = new ProjectController({
      engine: fake.engine,
      checkFile: ok,
      remember: vi.fn(),
      cacheDir: () => folder,
    });
    const first = controller.open('/re/app.apk');
    await flush();
    expect(fake.pending[0]?.params.cacheDir).toBe('/cache/forja');
    fake.pending[0]?.resolve(result('app.apk'));
    await first;

    folder = undefined;
    fake.status(crash());
    const recovering = controller.recover();
    await flush();
    expect(fake.pending[1]?.params).not.toHaveProperty('cacheDir');
    fake.pending[1]?.resolve(result('app.apk'));
    await recovering;
  });

  it('opens the same APK again, as a new engine life', async () => {
    const t = await opened();
    const before = t.now().project;
    t.status(crash());
    const recovering = t.controller.recover();
    expect(t.now()).toMatchObject({ engine: 'reopening', reopening: { phase: null } });
    // The engine starting up is not it stopping.
    t.status({ state: 'starting' });
    expect(t.now().engine).toBe('reopening');
    await flush();
    const asked = t.pending.at(-1);
    expect(asked?.params.path).toBe('/re/app.apk');
    t.progress(asked?.params.progressToken ?? '', 'loading');
    expect(t.now().reopening?.phase).toBe('loading');
    await expect(t.controller.projectEngine.request('class/code')).rejects.toThrow(ENGINE_STOPPED);
    asked?.resolve(result('app.apk'));
    await expect(recovering).resolves.toBe(true);
    expect(t.now()).toMatchObject({ engine: 'ready', life: 1 });
    expect(t.now().stop).toBeUndefined();
    expect(t.now().reopening).toBeUndefined();
    expect(t.now().project).not.toBe(before);
  });

  it('does not ask the engine when the APK is another now', async () => {
    const t = await opened();
    t.status(crash());
    await expect(t.controller.recover(() => Promise.resolve(false))).resolves.toBe(false);
    expect(t.pending).toHaveLength(1);
    expect(t.now()).toMatchObject({ engine: 'stopped', stop: { crashes: 1 } });
  });

  it('stays stopped, saying why, when the APK cannot be opened again', async () => {
    const t = await opened();
    t.status(crash());
    const recovering = t.controller.recover();
    await flush();
    t.pending.at(-1)?.reject(new RpcError(ErrorCodes.InputUnreadable, 'app.apk is damaged.'));
    await recovering;
    expect(t.now()).toMatchObject({ engine: 'stopped', stop: { problem: 'app.apk is damaged.' } });
    // The next try does not carry the old reason along.
    void t.controller.recover();
    expect(t.now().stop?.problem).toBeUndefined();
  });

  it('does not take an APK that was written over meanwhile', async () => {
    const t = await opened();
    t.status(crash());
    const other = result('app.apk');
    await t.restart({ ...other, project: { ...other.project, sha256: 'y' } });
    expect(t.now()).toMatchObject({ engine: 'stopped' });
    expect(t.now().stop?.problem).toContain('changed');
  });

  it('cancelling stops the engine and leaves the project stopped, not crashed', async () => {
    const t = await opened();
    t.status(crash());
    const recovering = t.controller.recover();
    await flush();
    const asked = t.pending.at(-1);
    await t.controller.cancel();
    expect(t.engine.stop).toHaveBeenCalledOnce();
    expect(asked?.signal?.aborted).toBe(true);
    asked?.resolve(result('app.apk'));
    await recovering;
    expect(t.now()).toMatchObject({ engine: 'stopped', life: 0, stop: { crashes: 0 } });
    expect(t.now().stop?.exit).toBeUndefined();
  });

  it('a crash while reopening ends it, and counts', async () => {
    const t = await opened();
    t.status(crash());
    const recovering = t.controller.recover();
    await flush();
    t.status(crash());
    t.pending.at(-1)?.reject(new Error('disposed'));
    await recovering;
    expect(t.now()).toMatchObject({ engine: 'stopped', stop: { crashes: 2 } });
    expect(t.now().stop?.problem).toBeUndefined();
  });

  it('counts crashes that follow a restart closely, and starts again after a quiet minute', async () => {
    const t = await opened();
    for (const count of [1, 2, 3]) {
      t.status(crash());
      expect(t.now().stop?.crashes).toBe(count);
      t.clock.now += 1000;
      await t.restart();
      t.clock.now += 1000;
    }
    t.clock.now += CRASH_LOOP_MS;
    t.status(crash());
    expect(t.now().stop?.crashes).toBe(1);
    // Nothing restarts by itself.
    expect(t.now().engine).toBe('stopped');
    expect(t.engine.restart).not.toHaveBeenCalled();
  });

  it('says it ran out of memory when the engine said so', async () => {
    const t = await opened();
    t.status(crash(['Terminating due to java.lang.OutOfMemoryError: Java heap space']));
    expect(t.now().stop?.outOfMemoryMb).toBe(4096);
  });

  it('another APK can be opened while stopped, and while reopening', async () => {
    const t = await opened();
    t.status(crash());
    const recovering = t.controller.recover();
    await flush();
    const old = t.pending.at(-1);
    const other = t.controller.open('/re/b.apk');
    await flush();
    expect(old?.signal?.aborted).toBe(true);
    old?.resolve(result('app.apk'));
    await recovering;
    t.pending.at(-1)?.resolve(result('b.apk'));
    await other;
    expect(t.controller.state).toMatchObject({
      kind: 'open',
      path: '/re/b.apk',
      engine: 'ready',
      life: 0,
    });
  });

  it('a file refused while stopped leaves the project as it is', async () => {
    const t = await opened();
    t.status(crash());
    t.controller.refuse('x.txt', 'Not an app.');
    expect(t.now()).toMatchObject({ engine: 'stopped', failure: { name: 'x.txt' }, refusal: 1 });
  });

  it('tells a file refused again from the same refusal sent again', async () => {
    const t = await opened();
    t.controller.refuse('x.txt', 'Not an app.');
    t.status(crash());
    expect(t.now()).toMatchObject({ engine: 'stopped', refusal: 1 });
    t.controller.refuse('x.txt', 'Not an app.');
    expect(t.now()).toMatchObject({ refusal: 2 });
  });
});
