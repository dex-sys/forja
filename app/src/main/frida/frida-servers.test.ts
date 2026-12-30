import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdbTool, ShellAnswer } from './adb';
import { FridaServers, holder } from './frida-servers';
import { ServerError, type ServerFile } from './server-file';

const DATA = Buffer.from('a server');
const SUM = createHash('sha256').update(DATA).digest('hex');
const PROGRAM = `/data/local/tmp/forja-frida-server-${SUM.slice(0, 16)}`;
const ok = (out = ''): ShellAnswer => ({ ok: true, out });
const no = (out: string): ShellAnswer => ({ ok: false, out });

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'forja-servers-'));
  path = join(dir, 'server');
  writeFileSync(path, DATA);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A phone: `root` is how it gives it, and `there` whether it has the file already. */
function phone(more: { root?: 'is' | 'su -c' | 'su 0' | 'none' | 'denied'; there?: boolean; says?: string } = {}) {
  const { root = 'is', says = '17.31.1\n' } = more;
  const state = { there: more.there ?? false, running: false, reached: true, busy: false, hangs: '' };
  const ran: string[] = [];
  let end: () => void = () => undefined;
  const answer = (command: string): ShellAnswer => {
    if (command === 'id -u') return ok(root === 'is' ? '0\n' : '2000\n');
    if (command.startsWith('su -c')) {
      if (root === 'su -c') return ok('0\n');
      if (root === 'su 0') return no(`su: invalid uid/gid '-c'\n`);
      return no(root === 'denied' ? 'Permission denied\n' : '/system/bin/sh: su: not found\n');
    }
    if (command.startsWith('su 0')) return ok('0\n');
    if (command.startsWith('sha256sum')) return state.there ? ok(`${SUM}  ${PROGRAM}\n`) : no('No such file');
    if (command.endsWith('--version')) return ok(says);
    return ok();
  };
  const adb: AdbTool = {
    there: true,
    watch: () => ({ stop: () => undefined }),
    shell: (_id, command, options) => {
      ran.push(command);
      if (command !== state.hangs) return Promise.resolve(answer(command));
      return new Promise((done) => {
        options?.signal?.addEventListener('abort', () => {
          done(no(''));
        });
      });
    },
    push: () => {
      ran.push('push');
      state.there = true;
      return Promise.resolve(ok());
    },
    install: () => Promise.resolve(no('')),
    uninstall: () => Promise.resolve(no('')),
    hold: (_id, command, onText, onEnd) => {
      ran.push(command);
      state.running = true;
      end = () => {
        if (!state.running) return;
        state.running = false;
        onEnd();
      };
      onText('forja-pid 42\n');
      if (state.busy) {
        onText('Unable to start: Error binding to address 127.0.0.1:27042: Address already in use\nforja-end 1\n');
        queueMicrotask(end);
      }
      return {
        stop: () => {
          ran.push('stop');
          end();
          return Promise.resolve();
        },
      };
    },
  };
  return { adb, state, ran, end: () => { end(); } };
}

function start(on: ReturnType<typeof phone>, more: { version?: string | null; startMs?: number } = {}) {
  let file: ServerFile | null = { path, version: null, sha256: SUM };
  const files = {
    find: vi.fn(() => file),
    take: vi.fn(() => Promise.resolve({ path, version: null, sha256: SUM })),
    known: vi.fn(),
    forget: vi.fn(() => {
      file = null;
    }),
    download: vi.fn<(...args: unknown[]) => Promise<ServerFile>>(() => Promise.resolve({ path, version: '17.31.1', sha256: SUM })),
  };
  const look = vi.fn(() => Promise.resolve());
  const servers = new FridaServers({
    adb: () => on.adb,
    files,
    version: () => (more.version === undefined ? '17.31.1' : more.version),
    reaches: () => Promise.resolve(on.state.running && on.state.reached),
    look,
    startMs: more.startMs ?? 2_000,
  });
  const own = () => servers.of({ id: 'P', arch: 'arm64-v8a' }).own;
  return { servers, files, look, own, go: () => servers.start('P', 'arm64-v8a') };
}

describe('starting it', () => {
  it.each([
    ['is', holder(PROGRAM)],
    ['su -c', `su -c '${holder(PROGRAM)}'`],
    ['su 0', `su 0 sh -c '${holder(PROGRAM)}'`],
  ] as const)('runs it as root with "%s", only for the phone itself', async (root, command) => {
    const on = phone({ root });
    const { go, own, look, files } = start(on);
    await go();
    expect(own()).toEqual({ state: 'on', version: '17.31.1' });
    expect(on.ran).toContain(command);
    expect(command).toContain('-l 127.0.0.1:27042');
    // It goes inside the quotes of `su`.
    expect(holder(PROGRAM)).not.toContain("'");
    expect(look).toHaveBeenCalledWith('P');
    expect(files.known).toHaveBeenCalledWith(expect.anything(), '17.31.1');
  });

  it('copies it once, and takes only its own old ones away', async () => {
    const on = phone();
    const { go, servers } = start(on);
    await go();
    await servers.stop('P');
    await go();
    expect(on.ran.filter((c) => c === 'push')).toHaveLength(1);
    expect(on.ran.filter((c) => c.startsWith('rm'))).toEqual(['rm -f /data/local/tmp/forja-frida-server-*']);
  });

  it.each([
    ['none', 'no-root', ''],
    ['denied', 'denied', 'Permission denied'],
  ] as const)('says so with root %s, and touches nothing', async (root, why, detail) => {
    const on = phone({ root });
    const { go, own } = start(on);
    await go();
    expect(own()).toEqual({ state: 'failed', why, detail });
    expect(on.ran.every((c) => /^(id|su)/.test(c))).toBe(true);
  });

  it('refuses a file that has changed since it was looked at', async () => {
    writeFileSync(path, 'another');
    const on = phone();
    const { go, own, files } = start(on);
    await go();
    expect(own()).toMatchObject({ state: 'failed', why: 'changed' });
    expect(files.forget).toHaveBeenCalled();
    expect(on.ran).not.toContain('push');
  });

  it('refuses one of another major version, and one that says none', async () => {
    const old = start(phone({ says: '16.7.19\n' }));
    await old.go();
    expect(old.own()).toEqual({ state: 'failed', why: 'other-version', detail: '16.7.19' });
    // Not kept, or the right one would never be offered.
    expect(old.files.forget).toHaveBeenCalled();
    const odd = start(phone({ says: 'not executable: 64-bit ELF file\n' }));
    await odd.go();
    expect(odd.own()).toMatchObject({ why: 'not-server', detail: 'not executable: 64-bit ELF file' });
    const other = start(phone({ says: 'error: unexpected argument\n' }));
    await other.go();
    expect(other.own()).toMatchObject({ why: 'not-server' });
  });

  it.each(['id -u', `su -c 'id -u'`, `sha256sum ${PROGRAM}`, `${PROGRAM} --version`])(
    'does not take a phone that has gone for one without root, nor for a bad file (%s)',
    async (last) => {
      const on = phone({ root: 'su -c' });
      const shell = on.adb.shell.bind(on.adb);
      on.adb.shell = (id, command, options) =>
        command === last ? Promise.resolve(no(`error: device 'P' not found\n`)) : shell(id, command, options);
      const { go, own, files } = start(on);
      await go();
      expect(own()).toEqual({ state: 'failed', why: 'gone', detail: '' });
      expect(files.forget).not.toHaveBeenCalled();
    },
  );

  it('finds the version beside a warning, and keeps the file if it is adb that fails', async () => {
    const warned = start(phone({ says: 'WARNING: linker: unused DT entry\n17.31.1\n' }));
    await warned.go();
    expect(warned.own()).toEqual({ state: 'on', version: '17.31.1' });
    const on = phone();
    const shell = on.adb.shell.bind(on.adb);
    on.adb.shell = (id, command, options) =>
      command.endsWith('--version') ? Promise.resolve(no('error: protocol fault\n')) : shell(id, command, options);
    const cut = start(on);
    await cut.go();
    expect(cut.own()).toMatchObject({ why: 'start', detail: 'error: protocol fault' });
    expect(cut.files.forget).not.toHaveBeenCalled();
  });

  it('keeps the file if the phone took too long to run it', async () => {
    const { go, own, files } = start(phone({ says: '' }));
    await go();
    expect(own()).toMatchObject({ why: 'not-server' });
    files.forget.mockClear();
    const on = phone();
    const shell = on.adb.shell.bind(on.adb);
    on.adb.shell = (id, command, options) =>
      command.endsWith('--version') ? Promise.resolve(no('')) : shell(id, command, options);
    const slow = start(on);
    await slow.go();
    expect(slow.own()).toMatchObject({ why: 'start' });
    expect(slow.files.forget).not.toHaveBeenCalled();
  });

  it('takes another minor version', async () => {
    const { go, own } = start(phone({ says: '17.0.0\n' }));
    await go();
    expect(own()).toEqual({ state: 'on', version: '17.0.0' });
  });

  it('says that the port is in use', async () => {
    const on = phone();
    on.state.busy = true;
    const { go, own } = start(on);
    await go();
    expect(own()).toMatchObject({ state: 'failed', why: 'port', detail: expect.stringContaining('27042') as string });
  });

  it('leaves nothing running if Frida cannot get to it', async () => {
    const on = phone();
    on.state.reached = false;
    const { go, own } = start(on, { startMs: 50 });
    await go();
    expect(own()).toMatchObject({ state: 'failed', why: 'start' });
    expect(on.state.running).toBe(false);
  });

  it('says what could not be copied', async () => {
    const on = phone();
    on.adb.push = () => Promise.resolve(no('adb: error: No space left on device\n'));
    const { go, own } = start(on);
    await go();
    expect(own()).toMatchObject({ why: 'copy', detail: 'adb: error: No space left on device' });
    expect(on.ran.at(-1)).toBe(`rm -f ${PROGRAM}`);
  });

  it('does one thing at a time in each phone', async () => {
    const on = phone();
    const { go } = start(on);
    await Promise.all([go(), go()]);
    expect(on.ran.filter((c) => c.startsWith('exec 3'))).toHaveLength(1);
  });
});

describe('stopping it', () => {
  it('ends it, and can be started again', async () => {
    const on = phone();
    const { servers, go, own } = start(on);
    await go();
    await servers.stop('P');
    expect(on.state.running).toBe(false);
    expect(own()).toEqual({ state: 'off' });
    await go();
    expect(own().state).toBe('on');
    await servers.stopAll();
    expect(on.state.running).toBe(false);
  });

  it('says that it is stopping until it is gone, and starts no other meanwhile', async () => {
    const on = phone();
    const { servers, go, own, look } = start(on);
    await go();
    let seen: () => void = () => undefined;
    look.mockImplementationOnce(() => new Promise((done) => (seen = done)));
    const stopped = servers.stop('P');
    expect(servers.runs('P')).toBe(false);
    expect(own()).toMatchObject({ state: 'busy', step: 'stop' });
    await go();
    expect(on.ran.filter((c) => c.startsWith('exec 3'))).toHaveLength(1);
    await vi.waitFor(() => {
      expect(look).toHaveBeenCalledTimes(2);
    });
    expect(own()).toMatchObject({ state: 'busy', step: 'stop' });
    const twice = servers.stop('P');
    seen();
    await Promise.all([stopped, twice]);
    expect(on.ran.filter((c) => c === 'stop')).toHaveLength(1);
    expect(own()).toEqual({ state: 'off' });
  });

  it('never touches what it did not start', async () => {
    const on = phone();
    const { servers } = start(on);
    await servers.stop('P');
    await servers.stopAll();
    expect(on.ran).toEqual([]);
  });

  it('gives up while the phone asks for root', async () => {
    const on = phone({ root: 'denied' });
    on.state.hangs = `su -c 'id -u'`;
    const { servers, go, own } = start(on);
    const work = go();
    await vi.waitFor(() => {
      expect(on.ran).toContain(on.state.hangs);
    });
    expect(own()).toMatchObject({ state: 'busy', step: 'root' });
    await servers.stop('P');
    await work;
    expect(own()).toEqual({ state: 'off' });
    expect(on.ran).toEqual(['id -u', on.state.hangs]);
  });

  it('gives up while it starts, and leaves nothing running', async () => {
    const on = phone();
    on.state.reached = false;
    const { servers, go, own } = start(on);
    const work = go();
    await vi.waitFor(() => {
      expect(on.state.running).toBe(true);
    });
    await servers.stop('P');
    await work;
    expect(on.state.running).toBe(false);
    expect(own()).toEqual({ state: 'off' });
  });

  it('says that it ended by itself', async () => {
    const on = phone();
    const { go, own, look } = start(on);
    await go();
    look.mockClear();
    on.end();
    expect(own()).toEqual({ state: 'failed', why: 'ended', detail: '' });
    expect(look).toHaveBeenCalledWith('P');
  });
});

describe('getting its file', () => {
  it('says how far it is, but not for each piece', async () => {
    const { servers, files, own } = start(phone());
    const seen: unknown[] = [];
    servers.onChange(() => seen.push(own()));
    files.download.mockImplementation((...args) => {
      const onProgress = args[2] as (done: number, total: number) => void;
      for (let i = 1; i <= 1_000; i++) onProgress(i, 1_000);
      return Promise.resolve({ path, version: '17.31.1', sha256: SUM });
    });
    await servers.download('P', 'arm64-v8a');
    expect(files.download.mock.calls[0]?.slice(0, 2)).toEqual(['arm64-v8a', '17.31.1']);
    expect(seen).toContainEqual({ state: 'busy', step: 'download', done: 1_000, total: 1_000 });
    expect(seen.length).toBeLessThan(110);
    expect(own()).toEqual({ state: 'off' });
  });

  it('says why there is none, and forgets it with the next', async () => {
    const { servers, files, own } = start(phone());
    files.take.mockRejectedValueOnce(new ServerError('other-arch', 'arm64-v8a'));
    await servers.take('P', 'arm64-v8a', '/x');
    expect(own()).toEqual({ state: 'failed', why: 'other-arch', detail: 'arm64-v8a' });
    await servers.take('P', 'arm64-v8a', '/y');
    expect(own()).toEqual({ state: 'off' });
  });

  it('offers what Frida publishes for that phone', () => {
    const { servers } = start(phone());
    expect(servers.of({ id: 'P', arch: 'arm64-v8a' }).offer).toEqual({ version: '17.31.1', arch: 'arm64', megabytes: 25 });
    expect(servers.of({ id: 'P', arch: 'riscv64' }).offer).toBeNull();
    expect(start(phone(), { version: '17.3.0.dev5' }).servers.of({ id: 'P', arch: 'arm64-v8a' }).offer).toBeNull();
    expect(start(phone(), { version: null }).servers.of({ id: 'P', arch: 'arm64-v8a' }).offer).toBeNull();
  });
});
