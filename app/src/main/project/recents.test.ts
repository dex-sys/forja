import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  displayFolder,
  MAX_RECENTS,
  parseRecents,
  RECENTS_FILE,
  RecentFiles,
  serializeRecents,
  withoutRecent,
  withRecent,
  type RecentEntry,
} from './recents';

const entry = (n: number, path = `/re/app${String(n)}.apk`): RecentEntry => ({
  path,
  name: `app${String(n)}.apk`,
  sizeBytes: 10,
  classCount: 2,
  openedAt: n,
});

describe('recent files list', () => {
  it('puts the latest first, without duplicates, up to the maximum', () => {
    let list: RecentEntry[] = [];
    for (let n = 0; n < 15; n++) list = withRecent(list, entry(n));
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0]?.name).toBe('app14.apk');
    list = withRecent(list, entry(99, '/re/app10.apk'));
    expect(list.filter((e) => e.path === '/re/app10.apk')).toHaveLength(1);
    expect(list[0]?.openedAt).toBe(99);
    expect(withoutRecent(list, '/re/app10.apk').some((e) => e.path === '/re/app10.apk')).toBe(false);
  });

  it('reads back what it writes and drops anything malformed', () => {
    const list = [entry(1), entry(2)];
    expect(parseRecents(serializeRecents(list))).toEqual(list);
    for (const raw of ['', 'nope', 'null', '[]', '{"files":3}']) expect(parseRecents(raw)).toEqual([]);
    const mixed = JSON.stringify({
      files: [
        entry(1),
        { ...entry(2), path: 'relative/app.apk' },
        { ...entry(3), sizeBytes: -1 },
        { ...entry(4), classCount: 'many' },
        null,
        entry(1),
        entry(5),
      ],
    });
    expect(parseRecents(mixed).map((e) => e.name)).toEqual(['app1.apk', 'app5.apk']);
  });

  it('shortens the home folder to ~', () => {
    expect(displayFolder('/home/ana/re/app.apk', '/home/ana')).toBe('~/re');
    expect(displayFolder('/home/ana/app.apk', '/home/ana')).toBe('~');
    expect(displayFolder('/home/anabel/app.apk', '/home/ana')).toBe('/home/anabel');
    expect(displayFolder('/srv/app.apk', '/home/ana')).toBe('/srv');
  });
});

describe('RecentFiles', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('loses nothing when operations overlap', async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-recents-'));
    const profile = join(dir, 'profile');
    await new RecentFiles(profile, dir).add(entry(1));
    // A fresh store (as at launch): the first operations all start before the file is read.
    const store = new RecentFiles(profile, dir);
    const [listed] = await Promise.all([
      store.list(),
      store.add(entry(2)),
      store.add(entry(3)),
      store.remove('/re/app1.apk'),
    ]);
    expect(listed.map((f) => f.name)).toEqual(['app1.apk']);
    expect((await store.list()).map((f) => f.name)).toEqual(['app3.apk', 'app2.apk']);
    const file = join(profile, RECENTS_FILE);
    expect(parseRecents(await readFile(file, 'utf8')).map((e) => e.name)).toEqual([
      'app3.apk',
      'app2.apk',
    ]);
  });

  it('does not wait for a pipe in its place, nor reads one that is too large', async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-recents-'));
    execFileSync('mkfifo', [join(dir, RECENTS_FILE)]);
    expect(await new RecentFiles(dir, dir).list()).toEqual([]);
    await rm(join(dir, RECENTS_FILE));
    await writeFile(join(dir, RECENTS_FILE), serializeRecents([entry(1)]) + ' '.repeat(1024 * 1024));
    expect(await new RecentFiles(dir, dir).list()).toEqual([]);
  });

  it('keeps the list in the profile, private, and marks missing files', async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-recents-'));
    const apk = join(dir, 'here.apk');
    await writeFile(apk, 'x');
    const store = new RecentFiles(join(dir, 'profile'), dir);
    await store.add({ ...entry(1), path: apk, name: 'here.apk' });
    await store.add(entry(2, join(dir, 'gone.apk')));
    const listed = await new RecentFiles(join(dir, 'profile'), dir).list();
    expect(listed.map((f) => [f.name, f.folder, f.missing])).toEqual([
      ['app2.apk', '~', true],
      ['here.apk', '~', false],
    ]);
    const file = join(dir, 'profile', RECENTS_FILE);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    await store.remove(apk);
    expect(parseRecents(await readFile(file, 'utf8')).map((e) => e.name)).toEqual(['app2.apk']);
  });
});
