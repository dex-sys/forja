import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOCUMENT_HEAD } from '@shared/trace-document';
import {
  exportFileName,
  exportTrace,
  MAX_EXPORT_BYTES,
  parseTraceExportArgs,
  type SaveDialog,
} from './trace-export';

const DOC = `${DOCUMENT_HEAD}<p>new</p>`;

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
      ['<!doctype html>\n<script>alert(1)</script>', 'x'],
      [DOC.replace("default-src 'none'", 'default-src *'), 'x'],
      [`${DOCUMENT_HEAD}${'a'.repeat(MAX_EXPORT_BYTES)}`, 'x'],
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
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('leaves who may read it as the user has it', async () => {
    const modeOf = async (name: string) => (await stat(inDir(name))).mode & 0o777;
    await writeFile(inDir('private.html'), 'old');
    await chmod(inDir('private.html'), 0o600);
    await exportTrace(dialog(inDir('private.html')).show, DOC, 'x');
    expect(await modeOf('private.html')).toBe(0o600);

    await writeFile(inDir('plain-file'), '');
    await exportTrace(dialog(inDir('made.html')).show, DOC, 'x');
    expect(await modeOf('made.html')).toBe(await modeOf('plain-file'));
  });

  it('adds the extension, and asks again before replacing a file that way', async () => {
    expect(await exportTrace(dialog(inDir('plain')).show, DOC, 'x')).toBe('saved');
    expect(await readFile(inDir('plain.html'), 'utf8')).toBe(DOC);

    // What comes after a dot may be no extension.
    for (const name of ['login v1.2', 'com.example.Login']) {
      await exportTrace(dialog(inDir(name)).show, DOC, 'x');
      expect(await readdir(dir)).toContain(`${name}.html`);
    }
    for (const name of ['own.htm', 'OWN.HTML']) {
      await exportTrace(dialog(inDir(name)).show, DOC, 'x');
      expect(await readdir(dir)).toContain(name);
    }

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
      rename: () => Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' })),
    };
    const before = await readdir(dir);
    await expect(
      exportTrace(dialog(inDir('safe.html')).show, DOC, 'x', failing),
    ).rejects.toThrow('The file could not be written (EIO).');
    expect(await readFile(inDir('safe.html'), 'utf8')).toBe('old');
    expect(await readdir(dir)).toEqual(before);
  });

  it('says why it could not be written, never where', async () => {
    const gone = exportTrace(dialog(inDir('missing/x.html')).show, DOC, 'x');
    await expect(gone).rejects.toThrow(/^That folder does not exist\.$/);
    for (const [code, why] of [
      ['EACCES', 'You cannot write in that folder.'],
      ['ENOSPC', 'The disk is full.'],
    ] as const) {
      const failing = {
        ...fs,
        writeFile: () =>
          Promise.reject(Object.assign(new Error(`${code}: open '${dir}'`), { code })),
      };
      const failed = await exportTrace(dialog(inDir('y.html')).show, DOC, 'x', failing).catch(
        (e: unknown) => (e as Error).message,
      );
      expect(failed).toBe(why);
    }
  });
});
