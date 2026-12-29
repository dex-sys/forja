import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { getPriority } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EngineStatus } from '@shared/engine-status';
import { ErrorCodes, type ProgressParams } from '@shared/protocol';
import { ENGINE_NICE, EngineProcess, EngineUnavailableError, newTempDir } from './engine-process';

/** How long deleting a folder takes, as on a busy disk. */
const slowDisk = vi.hoisted(() => ({ ms: 0 }));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const rm: typeof fs.rm = async (...args) => {
    if (slowDisk.ms > 0) await new Promise((done) => setTimeout(done, slowDisk.ms));
    await fs.rm(...args);
  };
  return { ...fs, rm };
});

const FAKE = fileURLToPath(new URL('./__fixtures__/fake-engine.mjs', import.meta.url));

let engine: EngineProcess | undefined;

function fakeEngine(...flags: string[]): EngineProcess {
  engine = new EngineProcess(() => ({ command: process.execPath, args: [FAKE, ...flags] }), {
    client: { name: 'test', version: '0' },
    initializeTimeoutMs: 2_000,
    shutdownTimeoutMs: 1_000,
  });
  return engine;
}

function nextStatus(e: EngineProcess, state: EngineStatus['state']): Promise<EngineStatus> {
  return new Promise((resolve) => {
    const off = e.onStatus((s) => {
      if (s.state === state) {
        off();
        resolve(s);
      }
    });
  });
}

afterEach(async () => {
  await engine?.stop();
  engine = undefined;
});

describe('EngineProcess', () => {
  it('starts, negotiates the protocol and reports ready', async () => {
    const e = fakeEngine();
    const seen: string[] = [];
    e.onStatus((s) => seen.push(s.state));

    const status = await e.start();

    expect(status.state).toBe('ready');
    expect(status.state === 'ready' && status.engine.version).toBe('fake');
    expect(seen).toEqual(['starting', 'ready']);
  });

  it('runs the engine behind the window: it yields the CPU (RNF-01)', async () => {
    const status = await fakeEngine().start();
    const pid = status.state === 'ready' ? status.engine.pid : 0;
    // Tests run at a lower priority still keep theirs: it can only go down.
    expect(getPriority(pid)).toBe(Math.max(ENGINE_NICE, getPriority()));
  });

  it('reports incompatible when the engine rejects our protocol version', async () => {
    const status = await fakeEngine('--mismatch').start();
    expect(status).toMatchObject({ state: 'incompatible', message: expect.stringContaining('9.0') });
  });

  it('reports incompatible when the engine answers with another major version', async () => {
    const status = await fakeEngine('--protocol=3.0').start();
    expect(status.state).toBe('incompatible');
  });

  it('detects a crash and keeps the stderr tail', async () => {
    const e = fakeEngine();
    await e.start();
    const crashed = nextStatus(e, 'crashed');

    await e.request('test/crash').catch(() => undefined);

    expect(await crashed).toMatchObject({
      state: 'crashed',
      exitCode: 3,
      signal: null,
      stderrTail: ['fake engine booting', 'about to crash'],
    });
  });

  it('writes out the control characters of a log line: names of the APK are in it (RNF-18)', async () => {
    const lines: string[] = [];
    engine = new EngineProcess(() => ({ command: process.execPath, args: [FAKE, '--odd-log'] }), {
      client: { name: 'test', version: '0' },
      onLog: (line) => lines.push(line),
    });
    await engine.start();
    const crashed = nextStatus(engine, 'crashed');
    await engine.request('test/crash').catch(() => undefined);

    const safe = 'entry \\u{1b}]0;pwn\\u{7}\\u{1b}[2J\\u{202e}\tend';
    expect(await crashed).toMatchObject({ stderrTail: ['fake engine booting', safe, 'about to crash'] });
    expect(lines).toContain(safe);
  });

  describe('its folder for temporary files', () => {
    const withFolder = (command: string, ...flags: string[]) => {
      const tempDir = newTempDir() ?? '';
      expect(statSync(tempDir).mode & 0o777).toBe(0o700);
      mkdirSync(join(tempDir, 'jadx-temp-1/tmp'), { recursive: true });
      writeFileSync(join(tempDir, 'jadx-temp-1/tmp/a.jar'), 'x');
      engine = new EngineProcess(() => ({ command, args: [FAKE, ...flags], tempDir }), {
        client: { name: 'test', version: '0' },
        shutdownTimeoutMs: 300,
      });
      return { e: engine, tempDir };
    };

    it('is there while it runs and gone once it is stopped, also by force', async () => {
      for (const flags of [[], ['--hang-on-shutdown']]) {
        const { e, tempDir } = withFolder(process.execPath, ...flags);
        await e.start();
        expect(existsSync(tempDir)).toBe(true);
        await e.stop();
        expect(existsSync(tempDir)).toBe(false);
      }
    });

    it('goes too when it crashes, dies as it starts or cannot be launched', async () => {
      const crash = withFolder(process.execPath);
      await crash.e.start();
      const crashed = nextStatus(crash.e, 'crashed');
      await crash.e.request('test/crash').catch(() => undefined);
      await crashed;
      // Quitting right after waits for it.
      await crash.e.stop();
      expect(existsSync(crash.tempDir)).toBe(false);
      const dead = withFolder(process.execPath, '--die-on-start');
      await dead.e.start();
      await expect.poll(() => existsSync(dead.tempDir)).toBe(false);
      const none = withFolder('/nowhere/java');
      expect((await none.e.start()).state).toBe('unavailable');
      expect(existsSync(none.tempDir)).toBe(false);
    });
  });

  it('says why it died as it started, also if its folder takes long to go', async () => {
    slowDisk.ms = 800;
    try {
      const tempDir = newTempDir() ?? '';
      engine = new EngineProcess(
        () => ({ command: process.execPath, args: [FAKE, '--die-on-start'], tempDir }),
        { client: { name: 'test', version: '0' } },
      );
      expect(await engine.start()).toMatchObject({
        message: expect.stringContaining('exit code 7'),
      });
      await engine.stop();
      expect(existsSync(tempDir)).toBe(false);
    } finally {
      slowDisk.ms = 0;
    }
  });

  it('explains an engine that dies before answering initialize', async () => {
    const status = await fakeEngine('--die-on-start').start();
    expect(status).toEqual({
      state: 'unavailable',
      message: 'The engine exited while starting (exit code 7). Last message: fake engine booting',
    });
  });

  it('recognises a Java that is too old for the engine', async () => {
    const status = await fakeEngine('--old-java').start();
    expect(status).toMatchObject({
      state: 'unavailable',
      message: expect.stringContaining('needs Java 25 or newer'),
    });
  });

  it('cuts a pending start short when stopped (quitting stays fast)', async () => {
    const e = fakeEngine('--silent'); // never answers initialize
    const starting = e.start();
    await new Promise((r) => setTimeout(r, 300));
    const t0 = Date.now();

    await e.stop();

    expect(Date.now() - t0).toBeLessThan(1_500);
    expect(await starting).toEqual({ state: 'stopped' });
    expect(e.status).toEqual({ state: 'stopped' });
  });

  it('gives up on an engine that never answers initialize', async () => {
    const status = await fakeEngine('--silent').start();
    expect(status).toMatchObject({
      state: 'unavailable',
      message: expect.stringContaining("no answer to 'initialize'"),
    });
  });

  it('restarts after a crash with a new process', async () => {
    const e = fakeEngine();
    const first = await e.start();
    const crashed = nextStatus(e, 'crashed');
    await e.request('test/crash').catch(() => undefined);
    await crashed;

    const second = await e.restart();

    expect(second.state).toBe('ready');
    expect(first.state === 'ready' && second.state === 'ready').toBe(true);
    if (first.state === 'ready' && second.state === 'ready') {
      expect(second.engine.pid).not.toBe(first.engine.pid);
    }
  });

  it('stops gracefully and does not report it as a crash', async () => {
    const e = fakeEngine();
    await e.start();
    const seen: string[] = [];
    e.onStatus((s) => seen.push(s.state));

    await e.stop();

    expect(e.status.state).toBe('stopped');
    expect(seen).toEqual(['stopped']);
  });

  it('kills an engine that hangs on shutdown', async () => {
    const e = fakeEngine('--hang-on-shutdown');
    await e.start();
    const t0 = Date.now();

    await e.stop();

    expect(e.status.state).toBe('stopped');
    expect(Date.now() - t0).toBeLessThan(4_000);
  });

  it('cancels a request when its AbortSignal fires', async () => {
    const e = fakeEngine();
    await e.start();
    const abort = new AbortController();

    const pending = e.request('test/wait', {}, abort.signal);
    abort.abort();

    await expect(pending).rejects.toMatchObject({ code: ErrorCodes.RequestCancelled });
  });

  it('does not send a request whose signal is already aborted', async () => {
    const e = fakeEngine();
    await e.start();
    const abort = new AbortController();
    abort.abort();

    await expect(e.request('test/wait', {}, abort.signal)).rejects.toMatchObject({
      code: ErrorCodes.RequestCancelled,
    });
  });

  it('forwards $/progress notifications', async () => {
    const e = fakeEngine();
    await e.start();
    const progress: ProgressParams[] = [];
    e.onProgress((p) => progress.push(p));

    await e.request('test/progress', { token: 't1' });

    expect(progress.map((p) => [p.token, p.value.percentage])).toEqual([
      ['t1', 50],
      ['t1', 100],
    ]);
  });

  it('rejects requests while the engine is not ready', async () => {
    await expect(fakeEngine().request('test/wait')).rejects.toThrow('not ready (stopped)');
  });

  it('reports unavailable when the engine cannot be located or launched', async () => {
    engine = new EngineProcess(
      () => {
        throw new EngineUnavailableError('The engine is not built.');
      },
      { client: { name: 'test', version: '0' } },
    );
    expect(await engine.start()).toEqual({
      state: 'unavailable',
      message: 'The engine is not built.',
    });

    engine = new EngineProcess(() => ({ command: '/nonexistent/java', args: [] }), {
      client: { name: 'test', version: '0' },
    });
    expect(await engine.start()).toMatchObject({
      state: 'unavailable',
      message: expect.stringContaining("Could not launch the engine with '/nonexistent/java'"),
    });
  });
});
