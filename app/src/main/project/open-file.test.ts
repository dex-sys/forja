import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkOpenable, isOpenable, parseOpenArgs } from './open-file';
import { fileFromArgv } from './cli';

describe('project:open arguments', () => {
  it('takes exactly one absolute path', () => {
    expect(parseOpenArgs(['/re/app.apk'])).toEqual(['/re/app.apk']);
    for (const args of [[], ['re/app.apk'], [''], [42], ['/a', '/b'], ['/re/a\0.apk'], [`/${'a'.repeat(5000)}`]]) {
      expect(() => parseOpenArgs(args)).toThrow();
    }
  });
});

describe('checkOpenable', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-open-'));
    await writeFile(join(dir, 'app.APK'), 'x');
    await writeFile(join(dir, 'notes.txt'), 'x');
    await writeFile(join(dir, 'x.jadx'), '{}');
    await writeFile(join(dir, 'locked.dex'), 'x');
    await chmod(join(dir, 'locked.dex'), 0o000);
    await mkdir(join(dir, 'folder.apk'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('accepts what jadx opens and explains the rest', async () => {
    expect(await checkOpenable(join(dir, 'app.APK'))).toEqual({ ok: true, name: 'app.APK' });
    expect(await checkOpenable(join(dir, 'missing.apk'))).toMatchObject({
      ok: false,
      message: 'File not found: missing.apk',
    });
    expect(await checkOpenable(join(dir, 'folder.apk'))).toMatchObject({ ok: false });
    expect(await checkOpenable(join(dir, 'notes.txt'))).toMatchObject({
      ok: false,
      message: expect.stringContaining('is not an Android app') as unknown,
    });
    expect(await checkOpenable(join(dir, 'x.jadx'))).toEqual({
      ok: false,
      name: 'x.jadx',
      message:
        'x.jadx is a jadx-gui project. Open its APK first, then use File > Import from jadx-gui….',
    });
    // Root reads anything: the check only holds for a normal user.
    if (process.getuid?.() !== 0) {
      expect(await checkOpenable(join(dir, 'locked.dex'))).toMatchObject({
        ok: false,
        message: 'Cannot read locked.dex: access denied.',
      });
    }
    expect(isOpenable('x.xapk')).toBe(true);
    expect(isOpenable('apk')).toBe(false);
  });
});

describe('file on the command line', () => {
  it('finds it after the app path in development and resolves it', () => {
    expect(fileFromArgv(['electron', '.', 'app.apk'], false, '/re')).toBe('/re/app.apk');
    expect(fileFromArgv(['electron', '.'], false, '/re')).toBeNull();
    expect(fileFromArgv(['forja', '/abs/app.apk'], true, '/re')).toBe('/abs/app.apk');
  });

  it('takes a path with spaces, accents and % as it is, as %f of the menu entry gives it', () => {
    const path = '/re/my apps/señal 100% %f.apk';
    expect(fileFromArgv(['forja', path], true, '/elsewhere')).toBe(path);
  });

  it('skips options, and takes anything after --', () => {
    expect(fileFromArgv(['forja', '--ozone-platform=wayland', 'a.apk'], true, '/re')).toBe('/re/a.apk');
    expect(fileFromArgv(['forja', '--no-sandbox'], true, '/re')).toBeNull();
    expect(fileFromArgv(['forja', '--', '-odd.apk'], true, '/re')).toBe('/re/-odd.apk');
  });
});

it('refuses an empty file, and what the system makes as it is read', async () => {
  // A project may come with a link to it: it never ends.
  const dir = await mkdtemp(join(tmpdir(), 'forja-open-'));
  try {
    await symlink('/proc/self/pagemap', join(dir, 'app.apk'));
    expect(await checkOpenable(join(dir, 'app.apk'))).toEqual({ ok: false, name: 'app.apk', message: 'app.apk is empty.' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
