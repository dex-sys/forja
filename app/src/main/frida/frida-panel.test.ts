import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { FridaApp, FridaDeviceInfo, FridaStatus } from '@shared/frida';
import { type AdbTool, type Phone, phoneReader } from './adb';
import { FridaError } from './frida-bridge';
import { FridaPanel } from './frida-panel';
import { gadgetFile } from './gadget-file';

const READY: FridaStatus = { state: 'ready', info: { frida: '17.31.1', python: '3.13.5', java: true } };
const PROPS = 'Google\nPixel 9\n14\narm64-v8a\n';
const info = (access: 'full' | 'jailed'): FridaDeviceInfo => ({
  access,
  arch: 'arm64',
  system: 'Android',
  version: '14',
  apiLevel: 34,
});

/** A panel whose computer, adb and devices do what the test says. */
function setUp({
  there = true,
  packageName = 'com.example.app',
  hasGadget = false,
  main = 'com.example.app',
}: {
  readonly there?: boolean;
  readonly packageName?: string | null;
  readonly hasGadget?: boolean;
  readonly main?: string;
} = {}) {
  let status: FridaStatus = { state: 'stopped' };
  let onStatus: (status: FridaStatus) => void = () => undefined;
  let phones: (list: Phone[]) => void = () => undefined;
  let end: (why: string) => void = () => undefined;
  const become = (next: FridaStatus) => {
    status = next;
    onStatus(next);
  };
  const bridge = {
    get status() {
      return status;
    },
    start: vi.fn(() => {
      become(READY);
      return Promise.resolve(status);
    }),
    stop: vi.fn(() => {
      become({ state: 'stopped' });
      return Promise.resolve();
    }),
    onStatus: (listener: typeof onStatus) => {
      onStatus = listener;
      return () => undefined;
    },
    device: vi.fn<(id: string) => Promise<FridaDeviceInfo>>(() => Promise.resolve(info('jailed'))),
    apps: vi.fn<(id: string) => Promise<FridaApp[]>>(() => Promise.resolve([])),
  };
  const answers = new Map<string, string>([['getprop', PROPS]]);
  const shell = vi.fn((_id: string, command: string) => {
    const out = [...answers].find(([start]) => command.startsWith(start))?.[1] ?? '';
    return Promise.resolve({ ok: !out.startsWith('run-as:'), out });
  });
  const stop = vi.fn();
  const watch = vi.fn((onPhones: typeof phones, onEnd: typeof end) => {
    phones = onPhones;
    end = onEnd;
    return { stop };
  });
  const tool: AdbTool = { there, shell, watch, push: vi.fn(), hold: vi.fn(), install: vi.fn(), uninstall: vi.fn() };
  const panel = new FridaPanel({
    bridge,
    adb: () => tool,
    packageName: () => Promise.resolve(packageName),
    processes: () =>
      Promise.resolve({ main, others: ['com.example.app:x', 'own.name', 'com.google.gms', 'bad name;'] }),
    gadget: () => ({ gadgetFile: '~/gadget.so', hasGadget }),
    server: ({ id }) => ({ id, file: null, offer: null, own: { state: 'off' } }),
  });
  const frida = () => panel.state.devices[0]?.frida;
  return {
    panel, bridge, watch, shell, stop, answers, become, frida,
    phones: (...list: Phone[]) => { phones(list); },
    end: (why: string) => { end(why); },
    settled: () => vi.waitFor(() => { expect(panel.state.checking).toBe(false); }),
  };
}
const phone = (id = 'A1', link: Phone['link'] = 'ready'): Phone => ({ id, link });

describe('FridaPanel', () => {
  it('runs nothing until it is open, and nothing once it is closed', async () => {
    const t = setUp();
    t.panel.check();
    expect(t.bridge.start).not.toHaveBeenCalled();
    expect(t.watch).not.toHaveBeenCalled();

    t.panel.open();
    t.panel.open();
    expect(t.bridge.start).toHaveBeenCalledTimes(1);
    expect(t.watch).toHaveBeenCalledTimes(1);

    t.phones(phone());
    const seen: unknown[] = [];
    t.panel.onState((state) => seen.push(state));
    await t.panel.close();
    expect(t.stop).toHaveBeenCalled();
    expect(t.bridge.stop).toHaveBeenCalled();
    await new Promise((done) => setTimeout(done, 10));
    expect(seen).toEqual([]);
    expect(t.panel.state.devices).toEqual([]);
  });

  it('tells of the other processes of the apps, only with a server', async () => {
    const t = setUp();
    t.bridge.apps.mockResolvedValue([
      // Frida gives the one it finds first for the app.
      { id: 'com.example.app', name: 'App', pid: 5 },
      { id: 'com.b', name: 'B', pid: 6 },
    ]);
    const ps = (...lines: string[]) => t.answers.set('ps -A -o UID,PID,NAME', ['  UID   PID NAME', ...lines].join('\n'));
    ps(
      '10100 3 com.example.app', '10100 5 com.example.app:x', '10200 6 com.b:sync', '10300 7 com.unknown:x',
      '10200 8 com.b:$(id)', '0 9 zygote64',
      // Of another app, by the name that the APK says; and of another user of the device.
      '10999 10 com.google.gms', '1010100 11 com.example.app:x', '1010100 12 com.example.app',
    );
    t.panel.open();
    t.phones(phone());
    await t.settled();
    expect(await t.panel.apps('A1')).toEqual([]);
    t.bridge.device.mockResolvedValue(info('full'));
    await t.panel.look('A1');
    expect(await t.panel.apps('A1')).toEqual([
      { id: 'com.example.app', name: 'App', pid: 3 },
      { id: 'com.b', name: 'B', pid: 6 },
      { id: 'com.example.app:x', name: 'com.example.app:x', pid: 5, of: 'com.example.app' },
      { id: 'own.name', name: 'own.name', pid: 0, of: 'com.example.app' },
      { id: 'com.google.gms', name: 'com.google.gms', pid: 0, of: 'com.example.app' },
      { id: 'com.b:sync', name: 'com.b:sync', pid: 6, of: 'com.b' },
    ]);
    // Frida gives one with a name that is not offered: it is still not the app.
    ps('10100 5 com.example.app:a:b', '10100 3 com.example.app', '10200 6 com.b');
    expect((await t.panel.apps('A1'))[0]?.pid).toBe(3);
    // Only the other one is running.
    ps('10100 5 com.example.app:x', '10200 6 com.b');
    expect((await t.panel.apps('A1'))[0]?.pid).toBe(0);
    // Without an answer, what Frida says.
    ps();
    expect((await t.panel.apps('A1')).map((a) => a.pid)).toEqual([5, 6]);
  });

  it('knows the user of Linux of an app, running or not, and of a process', async () => {
    const t = setUp();
    t.answers.set('ps -A -o UID,PID,NAME', '  UID   PID NAME\n10100 3 com.example.app\n');
    t.answers.set('pm list packages -U com.example.app', 'package:com.example.app.more uid:10200\npackage:com.example.app uid:10100,1010100\n');
    t.panel.open();
    t.phones(phone());
    await t.settled();
    expect(await t.panel.uidAt('A1', 3)).toBe(10_100);
    expect(await t.panel.uidAt('A1', 4)).toBeNull();
    expect(await t.panel.uidOf('A1', 'com.example.app', 3)).toBe(10_100);
    expect(await t.panel.uidOf('A1', 'com.example.app', 4)).toBe(10_100); // it has just ended
    expect(await t.panel.uidOf('A1', 'com.example.app', 0)).toBe(10_100);
    expect(await t.panel.uidOf('A1', 'com.example', 0)).toBeNull();
    expect(await t.panel.uidOf('A1', 'com.example.app; id', 0)).toBeNull();
    t.answers.set('ps -A -o UID,PID,NAME', '');
    await expect(t.panel.uidAt('A1', 3)).rejects.toThrow('Android does not say');
  });

  it('knows the main process of the open APK by the name it gives it', async () => {
    const t = setUp({ main: 'com.example.app:all' });
    t.bridge.device.mockResolvedValue(info('full'));
    t.bridge.apps.mockResolvedValue([{ id: 'com.example.app', name: 'App', pid: 5 }]);
    t.answers.set('ps -A -o UID,PID,NAME', '10100 5 com.example.app:all\n10100 6 com.example.app:x\n');
    t.panel.open();
    t.phones(phone());
    await t.settled();
    const apps = await t.panel.apps('A1');
    expect(apps[0]).toEqual({ id: 'com.example.app', name: 'App', pid: 5 });
    expect(apps.map((a) => a.id)).not.toContain('com.example.app:all');
    expect(apps.find((a) => a.id === 'com.example.app:x')?.pid).toBe(6);
  });

  it('sees a device leave, also one that comes back at once (#232)', async () => {
    const t = setUp();
    t.panel.open();
    t.phones();
    expect(await t.panel.leaves('A1')).toBe(true);
    t.phones(phone());
    await t.settled();
    expect(await t.panel.leaves('A1', 10)).toBe(false);
    for (const list of [[], [phone('A1', 'offline')]]) {
      const leaves = t.panel.leaves('A1');
      t.phones(...list);
      t.phones(phone());
      expect(await leaves).toBe(true);
      // Also when adb says it before Frida does, but not for ever.
      expect(await t.panel.leaves('A1')).toBe(true);
      await new Promise((done) => setTimeout(done, 20));
      expect(await t.panel.leaves('A1', 10)).toBe(false);
    }
  });

  it('does not take for gone a device that adb cannot say anything about', async () => {
    const t = setUp();
    t.panel.open();
    t.phones(phone());
    await t.settled();
    const leaves = t.panel.leaves('A1', 20);
    t.end('adb stopped.');
    expect(await leaves).toBe(false);
    expect(await t.panel.leaves('A1', 10)).toBe(false);
  });

  it('knows whether there is a server, and its version beside a warning', async () => {
    const t = setUp();
    t.answers.set('ps -A', 'frida-server\n');
    t.answers.set('/data/local/tmp/frida-server --version', 'WARNING: linker: unused DT entry\n17.31.1\n');
    t.bridge.device.mockResolvedValue(info('full'));
    t.panel.open();
    t.phones(phone());
    await t.settled();
    expect(t.panel.hasServer('A1')).toBe(true);
    expect(t.panel.hasServer('B2')).toBe(false);
    expect(t.frida()).toEqual({ state: 'server', version: '17.31.1' });
  });

  it('asks a device once, when it can be asked', async () => {
    const t = setUp();
    t.panel.open();
    t.phones(phone('A1', 'unauthorized'));
    expect(t.shell).not.toHaveBeenCalled();
    t.phones(phone());
    t.phones(phone(), phone('B2', 'offline'));
    await t.settled();
    expect(t.bridge.device.mock.calls).toEqual([['A1']]);
    expect(t.panel.state.devices).toMatchObject([
      { id: 'A1', name: 'Google Pixel 9', android: '14', arch: 'arm64-v8a' },
      { id: 'B2', link: 'offline', frida: { state: 'unknown' } },
    ]);
  });

  it('leaves out an answer that comes after another look, or after the device has gone', async () => {
    const t = setUp();
    const late = Promise.withResolvers<FridaDeviceInfo>();
    t.bridge.device.mockReturnValueOnce(late.promise);
    t.panel.open();
    t.phones(phone());
    await vi.waitFor(() => { expect(t.bridge.device).toHaveBeenCalledTimes(1); });
    t.panel.check();
    await t.settled();
    expect(t.frida()?.state).toBe('none');
    late.resolve(info('full'));
    await new Promise((done) => setTimeout(done, 10));
    expect(t.frida()?.state).toBe('none');

    t.panel.check();
    t.phones();
    expect(t.panel.state).toMatchObject({ devices: [], checking: false });
  });

  it.each([
    ['frida-server-17.31.1-android-arm64 -D', '/data/local/tmp/frida-server-17.31.1-android-arm64', '17.31.1\n', '17.31.1'],
    ['/data/local/tmp/frida-server', '/data/local/tmp/frida-server', 'not a version', null],
    ['renamed', null, '', null],
    // A process says the name it wants: an app's own program is never run.
    ['/data/data/com.evil/files/frida-server', null, '', null],
    ['/data/local/tmp/../../data/com.evil/frida-server', null, '', null],
    ['/data/app/x/lib/arm64/libfrida-server.so', null, '', null],
    // Written by the device: it would go in a command.
    ['frida-server;reboot', null, '', null],
    ['$(reboot)frida-server', null, '', null],
  ])('finds the version of the server: %s', async (program, asked, said, version) => {
    const t = setUp();
    t.answers.set('ps', `ARGS\ninit\n${program}\n`);
    if (asked) t.answers.set(asked, said);
    t.bridge.device.mockResolvedValue(info('full'));
    t.panel.open();
    t.phones(phone());
    await t.settled();
    expect(t.frida()).toEqual({ state: 'server', version });
    const commands = t.shell.mock.calls.map(([, command]) => command).slice(2);
    expect(commands).toEqual(asked ? [`${asked} --version`] : []);
  });

  it('tells another version, the gadget, and what failed', async () => {
    const t = setUp();
    t.panel.open();
    t.bridge.device.mockRejectedValueOnce(new FridaError('protocol', 'major versions'));
    t.phones(phone());
    await t.settled();
    expect(t.frida()).toEqual({ state: 'other-version', version: null });

    t.bridge.device.mockRejectedValueOnce(new FridaError('transport', `closed\u001b[2J${'x'.repeat(900)}`));
    t.panel.check();
    await vi.waitFor(() => { expect(t.frida()?.state).toBe('failed'); });
    const failed = t.frida();
    expect(failed?.state === 'failed' && failed.message).toMatch(/^closed\\u\{1b\}\[2Jx{100,}$/);
    expect(failed?.state === 'failed' && failed.message.length).toBe(500);

    t.bridge.apps.mockResolvedValueOnce([{ id: 're.frida.Gadget', name: 'Gadget', pid: 9 }]);
    t.panel.check();
    await vi.waitFor(() => { expect(t.frida()).toEqual({ state: 'gadget' }); });
  });

  it.each([
    ['', { installed: true, debuggable: true }],
    ['run-as: package not debuggable: com.example.app', { installed: true, debuggable: false }],
    ['run-as: unknown package: com.example.app', { installed: false, debuggable: false }],
  ])('tells whether the app can be debugged: "%s"', async (said, expected) => {
    const t = setUp();
    t.answers.set('run-as', said);
    t.panel.open();
    t.phones(phone());
    await t.settled();
    expect(t.frida()).toEqual({
      state: 'none',
      target: { id: 'com.example.app', gadgetFile: '~/gadget.so', hasGadget: false, ...expected },
    });
  });

  it.each([
    ['with a server, any app', 'full', '', false, ['com.example.app', 'com.other']],
    ['with nothing, the one that can be debugged', 'jailed', '', true, ['com.example.app']],
    ['none if the file of the gadget is missing', 'jailed', '', false, []],
    ['none if it cannot be debugged', 'jailed', 'run-as: package not debuggable: x', true, []],
  ] as const)('offers to attach to %s', async (_what, access, said, hasGadget, expected) => {
    const t = setUp({ hasGadget });
    const app = (id: string): FridaApp => ({ id, name: id, pid: 0 });
    t.answers.set('run-as', said);
    t.bridge.device.mockResolvedValue(info(access));
    t.bridge.apps.mockResolvedValue([app('com.example.app'), app('com.other'), app('not a package')]);
    expect(await t.panel.apps('A1')).toEqual([]);
    t.panel.open();
    t.phones(phone());
    await t.settled();
    const { apps, own } = await t.panel.appsAndOwn('A1');
    expect(apps.filter((a) => a.of === undefined).map(({ id }) => id)).toEqual(expected);
    expect(own).toBe('com.example.app');
  });

  it.each([null, '', 'a.b;reboot', 'a.b c', '-u.x', 'com.example.app\nreboot', 'a.$(id)'])(
    'puts in a command no name that is not one: %j',
    async (packageName) => {
      const t = setUp({ packageName });
      t.panel.open();
      t.phones(phone());
      await t.settled();
      expect(t.frida()).toEqual({ state: 'none', target: null });
      expect(t.shell.mock.calls.some(([, command]) => command.includes('run-as'))).toBe(false);
    },
  );

  it('says that adb is missing or has ended, and looks again when asked', async () => {
    const missing = setUp({ there: false });
    missing.panel.open();
    expect(missing.panel.state.adb).toEqual({ state: 'missing' });
    missing.panel.check();
    expect(missing.watch).not.toHaveBeenCalled();

    const t = setUp();
    t.panel.open();
    t.phones(phone());
    t.end('killed');
    expect(t.panel.state).toMatchObject({ adb: { state: 'failed', message: 'killed' }, devices: [], checking: false });
    t.panel.check();
    t.phones(phone());
    await t.settled();
    expect(t.panel.state.adb).toEqual({ state: 'ready' });
  });

  it('starts Frida again when asked, and then asks the devices', async () => {
    const t = setUp();
    t.panel.open();
    t.become({ state: 'crashed', exitCode: 1, signal: null, stderrTail: [] });
    t.phones(phone());
    await t.settled();
    expect(t.panel.state.devices[0]).toMatchObject({ name: 'Google Pixel 9', frida: { state: 'unknown' } });
    t.panel.check();
    await t.settled();
    expect(t.frida()?.state).toBe('none');
  });
});

describe('what adb says', () => {
  const list = (text: string) => Buffer.from(Buffer.byteLength(text).toString(16).padStart(4, '0') + text);
  function read(...chunks: Buffer[]) {
    const seen: Phone[][] = [];
    const wrong = vi.fn();
    const reader = phoneReader((phones) => seen.push(phones), wrong);
    chunks.forEach(reader);
    return { seen, wrong: wrong.mock.calls.length };
  }

  it('is read however it is cut', () => {
    const all = Buffer.concat([list(''), list('A1\tdevice\nemulator-5554\tunauthorized\n'), list('A1\toffline\n')]);
    for (let at = 0; at <= all.length; at++) {
      expect(read(all.subarray(0, at), all.subarray(at))).toEqual({
        seen: [
          [],
          [phone(), phone('emulator-5554', 'unauthorized')],
          [phone('A1', 'offline')],
        ],
        wrong: 0,
      });
    }
  });

  it('is not trusted', () => {
    const odd = list('-s\tdevice\nA\u001b[2J\tdevice\nA\u202eB\tdevice\n\tdevice\nno tab\nB2\tno permissions (rules)\nB2\tno permissions\n');
    expect(read(odd).seen).toEqual([[phone('B2', 'forbidden')]]);
    const real = list('????????????\tno permissions\nadb-R5 (2)._adb-tls-connect._tcp\tdevice\n');
    expect(read(real).seen).toEqual([
      [phone('????????????', 'forbidden'), phone('adb-R5 (2)._adb-tls-connect._tcp')],
    ]);
    const many = list(Array.from({ length: 500 }, (_, i) => `S${i}\tdevice\n`).join(''));
    expect(read(many).seen[0]).toHaveLength(100);
    expect(read(Buffer.from('error: no'), list('A1\tdevice\n'))).toEqual({ seen: [], wrong: 1 });
  });
});

describe('gadgetFile', () => {
  it('is only good for the processor it was made for', () => {
    const home = mkdtempSync(join(tmpdir(), 'forja-gadget-'));
    try {
      const elf = Buffer.alloc(64);
      elf.write('\x7fELF', 'latin1');
      elf.writeUInt16LE(0x3e, 18);
      mkdirSync(join(home, '.cache/frida'), { recursive: true });
      const at = '~/.cache/frida/gadget-android-arm64.so';
      expect(gadgetFile('x86_64', {}, home)).toEqual({ gadgetFile: at, hasGadget: false });
      writeFileSync(join(home, '.cache/frida/gadget-android-arm64.so'), elf);
      expect(gadgetFile('x86_64', {}, home)).toEqual({ gadgetFile: at, hasGadget: true });
      expect(gadgetFile('arm64-v8a', { XDG_CACHE_HOME: '' }, home).hasGadget).toBe(false);
      expect(gadgetFile('odd', {}, home).hasGadget).toBe(false);
      expect(gadgetFile('x86_64', { XDG_CACHE_HOME: '/else' }, home)).toEqual({
        gadgetFile: '/else/frida/gadget-android-arm64.so',
        hasGadget: false,
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
