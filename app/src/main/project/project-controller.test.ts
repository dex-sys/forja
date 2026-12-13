import { describe, expect, it, vi } from 'vitest';
import type { EngineStatus } from '@shared/engine-status';
import type { ProjectState } from '@shared/project';
import { ErrorCodes, type OpenProjectResult, type ProgressParams } from '@shared/protocol';
import type { FileCheck } from './open-file';
import { describeOpenError, ProjectController } from './project-controller';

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
    params: { path: string; progressToken?: string };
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
    request: <R,>(_method: string, params?: object, signal?: AbortSignal): Promise<R> =>
      new Promise<R>((resolve, reject) => {
        pending.push({
          params: params as { path: string; progressToken?: string },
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
    progress: (token: string, message: string) => {
      for (const l of progress) l({ token, value: { kind: 'report', message } });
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
  it('opens a file, following the engine phases, and remembers it', async () => {
    const t = setup();
    const done = t.controller.open('/re/app.apk');
    await flush();
    expect(t.controller.state).toMatchObject({ kind: 'opening', name: 'app.apk', phase: null });
    const token = t.pending[0]?.params.progressToken ?? '';
    t.progress(token, 'loading');
    expect(t.controller.state).toMatchObject({ kind: 'opening', phase: 'loading' });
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

  it('closes the project when the engine goes away', async () => {
    const t = setup();
    const done = t.controller.open('/re/app.apk');
    await flush();
    t.pending[0]?.resolve(result('app.apk'));
    await done;
    t.status({ state: 'crashed', exitCode: 137, signal: null, stderrTail: [] });
    expect(t.controller.state).toMatchObject({ kind: 'none', failure: { reason: 'engineStopped' } });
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
