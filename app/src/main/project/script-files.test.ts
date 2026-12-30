import * as fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_SCRIPT_BYTES, type Script } from '@shared/project-file';
import {
  copyScripts,
  createScript,
  folderOf,
  GITIGNORE,
  readScript,
  removeCopied,
  scriptsNotice,
  writeScript,
  writeSession,
} from './script-files';

const OPEN = { folder: 0o777, file: 0o666 };
const script = (file: string): Script => ({
  id: file,
  file,
  enabled: true,
  createdAt: '2026-12-29T10:00:00.000Z',
});

describe('the scripts of a project', () => {
  let dir = '';
  let folder = '';
  const at = (...path: string[]) => join(folder, 'scripts', ...path);
  const list = (path: string) => fs.readdir(path).then((names) => names.sort());
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'forja-scripts ñ '));
    folder = folderOf(join(dir, 'p.forja.json'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('are normal files in a folder beside it, with what git leaves out', async () => {
    expect(folder).toBe(join(dir, 'p.forja'));
    const made = await createScript(folder, 'login.js', 'Java;\n', [], OPEN);
    expect(made.file).toBe('login.js');
    expect(await fs.readFile(at('login.js'), 'utf8')).toBe('Java;\n');
    expect(await fs.readFile(join(folder, '.gitignore'), 'utf8')).toBe(GITIGNORE);
    expect(await readScript(folder, 'login.js')).toEqual({ text: 'Java;\n', stamp: made.stamp });
    // The user's own stays.
    await fs.writeFile(join(folder, '.gitignore'), 'mine');
    await createScript(folder, 'b.js', '', [], OPEN);
    expect(await fs.readFile(join(folder, '.gitignore'), 'utf8')).toBe('mine');
  });

  it('never take the name of a file that is there, nor of one that is missing', async () => {
    await createScript(folder, 'a.js', 'one', [], OPEN);
    await fs.writeFile(at('a-2.js'), 'of somebody else');
    const made = await createScript(folder, 'a.js', 'two', [script('A-3.js')], OPEN);
    expect(made.file).toBe('a-4.js');
    expect(await fs.readFile(at('a.js'), 'utf8')).toBe('one');
    expect(await fs.readFile(at('a-2.js'), 'utf8')).toBe('of somebody else');
  });

  it('have a name that can be read again, however long', async () => {
    for (const file of [`${'a'.repeat(97)}.js`, `${'a'.repeat(93)}🗂ab.js`]) {
      await createScript(folder, file, '1', [], OPEN);
      const made = await createScript(folder, file, '2', [], OPEN);
      expect(made.file).toMatch(/-2\.js$/);
      expect(await readScript(folder, made.file)).toMatchObject({ text: '2' });
    }
  });

  it('have beside them what each session said, which git leaves out', async () => {
    const one = await writeSession(folder, '2026-12-29 10.00.00', ['{"a":1}\n', '{"b":2}\n'], OPEN);
    const two = await writeSession(folder, '2026-12-29 10.00.00', ['other'], OPEN);
    expect(one).toBe(join(folder, 'sessions', '2026-12-29 10.00.00.jsonl'));
    expect(two).toBe(join(folder, 'sessions', '2026-12-29 10.00.00-2.jsonl'));
    expect(await fs.readFile(one, 'utf8')).toBe('{"a":1}\n{"b":2}\n');
    expect(await fs.readFile(join(folder, '.gitignore'), 'utf8')).toBe(GITIGNORE);
    expect(GITIGNORE).toContain('sessions/');
  });

  it('leave no session half written', async () => {
    function* parts() {
      yield 'one';
      throw new Error('no more');
    }
    await expect(writeSession(folder, 'x', parts(), OPEN)).rejects.toThrow('no more');
    expect(await list(join(folder, 'sessions'))).toEqual(['.gitignore']);
    // Also where the project came with a .gitignore of its own.
    const inner = join(folder, 'sessions', '.gitignore');
    expect(await fs.readFile(inner, 'utf8')).toBe('*\n');
    // Or with this one, or a link in its place.
    const other = join(folder, 'other');
    await fs.writeFile(other, '!*');
    for (const put of [() => fs.writeFile(inner, '!*'), () => fs.symlink(other, inner)]) {
      await fs.rm(inner);
      await put();
      await fs.rm(await writeSession(folder, 's', ['x'], OPEN));
      expect((await fs.lstat(inner)).isFile()).toBe(true);
      expect(await fs.readFile(inner, 'utf8')).toBe('*\n');
      expect(await fs.readFile(other, 'utf8')).toBe('!*');
    }
    // A folder is put aside with what it has.
    await fs.rm(inner);
    await fs.mkdir(inner);
    await fs.writeFile(join(inner, 'a'), 'mine');
    await fs.rm(await writeSession(folder, 's', ['x'], OPEN));
    expect(await fs.readFile(inner, 'utf8')).toBe('*\n');
    const aside = (await list(join(folder, 'sessions'))).find((name) => name !== '.gitignore') ?? '';
    expect(await fs.readFile(join(folder, 'sessions', aside, 'a'), 'utf8')).toBe('mine');
  });

  it('are only written over if nobody else did', async () => {
    const { stamp } = await createScript(folder, 'a.js', 'one', [], OPEN);
    const next = await writeScript(folder, 'a.js', 'two', stamp);
    expect(next).not.toBe('changed');
    await fs.writeFile(at('a.js'), 'from another editor');
    expect(await writeScript(folder, 'a.js', 'three', stamp)).toBe('changed');
    expect(await fs.readFile(at('a.js'), 'utf8')).toBe('from another editor');
    await fs.rm(at('a.js'));
    expect(await writeScript(folder, 'a.js', 'three', stamp)).toBe('changed');
    expect(await list(at())).toEqual([]);
  });

  it('are refused when they are a link, too large, not text or not a file', async () => {
    await createScript(folder, 'good.js', 'x', [], OPEN);
    const secret = join(dir, 'secret.js');
    await fs.writeFile(secret, 'secret');
    await fs.symlink(secret, at('link.js'));
    await fs.writeFile(at('large.js'), Buffer.alloc(MAX_SCRIPT_BYTES + 1, 32));
    await fs.writeFile(at('limit.js'), Buffer.alloc(MAX_SCRIPT_BYTES, 32));
    await fs.writeFile(at('bytes.js'), Buffer.from([0xff, 0xfe, 0]));
    await fs.mkdir(at('folder.js'));
    execFileSync('mkfifo', [at('pipe.js')]);
    const says = async (file: string) => {
      const read = await readScript(folder, file);
      return 'problem' in read ? read.problem : 'text';
    };
    expect(await says('good.js')).toBe('text');
    expect(await says('limit.js')).toBe('text');
    expect(await says('link.js')).toBe('link');
    expect(await says('large.js')).toBe('tooLarge');
    expect(await says('bytes.js')).toBe('notText');
    expect(await says('folder.js')).toBe('unreadable');
    expect(await says('pipe.js')).toBe('unreadable');
    expect(await says('../../secret.js')).toBe('unreadable');
    expect(await says('no.js')).toBe('missing');
    const link = await fs.stat(secret);
    expect(await writeScript(folder, 'link.js', 'x', link)).toBe('changed');
    expect(await fs.readFile(secret, 'utf8')).toBe('secret');
  });

  it('are not looked for through a folder that is a link', async () => {
    const elsewhere = join(dir, 'elsewhere');
    await fs.mkdir(elsewhere);
    await fs.writeFile(join(elsewhere, 'a.js'), 'x');
    await fs.mkdir(folder);
    await fs.symlink(elsewhere, at());
    expect(await readScript(folder, 'a.js')).toEqual({ problem: 'link' });
    await expect(createScript(folder, 'b.js', 'x', [], OPEN)).rejects.toThrow('scripts is a link');
    // Nor is anything made on the other side of one.
    const other = join(dir, 'q.forja');
    await fs.symlink(elsewhere, other);
    await expect(createScript(other, 'b.js', 'x', [], OPEN)).rejects.toThrow('q.forja is a link');
    expect(await list(elsewhere)).toEqual(['a.js']);
  });

  it('are copied whole or not at all, and only those of the project', async () => {
    for (const name of ['a.js', 'b.js', 'other.js']) await createScript(folder, name, name, [], OPEN);
    const copy = await copyScripts(folder, dir, ['a.js', 'b.js', 'gone.js'].map(script), OPEN);
    expect(await list(join(copy ?? '', 'scripts'))).toEqual(['a.js', 'b.js']);
    expect(await copyScripts(folder, dir, [script('gone.js')], OPEN)).toBeNull();
    // What was copied goes; what was not, or is not the same any more, stays.
    await fs.writeFile(at('b.js'), 'changed meanwhile');
    await removeCopied(folder, copy ?? '', ['a.js', 'b.js'].map(script));
    expect(await list(at())).toEqual(['b.js', 'other.js']);
    await fs.rm(at('b.js'));
    await fs.rm(at('other.js'));
    await removeCopied(folder, copy ?? '', []);
    expect(await fs.readdir(dir)).toHaveLength(1);
    await fs.chmod(dir, 0o500);
    await expect(copyScripts(copy ?? '', dir, [script('a.js')], OPEN)).rejects.toMatchObject({ code: 'EACCES' });
    await fs.chmod(dir, 0o700);
  });

  it('that are not there are told, with why', async () => {
    const project = join(dir, 'p.forja.json');
    const notice = (scripts: Script[], unread = 0) => scriptsNotice(project, { scripts, unread });
    expect(await notice([])).toBeUndefined();
    expect(await notice([script('a.js')])).toBe(
      '1 script is not in the folder p.forja, beside the project: a.js.',
    );
    await createScript(folder, 'a.js', '', [], OPEN);
    expect(await notice([script('a.js')])).toBeUndefined();
    await fs.symlink('/etc/hostname', at('l.js'));
    const many = Array.from({ length: 7 }, (_, i) => script(`m${String(i)}.js`));
    expect(await notice([script('a.js'), script('l.js'), ...many], 2)).toBe(
      '7 scripts are not in the folder p.forja, beside the project: m0.js, m1.js, m2.js, m3.js, m4.js and 2 more. ' +
        '1 script cannot be used: l.js (it is a link). 2 entries of its list of scripts cannot be used.',
    );
  });
});
