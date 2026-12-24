import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  exportFileName,
  exportTrace,
  MAX_EXPORT_BYTES,
  parseTraceExportArgs,
  type SaveDialog,
} from './trace-export';

const DOC = '<!doctype html>\n<p>new</p>';

/** A dialog that answers these paths, one each time, and keeps what it was asked. */
function dialog(...paths: (string | null)[]) {
  const asked: string[] = [];
  const show: SaveDialog = ({ defaultPath }) => {
    asked.push(defaultPath);
    const path = paths.shift() ?? null;
    return Promise.resolve({ canceled: path === null, filePath: path ?? '' });
  };
  return { asked, show };
}

describe('trace:export arguments', () => {
  it('takes a document and a name', () => {
    expect(parseTraceExportArgs([DOC, 'x'])).toEqual([DOC, 'x']);
    const bad = [
      [],
      [DOC],
      [DOC, 1],
      [1, 'x'],
      [DOC, 'x', 'y'],
      ['<html>', 'x'],
      [` ${DOC}`, 'x'],
      [`<!doctype html>${'a'.repeat(MAX_EXPORT_BYTES)}`, 'x'],
    ];
    for (const args of bad) expect(() => parseTraceExportArgs(args)).toThrow();
  });

  it('proposes a plain file name', () => {
    expect(exportFileName('userId')).toBe('trace-userId.html');
    expect(exportFileName('../../etc/passwd')).toBe('trace-.._.._etc_passwd.html');
    expect(exportFileName('<a\0\u202e>')).toBe('trace-_a___.html');
    expect(exportFileName('')).toBe('trace-value.html');
    expect(exportFileName('n'.repeat(200))).toHaveLength(80);
  });
});

describe('exportTrace', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-export-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const inDir = (name: string) => join(dir, name);

  it('writes nothing when the dialog is cancelled', async () => {
    const before = await readdir(dir);
    const { asked, show } = dialog(null);
    expect(await exportTrace(show, DOC, 'a b')).toBe('cancelled');
    expect(asked).toEqual(['trace-a_b.html']);
    expect(await readdir(dir)).toEqual(before);
  });

  it('writes the file, replacing one that was there', async () => {
    await writeFile(inDir('old.html'), 'old');
    expect(await exportTrace(dialog(inDir('old.html')).show, DOC, 'x')).toBe('saved');
    expect(await readFile(inDir('old.html'), 'utf8')).toBe(DOC);
    expect((await stat(inDir('old.html'))).mode & 0o777).toBe(0o644);
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('adds the extension, and asks again before replacing a file that way', async () => {
    expect(await exportTrace(dialog(inDir('plain')).show, DOC, 'x')).toBe('saved');
    expect(await readFile(inDir('plain.html'), 'utf8')).toBe(DOC);

    await writeFile(inDir('kept.html'), 'old');
    const { asked, show } = dialog(inDir('kept'), null);
    expect(await exportTrace(show, DOC, 'x')).toBe('cancelled');
    expect(asked).toEqual(['trace-x.html', inDir('kept.html')]);
    expect(await readFile(inDir('kept.html'), 'utf8')).toBe('old');
  });

  it('leaves the old file and no temporary one when the write fails', async () => {
    await writeFile(inDir('safe.html'), 'old');
    const failing = {
      ...fs,
      rename: () => Promise.reject(new Error('disk full')),
    };
    const before = await readdir(dir);
    await expect(
      exportTrace(dialog(inDir('safe.html')).show, DOC, 'x', failing),
    ).rejects.toThrow('disk full');
    expect(await readFile(inDir('safe.html'), 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(before);
  });
});
