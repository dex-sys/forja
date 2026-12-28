import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { SearchedCode, searchedFolder } from './searched-code';

const [A, B, C] = ['a', 'b', 'c'].map((c) => c.repeat(64)) as [string, string, string];

describe('the code searched on disk (S3-08)', () => {
  let folder: string;
  const keep = (sha: string, bytes: number, day: number) => {
    mkdirSync(join(folder, sha), { recursive: true });
    const file = join(folder, sha, 'search-text');
    writeFileSync(file, 'x'.repeat(bytes));
    utimesSync(file, day, day);
    return file;
  };
  beforeEach(() => {
    folder = join(mkdtempSync(join(tmpdir(), 'forja-searched-')), 'forja');
  });

  it('goes where the user’s cache is', () => {
    expect(searchedFolder({ XDG_CACHE_HOME: '/fast' }, '/users/ana')).toBe('/fast/forja');
    expect(searchedFolder({ XDG_CACHE_HOME: 'here' }, '/users/ana')).toBe('/users/ana/.cache/forja');
    expect(searchedFolder({}, '/users/ana')).toBe('/users/ana/.cache/forja');
  });

  it('is counted and cleared, and nothing else is', async () => {
    const code = new SearchedCode(folder);
    expect(await code.bytes()).toBe(0);
    await code.clear();
    keep(A, 10, 1);
    keep(B, 5, 2);
    // Not Forja's: another name, another file, links.
    const outside = join(folder, '..', 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'search-text'), 'mine');
    symlinkSync(outside, join(folder, C));
    mkdirSync(join(folder, 'd'.repeat(64)));
    symlinkSync(join(outside, 'search-text'), join(folder, 'd'.repeat(64), 'search-text'));
    writeFileSync(join(folder, B, 'notes'), 'mine');
    writeFileSync(join(folder, 'search-text'), 'mine');
    expect(await code.bytes()).toBe(15);

    await code.clear();
    expect(await code.bytes()).toBe(0);
    expect(existsSync(join(folder, A))).toBe(false);
    expect(existsSync(join(folder, B, 'search-text'))).toBe(false);
    for (const file of [join(folder, B, 'notes'), join(folder, 'search-text'), join(outside, 'search-text')]) {
      expect(readFileSync(file, 'utf8')).toBe('mine');
    }
    expect(existsSync(join(folder, C))).toBe(true);
  });

  it('clears the rest when one cannot be, and says so', async () => {
    keep(A, 10, 1);
    keep(B, 10, 1);
    keep(C, 10, 1);
    chmodSync(join(folder, B), 0o500);
    const code = new SearchedCode(folder);
    await expect(code.clear()).rejects.toThrow('EACCES');
    expect(await code.bytes()).toBe(10);
    chmodSync(join(folder, B), 0o700);
    await code.clear();
    expect(await code.bytes()).toBe(0);
  });

  it('loses the oldest while there is too much, never the open one', async () => {
    const a = keep(A, 40, 1);
    const b = keep(B, 40, 2);
    const c = keep(C, 40, 3);
    await new SearchedCode(folder, 120).trim(C);
    expect([a, b, c].map((f) => existsSync(f))).toEqual([true, true, true]);
    await new SearchedCode(folder, 100).trim(A);
    expect([a, b, c].map((f) => existsSync(f))).toEqual([true, false, true]);
    await new SearchedCode(folder, 10).trim(A);
    expect([a, b, c].map((f) => existsSync(f))).toEqual([true, false, false]);
  });
});
