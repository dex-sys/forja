// With the real `objection` and what it needs, where they are: CI has none of them. No phone.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApkPatcher } from './apk-patcher';
import { findPatchTools } from './patch-tools';
import { ServerFiles } from './server-file';
import { sha256InZip } from './zip-entry';

/** A small app of Forja's own, with a screen to open it by. */
const APK = fileURLToPath(new URL('./__fixtures__/login.apk', import.meta.url));
/** One with a screen in a process of its own (#260). */
const TWO = fileURLToPath(new URL('./__fixtures__/two-processes.apk', import.meta.url));
const there = findPatchTools(process.env, homedir()).missing.length === 0;
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Not a real gadget: `objection` only copies it. */
function library(): Buffer {
  const data = Buffer.alloc(5_000);
  data.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  data.writeUInt16LE(3, 16);
  data.writeUInt16LE(0xb7, 18);
  return data;
}

describe.skipIf(!there)('patching, with objection', () => {
  let dir: string;
  let patcher: ApkPatcher;
  let open = APK;
  const connections = () => (existsSync(join(dir, 'net')) ? readFileSync(join(dir, 'net'), 'utf8') : '');

  beforeEach(async () => {
    open = APK;
    dir = mkdtempSync(join(tmpdir(), 'forja-patch-'));
    // Python tells of each connection that anything in it tries, before it is made.
    const spy = join(dir, 'spy');
    mkdirSync(spy);
    writeFileSync(
      join(spy, 'sitecustomize.py'),
      `import sys\ndef see(event, args):\n    if event in ('socket.connect', 'socket.getaddrinfo'):\n        open(${JSON.stringify(join(dir, 'net'))}, 'a').write(event + ' ' + repr(args[-2:]) + '\\n')\nsys.addaudithook(see)\nopen(${JSON.stringify(join(dir, 'spied'))}, 'w').close()\n`,
    );
    const files = new ServerFiles({ part: 'gadget', folder: join(dir, 'gadgets'), unpack: () => Promise.reject(new Error()) });
    writeFileSync(join(dir, 'gadget'), library());
    await files.take('arm64-v8a', join(dir, 'gadget'), '17.31.1');
    patcher = new ApkPatcher({
      apk: () => open,
      files,
      folder: join(dir, 'work'),
      env: { ...process.env, PYTHONPATH: [spy, process.env.PYTHONPATH].filter(Boolean).join(delimiter) },
      home: homedir(),
      version: () => '17.31.1',
    });
    await patcher.look('arm64-v8a');
  });
  afterEach(async () => {
    await patcher.cancel();
    rmSync(dir, { recursive: true, force: true });
  });

  it('puts the gadget in a copy, without the network and leaving nothing behind', async () => {
    const before = sha256(readFileSync(APK));
    const steps = new Set<string>();
    patcher.onChange(() => {
      if (patcher.state.work.state === 'busy') steps.add(patcher.state.work.step);
    });
    const to = join(dir, 'out.apk');
    await patcher.start({ abi: 'arm64-v8a', wait: false, certificates: true, together: false }, to);
    expect(patcher.state.work).toEqual({ state: 'done', file: to });
    expect(readdirSync(dir)).not.toContainEqual(expect.stringContaining('.forja-'));
    expect(await sha256InZip(to, 'lib/arm64-v8a/libfrida-gadget.so')).toBe(sha256(library()));
    expect([...steps]).toEqual(['copy', 'unpack', 'build', 'sign', 'check']);
    expect(existsSync(join(dir, 'spied'))).toBe(true);
    expect(connections()).toBe('');
    expect(sha256(readFileSync(APK))).toBe(before);
    expect(readdirSync(join(dir, 'work'))).toEqual([]);
  }, 90_000);

  it('puts everything in the main process if it is asked to', async () => {
    open = TWO;
    await patcher.look('arm64-v8a');
    expect(patcher.state.plan?.processes).toBe(true);
    const to = join(dir, 'out.apk');
    await patcher.start({ abi: 'arm64-v8a', wait: false, certificates: false, together: true }, to);
    expect(patcher.state.work).toEqual({ state: 'done', file: to });
    open = to;
    await patcher.look('arm64-v8a');
    expect(patcher.state.plan).toMatchObject({ processes: false, problem: null });
  }, 90_000);

  it('can be given up half way: nothing is left running, nor in the disk', async () => {
    const to = join(dir, 'out.apk');
    const work = patcher.start({ abi: 'arm64-v8a', wait: false, certificates: false, together: false }, to);
    await expect.poll(() => patcher.state.work, { timeout: 15_000 }).toMatchObject({ step: 'unpack' });
    const [room = ''] = readdirSync(join(dir, 'work'));
    await patcher.cancel();
    await work;
    expect(patcher.state.work).toEqual({ state: 'off' });
    expect(existsSync(to)).toBe(false);
    expect(readdirSync(join(dir, 'work'))).toEqual([]);
    const running = readdirSync('/proc').filter((pid) => {
      try {
        return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(room);
      } catch {
        return false;
      }
    });
    expect(running).toEqual([]);
  }, 90_000);
});
