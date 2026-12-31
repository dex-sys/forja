import * as fs from 'node:fs/promises';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  truncate,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyMarks,
  newProject,
  serializeProject,
  withScripts,
  type ProjectFile,
} from '@shared/project-file';
import { Archive, entryOf, MAX_ARCHIVE_BYTES, writeEntries } from './archive';
import { writeAtomic } from './atomic-write';
import { inputPathFor, KEPT_UNUSED, ProjectFiles } from './project-files';

const SHA = 'b'.repeat(64);
const OTHER = 'c'.repeat(64);
const made = { app: '0.3.0', jadx: '1.5.6', protocol: '1.0' };
const project = (sha256 = SHA, path = 'a.apk'): ProjectFile => ({
  ...newProject({ path, sha256, size: 3 }, made),
  ui: { tabs: [{ node: 'La;', kind: 'class', name: 'a', view: 'java', fixed: true }], active: 0 },
});

const script = { id: 's1', file: 'a.js', enabled: true, createdAt: '2026-12-29T10:00:00.000Z' };

describe('inputPathFor', () => {
  it('is relative inside one tree, and absolute across trees', () => {
    expect(inputPathFor('/media/ana/re/p.forja.json', '/media/ana/apks/a.apk')).toBe('../apks/a.apk');
    expect(inputPathFor('/media/ana/p.forja.json', '/media/ana/a.apk')).toBe('a.apk');
    expect(inputPathFor('/media/ana/p.forja.json', '/srv/apks/a.apk')).toBe('/srv/apks/a.apk');
  });
});

describe('ProjectFiles', () => {
  let dir = '';
  let files = new ProjectFiles('');
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja proyectos ñ 📦 '));
    files = new ProjectFiles(join(dir, 'profile', 'projects'));
    await mkdir(files.dir, { recursive: true });
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const apk = { path: '/media/ana/a.apk', sha256: SHA, size: 3 };
  const own = () => files.autoPath(SHA);
  const read = (path: string) => readFile(path, 'utf8');
  const listed = async () => (await readdir(files.dir)).sort();

  it('starts empty, and reads its own project back', async () => {
    const fresh = await files.load(apk);
    expect(fresh).toMatchObject({ path: own(), stamp: null, file: { ui: { tabs: [] } } });
    expect(await listed()).toEqual([]);
    await writeFile(own(), serializeProject(project()));
    const again = await files.load(apk);
    expect(again.file).toEqual(project());
    expect(again.notice).toBeUndefined();
  });

  it('follows the link to a saved project of the same APK', async () => {
    const saved = join(dir, 'mine.forja.json');
    await writeFile(saved, serializeProject(project()));
    await files.writeLink(SHA, saved, true);
    expect((await stat(own())).mode & 0o777).toBe(0o600);
    expect(await files.load(apk)).toMatchObject({ path: saved, file: project() });
  });

  it('keeps the link, and says so, when the saved project is gone, damaged or of another APK', async () => {
    const saved = join(dir, 'mine.forja.json');
    await files.writeLink(SHA, saved, true);
    const link = await read(own());
    const away = await files.load(apk);
    expect(away.blocked).toBe('Its project, mine.forja.json, is not where it was.');
    expect(away.notice).toContain('Nothing you do is saved until');
    expect(away.notice).toMatch(/^[ -~]+$/);
    for (const [content, why] of [
      ['{', 'cannot be used'],
      [serializeProject(project(OTHER)), 'is of another APK now'],
    ] as const) {
      await writeFile(saved, content);
      const loaded = await files.load(apk);
      expect(loaded).toMatchObject({ path: own(), file: { ui: { tabs: [] } } });
      expect(loaded.blocked).toBe(`Its project, mine.forja.json, ${why}.`);
      expect(await read(saved)).toBe(content);
      expect(await read(own())).toBe(link);
    }
  });

  it('keeps the link to a project made by a newer Forja', async () => {
    const saved = join(dir, 'mine.forja.json');
    await files.writeLink(SHA, saved, true);
    const link = await read(own());
    const newer = JSON.stringify({ ...project(), formatVersion: 3 });
    await writeFile(saved, newer);
    const loaded = await files.load(apk);
    expect(loaded).toMatchObject({ path: own(), stamp: null });
    expect(loaded.blocked).toBe('Its project, mine.forja.json, was made by a newer Forja.');
    expect(await read(saved)).toBe(newer);
    expect(await read(own())).toBe(link);
  });

  it('keeps a damaged project of its own aside, and never writes over an earlier one', async () => {
    for (const content of ['{"first', '{"second']) {
      await writeFile(own(), content);
      const loaded = await files.load(apk);
      expect(loaded).toMatchObject({ path: own(), stamp: null });
      expect(loaded.notice).toContain('was damaged');
    }
    expect(await read(`${own()}.damaged`)).toBe('{"first');
    expect(await read(`${own()}.damaged.2`)).toBe('{"second');
  });

  it('keeps the folder of a damaged project with it, called the same', async () => {
    const folder = join(files.dir, `${SHA}.forja`);
    for (const content of ['{"first', '{"second']) {
      await writeFile(own(), content);
      await mkdir(join(folder, 'scripts'), { recursive: true });
      await writeFile(join(folder, 'scripts', 'a.js'), content);
      expect((await files.load(apk)).notice).toContain('was damaged');
    }
    expect(await read(join(`${folder}.damaged`, 'scripts', 'a.js'))).toBe('{"first');
    expect(await read(join(`${folder}.damaged.2`, 'scripts', 'a.js'))).toBe('{"second');
    expect(await listed()).toHaveLength(4);
  });

  it('writes nothing over a newer project of its own, or one it cannot read', async () => {
    const newer = JSON.stringify({ ...project(), formatVersion: 3 });
    await writeFile(own(), newer);
    expect((await files.load(apk)).blocked).toContain('newer Forja');
    expect(await read(own())).toBe(newer);
    // Saving elsewhere puts it aside, whole.
    await files.writeLink(SHA, join(dir, 'p.forja.json'), false);
    expect(await read(`${own()}.kept`)).toBe(newer);

    await writeFile(own(), serializeProject(project()));
    await chmod(own(), 0o000);
    expect((await files.load(apk)).blocked).toContain('access denied');
    await chmod(own(), 0o600);
  });

  it('puts aside work the link would replace and that did not move there', async () => {
    const work = serializeProject({ ...project(), notes: [{ id: 'n1' }] });
    await writeFile(own(), work);
    await files.writeLink(SHA, join(dir, 'other.forja.json'), false);
    expect(await read(`${own()}.kept`)).toBe(work);
  });

  it('opens a project the user chose, with its APK beside it', async () => {
    const saved = join(dir, 're', 'p.forja.json');
    await mkdir(join(dir, 're'));
    await writeFile(saved, serializeProject(project(SHA, '../apks/a b.apk')));
    expect(await files.open(saved)).toMatchObject({ ok: true, apkPath: join(dir, 'apks', 'a b.apk') });
  });

  it('refuses a project it cannot use, says why, and leaves its bytes alone', async () => {
    const saved = join(dir, 'p.forja.json');
    const cases: [Buffer, string][] = [
      [Buffer.from('{"format":'), 'This project is damaged: it is not complete JSON.'],
      [Buffer.from([0x7b, 0xff, 0x7d]), 'This project is damaged: it is not UTF-8.'],
      [
        Buffer.from(JSON.stringify({ ...project(), formatVersion: 3 })),
        'This project was made by a newer Forja (format 3); this one reads format 2.',
      ],
      [Buffer.from('{"name":"x"}'), 'This is not a Forja project.'],
    ];
    for (const [bytes, message] of cases) {
      await writeFile(saved, bytes);
      expect(await files.open(saved)).toEqual({ ok: false, message });
      expect(await readFile(saved)).toEqual(bytes);
    }
    expect(await files.open(join(dir, 'no.forja.json'))).toMatchObject({ ok: false });
    await mkdir(join(dir, 'folder.forja.json'));
    expect(await files.open(join(dir, 'folder.forja.json'))).toMatchObject({ ok: false });
  });

  it('prunes only unused projects with nothing of the user', async () => {
    const name = (n: number) => `${String(n).padStart(64, '0')}.forja.json`;
    for (let n = 0; n < KEPT_UNUSED + 3; n++) {
      const path = join(files.dir, name(n));
      await writeFile(path, serializeProject(project()));
      // The higher, the more recently used.
      await utimes(path, new Date(2026, 0, 1), new Date(2026, 0, 1, 0, n));
    }
    const old = new Date(2020, 0, 1);
    const keep = {
      'notes.forja.json': serializeProject({ ...project(), notes: [{}] }),
      'noted.forja.json': serializeProject(
        applyMarks(project(), { notes: {
          set: [
            {
              id: 'a',
              node: 'La;',
              text: 'a real note',
              createdAt: '2026-12-24T10:00:00Z',
              updatedAt: '2026-12-24T10:00:00Z',
            },
          ],
          remove: [],
        } }),
      ),
      // Its scripts, a patched APK alone, or only its folder.
      'hooks.forja.json': serializeProject(withScripts(project(), [script])),
      'patched.forja.json': serializeProject({ ...project(), frida: { scripts: [], patched: [{}] } }),
      'folder.forja.json': serializeProject(project()),
      'marked.forja.json': serializeProject({ ...project(), bookmarks: [{}] }),
      'newer.forja.json': JSON.stringify({ ...project(), formatVersion: 9 }),
      'broken.forja.json': '{',
      'x.forja.json.damaged': '{',
      'live.forja.json': JSON.stringify({ format: 'forja-link', path: join(dir, 'p.forja.json') }),
      // Its drive may only be away: opening the APK says that it is not there.
      'away.forja.json': JSON.stringify({ format: 'forja-link', path: '/media/x/p.forja.json' }),
    };
    for (const [file, content] of Object.entries(keep)) {
      await writeFile(join(files.dir, file), content);
      await utimes(join(files.dir, file), old, old);
    }
    await mkdir(join(files.dir, 'folder.forja'));
    const outside = join(dir, 'p.forja.json');
    await writeFile(outside, serializeProject(project()));
    await utimes(outside, old, old);
    await files.prune();
    expect(await listed()).toEqual(
      [
        ...Object.keys(keep),
        'folder.forja',
        ...Array.from({ length: KEPT_UNUSED }, (_, i) => name(i + 3)),
      ].sort(),
    );
    expect(await read(outside)).toBe(serializeProject(project()));
  });

  it('keeps the scripts of the projects in one file open last, and none of older ones', async () => {
    const at = (n: number) => files.folderOf(join(dir, `${String(n)}.forja`));
    for (let n = 0; n < KEPT_UNUSED + 2; n++) {
      await files.unpack(join(dir, `${String(n)}.forja`), Archive.empty, [], { mtimeMs: n, size: 1 });
      await utimes(join(at(n), 'project.json'), new Date(2026, 0, 1), new Date(2026, 0, 1, 0, n));
    }
    // Cut in the middle of taking them out.
    const cut = '.0f8fad5b-d9cb-469f-a165-70867728950e.tmp';
    await mkdir(join(files.dir, 'open', cut));
    await files.prune();
    const left = await readdir(join(files.dir, 'open'));
    expect(left).toHaveLength(KEPT_UNUSED);
    expect(left).not.toContain(basename(at(1)));
    expect(left).toContain(basename(at(2)));
    expect(left).not.toContain(cut);
  });

  it('refuses a file that is not a project in one file, says why, and leaves it alone', async () => {
    const saved = join(dir, 'p.forja');
    const zip = async (name: string, text: string) => writeEntries([await entryOf(name, Buffer.from(text))]);
    for (const [bytes, message] of [
      [Buffer.from(serializeProject(project())), 'This project is damaged: it is not a complete ZIP file.'],
      [await zip('other.txt', 'x'), 'This is not a Forja project.'],
      [await zip('project.json', '{'), 'This project is damaged: it is not complete JSON.'],
      [
        await zip('project.json', JSON.stringify({ ...project(), formatVersion: 3 })),
        'This project was made by a newer Forja (format 3); this one reads format 2.',
      ],
    ] as const) {
      await writeFile(saved, bytes);
      expect(await files.open(saved)).toEqual({ ok: false, message });
      expect(await readFile(saved)).toEqual(bytes);
    }
    await truncate(saved, MAX_ARCHIVE_BYTES + 1);
    expect(await files.open(saved)).toEqual({ ok: false, message: 'This project is damaged: it is larger than 80 MB.' });
  });

  it('clears what a write that was cut left in the profile, and nothing else', async () => {
    const other = join(files.dir, '.notes.tmp');
    await writeFile(other, 'mine');
    await expect(
      writeAtomic(join(files.dir, 'x.forja.json'), 'x', {
        files: {
          ...fs,
          rename: () => Promise.reject(new Error('cut')),
          rm: () => Promise.resolve(),
        },
      }),
    ).rejects.toThrow('cut');
    expect((await listed()).filter((n) => n.endsWith('.tmp'))).toHaveLength(2);
    await files.prune();
    expect((await listed()).filter((n) => n.endsWith('.tmp'))).toEqual(['.notes.tmp']);
  });
});
