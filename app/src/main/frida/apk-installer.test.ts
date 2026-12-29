import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FridaOnDevice, PanelDevice } from '@shared/frida';
import type { ShellAnswer } from './adb';
import { ApkInstaller } from './apk-installer';
import { parseInstallArgs } from './args';

const AAPT = fileURLToPath(new URL('../../../e2e/fixtures/patch/aapt', import.meta.url));
const badging = (id: string) => `package: name='${id}' versionCode='2' versionName='1.2'\napplication-label:'Example'`;
const ID = 'com.example';
const ok = (out = ''): ShellAnswer => ({ ok: true, out });
const failure = (why: string): ShellAnswer => ({
  ok: false,
  out: `Performing Streamed Install\nadb: failed to install /x/app.apk: Failure [${why}]\n`,
});
const CLASH = failure(`INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package ${ID} signatures do not match newer version; ignoring!`);

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'forja install-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function setUp(says: { badging?: string; manifest?: string } = {}) {
  const told = join(dir, 'told.json');
  writeFileSync(told, JSON.stringify({ badging: badging(ID), ...says }));
  const file = join(dir, "-r; it's $(id).apk");
  writeFileSync(file, 'the apk');
  const ran: string[] = [];
  const phone = {
    install: (): Promise<ShellAnswer> | ShellAnswer => ok('Performing Streamed Install\nSuccess\n'),
    uninstall: ok('Success\n') as ShellAnswer | Promise<ShellAnswer>,
    screens: `1 activities found:\n  Activity #0:\n    priority=0\n    ${ID}/com.example.Main$One\n`,
    start: ok('Starting: Intent { }\n'),
    /** What there is of Frida each time it is looked at; the last one stays. */
    frida: [{ state: 'none', target: null }, { state: 'gadget' }] as (FridaOnDevice | null)[],
    running: '42\n',
  };
  let installed = '';
  const installer = new ApkInstaller({
    adb: () => ({
      there: true,
      install: (id, apk, signal) => {
        ran.push(`install ${id}`);
        installed = readFileSync(apk, 'utf8');
        expect(apk.endsWith('/app.apk')).toBe(true);
        return Promise.race([
          Promise.resolve(phone.install()),
          new Promise<ShellAnswer>((done) => {
            signal.addEventListener('abort', () => { done({ ok: false, out: '' }); });
          }),
        ]);
      },
      uninstall: (id, name) => {
        ran.push(`uninstall ${id} ${name}`);
        return Promise.resolve(phone.uninstall);
      },
      shell: (_id, command) => {
        ran.push(command);
        if (command.startsWith('pidof')) return Promise.resolve(ok(phone.running));
        return Promise.resolve(command.startsWith('am ') ? phone.start : ok(phone.screens));
      },
    }),
    aapt: () => AAPT,
    folder: join(dir, 'work'),
    env: { ...process.env, FORJA_FAKE_PATCH: told },
    look: () => {
      const frida = phone.frida.length > 1 ? phone.frida.shift() : phone.frida[0];
      return Promise.resolve(frida ? ({ id: 'P', frida } as PanelDevice) : undefined);
    },
    wait: () => Promise.resolve(),
  });
  return {
    installer, phone, ran, file,
    work: () => installer.state.work,
    installed: () => installed,
    rooms: () => (existsSync(join(dir, 'work')) ? readdirSync(join(dir, 'work')) : []),
  };
}

describe('ApkInstaller', () => {
  it('says what the APK is, and installs the copy that it looked at', async () => {
    const t = setUp();
    await t.installer.look(t.file);
    expect(t.installer.state).toEqual({
      looking: false,
      apk: { file: "-r; it's $(id).apk", id: ID, name: 'Example', version: '1.2' },
      problem: null,
      work: { state: 'off' },
    });
    expect(t.ran).toEqual([]);
    writeFileSync(t.file, 'another one');
    await t.installer.install('P');
    expect(t.work()).toEqual({ state: 'installed', device: 'P' });
    expect(t.installed()).toBe('the apk');
    await t.installer.close();
    expect(t.rooms()).toEqual([]);
  });

  it.each(['a.b; reboot', '$(reboot).a', '-k.a', 'one', 'a.b\u202e'])(
    'does nothing with an APK whose package is %j',
    async (id) => {
      const t = setUp({ badging: `package: name="${id}" name='${id}'` });
      await t.installer.look(t.file);
      expect(t.installer.state).toMatchObject({ apk: null, problem: { why: 'unreadable' } });
      await t.installer.install('P');
      expect(t.ran).toEqual([]);
      expect(t.rooms()).toEqual([]);
    },
  );

  it('does not install a part of an app', async () => {
    const t = setUp({ manifest: 'A: android:requiredSplitTypes(0x0101064e)="base__abi"' });
    await t.installer.look(t.file);
    expect(t.installer.state).toMatchObject({ apk: { id: ID }, problem: { why: 'split' } });
    await t.installer.install('P');
    expect(t.ran).toEqual([]);
  });

  it.each([
    [CLASH, 'signature', true],
    [failure('INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package com.other signatures do not match previously installed version; ignoring!'), 'signature', false],
    // The APK itself is badly signed: without the one there it would not go in either.
    [failure('INSTALL_PARSE_FAILED_INCONSISTENT_CERTIFICATES: Failed collecting certificates: /x/base.apk has mismatched certificates at entry a'), 'refused', false],
    [failure(`INSTALL_PARSE_FAILED_INCONSISTENT_CERTIFICATES: Package ${ID} signatures do not match`), 'signature', true],
    [{ ok: false, out: "Exception occurred while executing 'install':\nandroid.os.ParcelableException: java.io.IOException: Requested internal only, but not enough space\n\tat com.android.server.pm.X(X.java:1)\n" }, 'space', false],
    [failure('INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected: Update version code 1 is older than current 2'), 'older', true],
    [failure('INSTALL_FAILED_INSUFFICIENT_STORAGE'), 'space', false],
    [failure('INSTALL_FAILED_USER_RESTRICTED: Install canceled by user'), 'blocked', false],
    [failure('INSTALL_FAILED_VERIFICATION_FAILURE'), 'blocked', false],
    [failure('INSTALL_FAILED_OLDER_SDK: Requires newer sdk version #35 (current version is #34)'), 'system', false],
    [failure('INSTALL_FAILED_NO_MATCHING_ABIS: Failed to extract native libraries, res=-113'), 'processors', false],
    [failure('INSTALL_PARSE_FAILED_NOT_APK'), 'refused', false],
    [{ ok: false, out: "adb: device 'P' not found\n" }, 'gone', false],
    [{ ok: false, out: '', late: true }, 'slow', false],
    // An old adb says that all went well.
    [{ ok: true, out: '\tpkg: /data/local/tmp/app.apk\nFailure [INSTALL_FAILED_INSUFFICIENT_STORAGE]\n' }, 'space', false],
  ] as const)('says why Android refuses it: %j', async (answer, why, replace) => {
    const t = setUp();
    await t.installer.look(t.file);
    t.phone.install = () => answer;
    await t.installer.install('P');
    expect(t.work()).toMatchObject({ state: 'failed', why, replace, removed: false, installed: false });
  });

  it('uninstalls only what Android has refused it for, and in that device', async () => {
    const t = setUp();
    await t.installer.look(t.file);
    await t.installer.replace('P');
    t.phone.install = () => failure('INSTALL_FAILED_INSUFFICIENT_STORAGE');
    await t.installer.install('P');
    await t.installer.replace('P');
    t.phone.install = () => CLASH;
    await t.installer.install('P');
    await t.installer.replace('Q');
    expect(t.ran.filter((r) => r.startsWith('uninstall'))).toEqual([]);

    t.phone.install = () => ok('Success\n');
    await t.installer.replace('P');
    expect(t.ran.slice(-2)).toEqual([`uninstall P ${ID}`, 'install P']);
    expect(t.work()).toEqual({ state: 'installed', device: 'P' });
  });

  it('says so when the one there is gone and the new one is not in', async () => {
    const t = setUp();
    await t.installer.look(t.file);
    t.phone.install = () => CLASH;
    await t.installer.install('P');
    t.phone.uninstall = { ok: false, out: 'Failure [DELETE_FAILED_DEVICE_POLICY_MANAGER]\n' };
    await t.installer.replace('P');
    expect(t.work()).toMatchObject({ why: 'kept', detail: 'DELETE_FAILED_DEVICE_POLICY_MANAGER', removed: false });

    await t.installer.install('P');
    t.phone.uninstall = ok('Success\n');
    t.phone.install = () => failure('INSTALL_FAILED_INSUFFICIENT_STORAGE');
    await t.installer.replace('P');
    expect(t.work()).toMatchObject({ why: 'space', removed: true });
  });

  it('does not know how an uninstall without an answer ended, and quitting does not wait for it', async () => {
    const t = setUp();
    await t.installer.look(t.file);
    t.phone.install = () => CLASH;
    await t.installer.install('P');
    t.phone.uninstall = { ok: false, out: '', late: true };
    await t.installer.replace('P');
    expect(t.work()).toMatchObject({ why: 'unsure', replace: false });

    await t.installer.install('P');
    t.phone.uninstall = new Promise<ShellAnswer>(() => undefined);
    void t.installer.replace('P');
    await t.installer.close();
    expect(t.work()).toMatchObject({ state: 'busy', step: 'uninstall' });
  });

  it('is given up, and leaves nothing behind', async () => {
    const t = setUp();
    await t.installer.look(t.file);
    t.phone.install = () => new Promise(() => undefined);
    void t.installer.install('P');
    expect(t.work()).toEqual({ state: 'busy', device: 'P', step: 'install' });
    await t.installer.cancel();
    expect(t.work()).toMatchObject({ state: 'failed', why: 'cancelled' });
    void t.installer.install('P');
    await t.installer.close();
    expect(t.rooms()).toEqual([]);
    expect(t.installer.state.apk).toBeNull();
  });

  describe('opening it', () => {
    async function installed() {
      const t = setUp();
      await t.installer.look(t.file);
      await t.installer.install('P');
      t.ran.length = 0;
      return t;
    }

    it('waits until Frida can go into it', async () => {
      const t = await installed();
      t.phone.frida = [{ state: 'none', target: null }, { state: 'none', target: null }, { state: 'gadget' }];
      await t.installer.open('P');
      expect(t.ran.at(-1)).toBe(`am start -n '${ID}/com.example.Main$One'`);
      expect(t.work()).toEqual({ state: 'open', device: 'P', app: 're.frida.Gadget', how: 'attach' });
    });

    it('leaves it to frida-server where there is one', async () => {
      const t = await installed();
      t.phone.frida = [{ state: 'server', version: null }];
      await t.installer.open('P');
      expect(t.ran).toEqual([]);
      expect(t.work()).toEqual({ state: 'open', device: 'P', app: ID, how: 'open' });
    });

    it.each([
      ["com.example/a'; reboot; '", 'no-screen'],
      ['android/com.android.internal.app.ResolverActivity', 'no-screen'],
      ['com.example.other/.Main', 'no-screen'],
      ['No activities found', 'no-screen'],
    ])('does not open the screen %j', async (screens, why) => {
      const t = await installed();
      t.phone.screens = screens;
      await t.installer.open('P');
      expect(t.ran.some((r) => r.startsWith('am '))).toBe(false);
      expect(t.work()).toMatchObject({ state: 'failed', why, installed: true });
    });

    it.each<FridaOnDevice>([
      { state: 'unknown' },
      { state: 'other-version', version: '16.7.19' },
      { state: 'failed', message: 'no' },
    ])('does not open it if Frida could not go in: $state', async (frida) => {
      const t = await installed();
      t.phone.frida = [frida];
      await t.installer.open('P');
      expect(t.ran).toEqual([]);
      expect(t.work()).toMatchObject({ why: 'not-ready', installed: true });
    });

    it('says what went wrong, and lets it be tried again', async () => {
      const t = await installed();
      t.phone.frida = [{ state: 'gadget' }];
      // Not that it says something: only a number is a process.
      t.phone.running = '/system/bin/sh: pidof: not found\n';
      await t.installer.open('P');
      expect(t.work()).toMatchObject({ why: 'other-gadget', installed: true });

      t.phone.frida = [{ state: 'none', target: null }];
      t.phone.running = '';
      await t.installer.open('P');
      expect(t.work()).toMatchObject({ why: 'closed' });

      t.phone.running = '42\n';
      await t.installer.open('P');
      expect(t.work()).toMatchObject({ why: 'no-frida' });

      t.phone.start = ok('Starting: Intent { }\nError type 3\nError: Activity class does not exist.\n');
      await t.installer.open('P');
      expect(t.work()).toMatchObject({ why: 'not-opened', detail: 'Error: Activity class does not exist.' });

      t.phone.frida = [null];
      await t.installer.open('P');
      expect(t.work()).toMatchObject({ why: 'gone' });
    });
  });
});

describe('parseInstallArgs', () => {
  it('takes only what the window may ask', () => {
    expect(parseInstallArgs([{ do: 'look', file: '/etc/passwd' }])).toEqual([{ do: 'look' }]);
    expect(parseInstallArgs([{ do: 'replace', device: 'P', id: 'com.bank' }])).toEqual([{ do: 'replace', device: 'P' }]);
    for (const wrong of [[], [null], [{ do: 'install' }], [{ do: 'open', device: '' }], [{ do: 'rm', device: 'P' }]]) {
      expect(() => parseInstallArgs(wrong)).toThrow();
    }
  });
});
