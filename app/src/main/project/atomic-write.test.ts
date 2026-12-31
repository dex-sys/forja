import { chmod, lstat, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeAtomic } from './atomic-write';

describe('writeAtomic', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja atómico 🔧 '));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const at = (name: string) => join(dir, name);
  const mode = async (name: string) => (await stat(at(name))).mode & 0o777;

  it('writes a new file with the mode asked for, and gives its stamp', async () => {
    const stamp = await writeAtomic(at('a'), 'niño', { newMode: 0o600 });
    expect(await readFile(at('a'), 'utf8')).toBe('niño');
    expect(await mode('a')).toBe(0o600);
    const info = await stat(at('a'));
    expect(stamp).toEqual({ mtimeMs: info.mtimeMs, size: info.size });
  });

  it('keeps the mode of the file it replaces', async () => {
    await writeFile(at('a'), 'old');
    await chmod(at('a'), 0o640);
    await writeAtomic(at('a'), 'new', { newMode: 0o600 });
    expect(await mode('a')).toBe(0o640);
    // Unless it is for nobody else.
    await writeAtomic(at('a'), 'newer', { mode: 0o600 });
    expect(await mode('a')).toBe(0o600);
  });

  it('writes what a link points to, even before it exists, and keeps the link', async () => {
    await writeFile(at('real'), 'old');
    await symlink('real', at('link'));
    await symlink(at('not-yet'), at('dangling'));
    await writeAtomic(at('link'), 'new');
    await writeAtomic(at('dangling'), 'made');
    expect((await lstat(at('link'))).isSymbolicLink()).toBe(true);
    expect((await lstat(at('dangling'))).isSymbolicLink()).toBe(true);
    expect(await readFile(at('real'), 'utf8')).toBe('new');
    expect(await readFile(at('not-yet'), 'utf8')).toBe('made');
  });

  it('flushes to disk before the rename, and leaves the old file when anything fails', async () => {
    await writeFile(at('a'), 'old');
    const before = await readdir(dir);
    let flushed: unknown;
    const files = {
      ...fs,
      writeFile: (async (path, data, options) => {
        flushed = typeof options === 'object' && options !== null && 'flush' in options && options.flush;
        await fs.writeFile(path, data, options);
        // Cut halfway: the temporary file is there, and never takes the old one's place.
        throw Object.assign(new Error('cut'), { code: 'EIO' });
      }) as typeof fs.writeFile,
    };
    await expect(writeAtomic(at('a'), 'new', { files })).rejects.toThrow('cut');
    expect(flushed).toBe(true);
    expect(await readFile(at('a'), 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(before);
  });
});
