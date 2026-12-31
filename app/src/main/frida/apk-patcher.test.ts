import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLook } from './apk-look';
import { ApkPatcher } from './apk-patcher';
import { parsePatchArgs, parsePatchLookArgs } from './args';
import { APKTOOL_SAYS } from './patch-progress';
import { findPatchTools, isSafeApktool, shims } from './patch-tools';
import { ServerFiles } from './server-file';
import { versionIn } from './version';
import { sha256InZip } from './zip-entry';

const FAKES = fileURLToPath(new URL('../../../e2e/fixtures/patch', import.meta.url));
const BADGING = `package: name='com.example' versionCode='1'\nlaunchable-activity: name='com.example.Main'  label=''`;
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

function library(machine = 0xb7, more = ''): Buffer {
  const header = Buffer.alloc(64);
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  header.writeUInt16LE(3, 16);
  header.writeUInt16LE(machine, 18);
  return Buffer.concat([header, Buffer.from(`${more} gadget`)]);
}

let dir: string;
beforeEach(() => {
  // A name that a shell would take apart.
  dir = mkdtempSync(join(tmpdir(), "forja it's $HOME-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function setUp({ version = '17.31.1', first = '/nowhere', apktool = '3.0.3', minFree = 0, ...says }: Record<string, unknown> & { first?: string; version?: string | null; apktool?: string; minFree?: number } = {}) {
  const apk = join(dir, 'mine.apk');
  const told = join(dir, 'told.json');
  const tell = (what: object) => {
    writeFileSync(told, JSON.stringify({ badging: BADGING, ...what }));
  };
  tell(says);
  writeFileSync(apk, 'the original');
  const files = new ServerFiles({
    part: 'gadget',
    folder: join(dir, 'gadgets'),
    unpack: () => Promise.reject(new Error('no')),
  });
  const patcher = new ApkPatcher({
    apk: () => apk,
    files,
    folder: join(dir, 'work'),
    env: { ...process.env, PATH: [first, FAKES, process.env.PATH ?? ''].join(':'), FORJA_FAKE_PATCH: told, FORJA_FAKE_APKTOOL: apktool },
    home: join(dir, 'home'),
    version: () => version,
    minFree,
  });
  const gadget = join(dir, 'frida-gadget-17.31.1-android-arm64.so');
  writeFileSync(gadget, library());
  return {
    apk, files, patcher, gadget, tell,
    to: join(dir, 'out.apk'),
    args: () => JSON.parse(readFileSync(`${told}.args`, 'utf8')) as string[],
    look: async (arch: string | null = 'arm64-v8a') => {
      await patcher.look(arch);
      return patcher.state.plan;
    },
    work: () => (existsSync(join(dir, 'work')) ? readdirSync(join(dir, 'work')) : []),
  };
}
const START = { abi: 'arm64-v8a', wait: false, certificates: false, together: false } as const;

describe('what is known of an APK', () => {
  it('reads what aapt says', () => {
    expect(readLook(`${BADGING}\nuses-permission: name='android.permission.INTERNET'\nnative-code: 'x86' 'arm64-v8a'\nalt-native-code: 'armeabi-v7a'`, '')).toEqual({
      id: 'com.example',
      label: '',
      version: '',
      split: false,
      launcher: true,
      named: true,
      internet: true,
      processes: false,
      abis: ['x86', 'arm64-v8a', 'armeabi-v7a'],
    });
    expect(readLook(`package: name='a.b' versionCode='3' versionName='1.2'\napplication-label:'It\\'s mine'`, '')).toEqual({ id: 'a.b', label: "It's mine", version: '1.2', split: false, launcher: false, named: true, internet: false, processes: false, abis: [] });
    expect(readLook(`package: name='a.b'`, `E: category\n A: android:name(0x01010003)="android.intent.category.LAUNCHER"`).launcher).toBe(true);
  });

  it('knows that something runs in another process, whatever the attribute is called', () => {
    for (const line of [
      '      A: android:process(0x01010011)=":preview" (Raw: ":preview")',
      '      A: x(0x01010011)=":preview"',
      '      A: http://schemas.android.com/apk/res/android:process(0x01010011)=":preview"',
    ]) expect(readLook(BADGING, `    E: service (line=3)\n${line}`).processes).toBe(true);
    // Nothing to Android: without its number, of something else, or only a text.
    for (const manifest of [
      'E: service (line=3)\n A: process=":x"',
      'E: service (line=3)\n A: android:name(0x01010003)="(0x01010011)"',
      'E: service (line=3)\n E: meta-data (line=4)\n A: android:process(0x01010011)=":x"',
    ]) expect(readLook(BADGING, manifest).processes).toBe(false);
  });

  it.each([
    [`package: name='a.b' split='config.arm64_v8a'`, ''],
    [BADGING, '    A: android:isSplitRequired(0x01010591)=(type 0x12)0xffffffff'],
    [BADGING, '    A: android:requiredSplitTypes(0x0101064e)="base__abi" (Raw: "base__abi")'],
    [BADGING, '      A: android:name(0x01010003)="com.android.vending.splits.required" (Raw: "…")'],
  ])('knows a part of an app (%s, %s)', async (badging, manifest) => {
    expect(readLook(badging, manifest).split).toBe(true);
    expect(await setUp({ badging, manifest }).look()).toMatchObject({ problem: { why: 'split' }, choices: [] });
  });

  it.each([
    [`package: name='a.b'\nlaunchable-activity: name='/opt/project.Main'  label=''`, ''],
    [`package: name='a.b'\nlaunchable-activity: name='a.Main'  label=''\nlaunchable-activity: name='/x'  label=''`, ''],
    [`package: name='a.b'`, '  A: android:targetActivity(0x01010202)="/opt/p.Main" (Raw: "/opt/p.Main")\n "android.intent.category.LAUNCHER"'],
    [`package: name='a.b'`, '  A: http://schemas.android.com/apk/res/android:targetActivity(0x01010202)="/x" (Raw: "/x")\n "android.intent.category.LAUNCHER"'],
    [`package: name='a.b'`, '  A: android:targetActivity(0x01010202)="a\n/x" (Raw: "a\n/x")\n "android.intent.category.LAUNCHER"'],
    // `apktool` calls it by its number, whatever its name is in the APK.
    [`package: name='a.b'`, '  A: android:foo(0x01010202)="/x" (Raw: "/x")\n "android.intent.category.LAUNCHER"'],
    [`package: name='a.b'`, '  A: android:f(o=o\n(0x01010202)="/x" (Raw: "/x")\n "android.intent.category.LAUNCHER"'],
  ])('refuses a first screen whose name is not of a class: %s %s', async (badging, manifest) => {
    expect(readLook(badging, manifest).named).toBe(false);
    const t = setUp({ badging, manifest });
    expect((await t.look())?.problem?.why).toBe('unreadable');
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'unreadable' });
  });

  it('takes the usual names of a first screen', () => {
    const manifest = '  A: android:targetActivity(0x01010202)="com.example.Año$In_1" (Raw: "com.example.Año$In_1")';
    expect(readLook(BADGING, manifest).named).toBe(true);
    const link = '  A: android:value(0x01010024)="myapp://open?targetActivity=Home" (Raw: "myapp://open?targetActivity=Home")';
    expect(readLook(BADGING, `${manifest}\n${link}`).named).toBe(true);
  });

  it('is not held by a name of a million line breaks', () => {
    const breaks = '\n'.repeat(1_000_000);
    const before = performance.now();
    readLook(`${BADGING}${breaks}`, `E: ${breaks}x`);
    expect(versionIn(`${breaks}x`)).toBeNull();
    expect(performance.now() - before).toBeLessThan(2_000);
    expect(versionIn('WARNING: linker\r\n17.31.1\r\n')).toBe('17.31.1');
  });

  it.each([
    ['3.0.3', true], ['3.0.2', true], ['3.0.1', false], ['3.0.0', false], ['3.1.0', true], ['2.12.1', true], ['2.9.2', true],
    ['2.9.1', false], ['2.9', false], ['2.7.0', false], ['2.7.0-dirty', false], ['2.7.0+dfsg-6', false], ['2.7.0+dfsg-6ubuntu1', false], ['2.7.0+dfsg-6+deb12u1', true],
    ['2.7.0+dfsg-7', true], ['2.7.0+dfsg-7.2', true], ['2.7.0+dfsg-10', true], ['2.6.0-dirty', false], ['4.0.0', true], ['', false], ['1.99.9', false],
  ])('knows an apktool that writes out of its folder: %s', async (version, safe) => {
    expect(isSafeApktool(version)).toBe(safe);
    if (version === '' || version === '2.9.1') {
      expect((await setUp({ apktool: version || 'who knows' }).look())?.problem).toEqual({ why: 'apktool', detail: version });
    }
  });

  it('looks at the apktool again when it starts: it may be another', async () => {
    const first = join(dir, 'first');
    const t = setUp({ first });
    await t.files.take('arm64-v8a', t.gadget, '17.31.1', new AbortController().signal);
    expect((await t.look())?.problem).toBeNull();
    mkdirSync(first);
    writeFileSync(join(first, 'apktool'), '#!/bin/sh\necho 2.9.1\n', { mode: 0o755 });
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'apktool', detail: '2.9.1' });
    expect(existsSync(t.to)).toBe(false);
  });

  it('says why it cannot be patched, before starting', async () => {
    expect((await setUp({ badging: `package: name='a.b'` }).look())?.problem?.why).toBe('no-launcher');
    expect((await setUp({ badging: undefined }).look())?.problem).toEqual({
      why: 'unreadable',
      detail: 'ERROR: dump failed because no AndroidManifest.xml found',
    });
    expect((await setUp({ badging: `${BADGING}\nnative-code: 'mips'` }).look())?.problem).toEqual({ why: 'processors', detail: 'mips' });
  });

  it.each([
    ['', 'arm64-v8a', ['arm64-v8a', 'x86_64', 'armeabi-v7a', 'x86'], 'arm64-v8a'],
    ['', null, ['arm64-v8a', 'x86_64', 'armeabi-v7a', 'x86'], 'arm64-v8a'],
    // With a folder of its processor, Android would not look in the other: the app would lose its own.
    [`\nnative-code: 'armeabi-v7a'`, 'arm64-v8a', ['armeabi-v7a'], 'armeabi-v7a'],
    [`\nnative-code: 'x86' 'armeabi-v7a'`, 'arm64-v8a', ['armeabi-v7a', 'x86'], 'armeabi-v7a'],
    [`\nnative-code: 'x86_64' 'arm64-v8a'`, 'x86_64', ['arm64-v8a', 'x86_64'], 'x86_64'],
  ])('offers the processors of its libraries (%s, for %s)', async (native, arch, abis, suggested) => {
    const plan = await setUp({ badging: BADGING + native }).look(arch);
    expect(plan?.choices.map((c) => c.abi)).toEqual(abis);
    expect(plan?.suggested).toBe(suggested);
  });
});

describe('the gadget', () => {
  it('is the one of Forja, or else the one that objection had', async () => {
    const t = setUp();
    const of = async () => (await t.look())?.choices[0]?.gadget;
    expect(await of()).toBeNull();
    const kept = join(dir, 'home', '.objection');
    mkdirSync(join(kept, 'android', 'arm64-v8a'), { recursive: true });
    writeFileSync(join(kept, 'android', 'arm64-v8a', 'libfrida-gadget.so'), library());
    writeFileSync(join(kept, 'gadget_versions'), '{"android_arm64-v8a": "16.7.19"}');
    // Frida would not talk to it.
    expect(await of()).toBeNull();
    writeFileSync(join(kept, 'gadget_versions'), '{"android_arm64-v8a": "17.32.1"}');
    expect(await of()).toEqual({ version: '17.32.1', from: 'objection' });
    await t.patcher.take('arm64-v8a', t.gadget);
    expect(t.patcher.state.plan?.choices[0]?.gadget).toEqual({ version: '17.31.1', from: 'forja' });
  });

  it('is refused if it is of another version, another processor, or a server', async () => {
    const t = setUp();
    await t.look();
    const why = async (name: string, data: Buffer) => {
      writeFileSync(join(dir, name), data);
      await t.patcher.take('arm64-v8a', join(dir, name));
      const { work } = t.patcher.state;
      return work.state === 'failed' ? work.why : work.state;
    };
    expect(await why('frida-gadget-16.7.19-android-arm64.so', library())).toBe('other-version');
    expect(await why('a.so', library(62))).toBe('other-arch');
    expect(await why('b.so', library(0xb7, '/system/bin/linker64'))).toBe('not-gadget');
    expect(await why('c.so', Buffer.from('text'))).toBe('not-gadget');
    expect(await why('d.so', library())).toBe('off');
  });
});

describe('patching', () => {
  const ready = async (says: object = {}) => {
    const t = setUp({ ...says });
    await t.look();
    await t.patcher.take('arm64-v8a', t.gadget);
    return t;
  };

  it('stops before the disk is full', async () => {
    const t = setUp({ does: 'slow', minFree: Number.MAX_SAFE_INTEGER });
    await t.look();
    await t.patcher.take('arm64-v8a', t.gadget);
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'file', detail: 'The disk is almost full.' });
    expect(t.work()).toEqual([]);
  });

  it('leaves the patched copy where it is told, and the original as it was', async () => {
    const t = await ready();
    const steps: string[] = [];
    const wholes: number[] = [];
    t.patcher.onChange(() => {
      const { work } = t.patcher.state;
      if (work.state === 'busy') wholes.push(work.whole ?? -1);
      if (work.state === 'busy' && steps.at(-1) !== work.step) steps.push(work.step);
    });
    await t.patcher.start({ ...START, wait: true, certificates: true }, t.to);
    expect(t.patcher.state.work).toEqual({ state: 'done', file: t.to });
    expect(steps).toEqual(['copy', 'unpack', 'build', 'sign', 'check']);
    expect(wholes).toEqual([...wholes].sort((a, b) => a - b));
    expect(wholes[0]).toBe(0);
    expect(wholes.at(-1)).toBeGreaterThan(0.9);
    expect(await sha256InZip(t.to, 'lib/arm64-v8a/libfrida-gadget.so')).toBe(sha256(library()));
    const made = readFileSync(t.to, 'latin1');
    const config = /\{"interaction".*?\}\}[ \t]*/.exec(made)?.[0] ?? '';
    expect(JSON.parse(config)).toEqual({ interaction: { type: 'listen', address: '127.0.0.1', port: 27042, on_load: 'wait' } });
    // Never the same: one that was in the APK already proves nothing.
    await t.patcher.start({ ...START, wait: true, certificates: true }, t.to);
    expect(t.patcher.state.work.state).toBe('done');
    expect(readFileSync(t.to, 'latin1')).not.toContain(config);
    expect(t.args()).toContain('-N');
    expect(readFileSync(t.apk, 'utf8')).toBe('the original');
    expect(t.work()).toEqual([]);
  });

  it('says how far it is while objection says nothing, and starts again from nothing', async () => {
    const t = await ready({ does: 'slow' });
    const whole = () => (t.patcher.state.work.state === 'busy' ? t.patcher.state.work.whole : null);
    const seen: unknown[] = [];
    t.patcher.onChange(() => {
      if (t.patcher.state.work.state === 'busy') seen.push(whole());
    });
    for (let time = 0; time < 2; time++) {
      seen.length = 0;
      const before = Date.now();
      const work = t.patcher.start(START, t.to);
      await expect.poll(() => t.patcher.state.work.state).toBe('busy');
      // Only `apktool` has said something.
      await expect.poll(whole, { timeout: 5_000 }).toBeGreaterThan(0.1);
      expect(t.patcher.state.work).toMatchObject({ step: 'unpack' });
      expect((t.patcher.state.work as { since: number }).since).toBeGreaterThanOrEqual(before);
      expect(seen[0]).toBe(0);
      await t.patcher.cancel();
      await work;
    }
    // Taking a gadget is no patch.
    seen.length = 0;
    await t.patcher.take('arm64-v8a', t.gadget);
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen)).toEqual(new Set([null]));
  });

  it('gives nothing if something would still run in another process', async () => {
    const t = await ready({ manifest: 'E: service (line=3)\n A: android:process(0x01010011)=":x"' });
    expect(t.patcher.state.plan?.processes).toBe(true);
    await t.patcher.start({ ...START, together: true }, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'processes-stay' });
    expect(existsSync(t.to)).toBe(false);
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work.state).toBe('done');
  });

  it.each([
    [{ does: 'lies' }, 'not-patched', 'Signed the new APK'],
    [{ does: 'fails' }, 'not-patched', '\nException: Unable to determine launchable activity'],
    [{ note: 'unsigned' }, 'signature', 'Signed the new APK'],
  ])('believes only what it sees in it (%j)', async (says, why, log) => {
    const t = await ready(says);
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why, log: expect.stringContaining(log) as string });
    expect(existsSync(t.to)).toBe(false);
    expect(t.work()).toEqual([]);
  });

  it('never writes over the open APK, not even by another name', async () => {
    const t = await ready();
    const other = join(dir, 'other.apk');
    linkSync(t.apk, other);
    for (const to of [t.apk, other]) {
      await t.patcher.start(START, to);
      expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'original' });
    }
    expect(readFileSync(t.apk, 'utf8')).toBe('the original');
  });

  it('refuses a gadget that has changed since it was checked', async () => {
    const t = await ready();
    writeFileSync(t.files.find('arm64-v8a')?.path ?? '', library(0xb7, 'another'));
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'changed' });
    // Not kept, or no other would be offered.
    expect(t.patcher.state.plan?.choices[0]?.gadget).toBeNull();
  });

  it('leaves alone what else is in that folder', async () => {
    const t = await ready();
    writeFileSync(`${t.to}.part`, 'of somebody');
    const before = readdirSync(dir).sort();
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work.state).toBe('done');
    expect(readFileSync(`${t.to}.part`, 'utf8')).toBe('of somebody');
    expect(readdirSync(dir).filter((name) => !before.includes(name)).sort()).toEqual(['out.apk', 'told.json.args', 'work']);
  });

  it('says that objection could not be run, when what runs it is gone', async () => {
    const broken = join(dir, 'broken');
    mkdirSync(broken);
    writeFileSync(join(broken, 'objection'), '#!/nowhere/python\n', { mode: 0o755 });
    const t = setUp({ first: broken });
    await t.look();
    await t.patcher.take('arm64-v8a', t.gadget);
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'objection' });
  });

  it('says where it could not be saved', async () => {
    const t = await ready();
    await t.patcher.start(START, join(dir, 'nowhere', 'out.apk'));
    expect(t.patcher.state.work).toMatchObject({ state: 'failed', why: 'file' });
  });

  it('ends with all that it runs when it is given up', async () => {
    const t = await ready({ does: 'slow' });
    const work = t.patcher.start(START, t.to);
    await expect.poll(() => t.patcher.state.work).toMatchObject({ step: 'unpack' });
    const sleeping = () =>
      readdirSync('/proc').filter((pid) => {
        try {
          return readFileSync(`/proc/${pid}/cmdline`, 'utf8') === 'sleep\x00300\x00' && readFileSync(`/proc/${pid}/environ`, 'utf8').includes(dir);
        } catch {
          return false;
        }
      });
    await expect.poll(() => sleeping().length).toBe(1);
    await t.patcher.cancel();
    await work;
    expect(sleeping()).toEqual([]);
    expect(t.patcher.state.work).toEqual({ state: 'off' });
    expect(t.work()).toEqual([]);
    // And it can be done again.
    t.tell({});
    await t.patcher.start(START, t.to);
    expect(t.patcher.state.work.state).toBe('done');
  });
});

describe('the programs it needs', () => {
  it('says which are missing, and looks where Android leaves them, the newest first', () => {
    const none = { PATH: join(dir, 'nothing') };
    expect(findPatchTools(none, dir).missing).toEqual(['objection', 'aapt', 'apktool', 'zipalign', 'apksigner']);
    for (const version of ['9.0.0', '35.0.0']) {
      mkdirSync(join(dir, 'sdk/build-tools', version), { recursive: true });
      writeFileSync(join(dir, 'sdk/build-tools', version, 'aapt'), '', { mode: 0o755 });
    }
    const found = findPatchTools({ ...none, ANDROID_HOME: join(dir, 'sdk') }, dir);
    expect(found.tools.aapt).toBe(join(dir, 'sdk/build-tools/35.0.0/aapt'));
    expect(found.missing).toEqual(['objection', 'apktool', 'zipalign', 'apksigner']);
  });

  it('gives them the home of the user, and apktool a folder of frameworks of its own', () => {
    const tool = join(dir, 'a tool');
    writeFileSync(tool, '#!/bin/sh\necho "$HOME"\nfor a in "$@"; do echo "$a"; done\n', { mode: 0o755 });
    const tools = { objection: tool, missing: [], tools: { aapt: tool, apktool: tool, zipalign: tool, apksigner: tool } };
    const env = shims(join(dir, 'room'), tools, process.env, '/users/ana');
    const say = (name: string, ...args: string[]) =>
      execFileSync(join(dir, 'room/bin', name), args, { env, encoding: 'utf8' }).trimEnd().split('\n');
    expect(env.HOME).not.toBe('/users/ana');
    expect(say('aapt', 'dump', 'a b')).toEqual(['/users/ana', 'dump', 'a b']);
    // What `apktool` says as it works is left where it can be read before it ends.
    const said = () => readFileSync(join(dir, 'room', APKTOOL_SAYS), 'utf8');
    expect(say('apktool', 'decode', '-f', 'x')).toEqual(['']);
    expect(said().trimEnd().split('\n')).toEqual(['/users/ana', 'decode', '--frame-path', join(dir, 'room/frames'), '-f', 'x']);
    // What Java says of itself is no error, and the rest goes where it went.
    writeFileSync(tool, '#!/bin/sh\necho "Picked up JAVA_TOOL_OPTIONS: x" >&2\necho out\necho "W: a  b" >&2\nexit 3\n', { mode: 0o755 });
    for (const [name, stdout] of [['apktool', ''], ['apksigner', 'out\n']] as const) {
      expect(spawnSync(join(dir, 'room/bin', name), ['build'], { env, encoding: 'utf8' })).toMatchObject({
        status: 3,
        stdout,
        stderr: 'W: a  b\n',
      });
    }
    // After what it said before.
    expect(said()).toMatch(/^\/users\/ana\n[^]*\nout\n$/);
    writeFileSync(tool, '#!/bin/sh\necho "$HOME"\nfor a in "$@"; do echo "$a"; done\n', { mode: 0o755 });
    expect(say('apktool', '-version')).toEqual(['/users/ana', '-version']);
    // The user's are not emptied.
    expect(say('apktool', 'empty-framework-dir')).toEqual(['']);
  });
});

describe('a file in a ZIP', () => {
  it('reads one that is packed, and says when it is not there or is no ZIP', async () => {
    const data = Buffer.from('hello '.repeat(100));
    const packed = deflateRawSync(data);
    const [local, entry, end] = [Buffer.alloc(30), Buffer.alloc(46), Buffer.alloc(22)];
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(1, 26);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(1, 28);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt32LE(47, 12);
    end.writeUInt32LE(31 + packed.length, 16);
    const zip = join(dir, 'a.zip');
    writeFileSync(zip, Buffer.concat([local, Buffer.from('a'), packed, entry, Buffer.from('a'), end, Buffer.from('comment')]));
    expect(await sha256InZip(zip, 'a')).toBe(sha256(data));
    expect(await sha256InZip(zip, 'b')).toBeNull();
    writeFileSync(zip, 'no');
    await expect(sha256InZip(zip, 'a')).rejects.toThrow();
  });
});

describe('what the window may ask', () => {
  it('takes what it knows, and nothing else', () => {
    expect(parsePatchLookArgs([null])).toEqual([null]);
    expect(parsePatchLookArgs([''])).toEqual([null]);
    expect(parsePatchLookArgs(['x86'])).toEqual(['x86']);
    expect(parsePatchArgs([{ do: 'start', abi: 'x86', wait: true, certificates: false, together: true, more: 1 }])).toEqual([
      { do: 'start', abi: 'x86', wait: true, certificates: false, together: true },
    ]);
    expect(parsePatchArgs([{ do: 'cancel' }])).toEqual([{ do: 'cancel' }]);
    for (const odd of [null, {}, { do: 'start', abi: 'x86' }, { do: 'choose', abi: '../x' }, { do: 'choose', abi: 'constructor' }]) {
      expect(() => parsePatchArgs([odd])).toThrow();
    }
    expect(() => parsePatchLookArgs([1])).toThrow();
  });
});
