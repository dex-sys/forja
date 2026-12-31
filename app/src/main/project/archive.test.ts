import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAX_SCRIPT_BYTES } from '@shared/project-file';
import {
  Archive,
  BadArchive,
  contentOf,
  entryOf,
  MAX_CONTENT_BYTES,
  MAX_ENTRIES,
  readEntries,
  writeEntries,
  type Entry,
} from './archive';

const text = (s: string) => Buffer.from(s);
const script = (file: string) => ({ id: file, file, enabled: true, createdAt: '2026-12-29T10:00:00.000Z' });
const zip = async (files: Record<string, string>) =>
  writeEntries(await Promise.all(Object.entries(files).map(([name, s]) => entryOf(name, text(s)))));
/** What it is refused with. */
const refused = async (file: Buffer) => {
  const error: unknown = await Archive.read(file).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(BadArchive);
  return (error as Error).message;
};

/** Made with Python's `zipfile`: other fields than ours, its dates, and a folder. */
const BY_ANOTHER =
  'UEsDBBQAAAAAAAAAIQAAAAAAAAAAAAAAAAAIAAAAc2NyaXB0cy9QSwMEFAAAAAgAclafXcHTwWsFAAAAHgAAAAwAAABzY3JpcHRzL2EuanNLTM' +
  'QHAFBLAwQUAAAACAAAACEAQ7+mowQAAAACAAAADAAAAHByb2plY3QuanNvbquuBQBQSwECFAMUAAAAAAAAACEAAAAAAAAAAAAAAAAACAAAAAAA' +
  'AAAAAAAAgAEAAAAAc2NyaXB0cy9QSwECFAMUAAAACAByVp9dwdPBawUAAAAeAAAADAAAAAAAAAAAAAAAtIEmAAAAc2NyaXB0cy9hLmpzUEsBAh' +
  'QDFAAAAAgAAAAhAEO/pqMEAAAAAgAAAAwAAAAAAAAAAAAAAIABVQAAAHByb2plY3QuanNvblBLBQYAAAAAAwADAKoAAACDAAAAAAA=';

describe('a project in one file', () => {
  it('gives back what was put in it, the same bytes each time', async () => {
    const long = 'send("ñ 🗂");\n'.repeat(1000);
    const files = { 'project.json': '{"a":1}', 'scripts/a.js': long, 'scripts/empty.js': '' };
    const file = await zip(files);
    expect(file.equals(await zip(files))).toBe(true);
    expect(file.length).toBeLessThan(1000);
    const entries = readEntries(file);
    expect(entries.map((e) => e.name)).toEqual(Object.keys(files));
    expect(await Promise.all(entries.map(async (e) => String(await contentOf(e))))).toEqual(Object.values(files));
    const { json, archive } = await Archive.read(file);
    expect(String(json)).toBe('{"a":1}');
    expect([...archive.texts([script('a.js')])].map(([f, b]) => [f, String(b)])).toEqual([['a.js', long]]);
  });

  it('may have a comment after it, as other programs write', async () => {
    const file = await zip({ 'project.json': '{}' });
    const comment = text('made by hand');
    file.writeUInt16LE(comment.length, file.length - 2);
    expect(readEntries(Buffer.concat([file, comment]))).toHaveLength(1);
  });

  it('may be made by another program', async () => {
    const { json, archive } = await Archive.read(Buffer.from(BY_ANOTHER, 'base64'));
    expect(String(json)).toBe('{}');
    expect(String(archive.texts([script('a.js')]).get('a.js'))).toBe('a'.repeat(30));
  });

  it('is refused if it is cut anywhere', async () => {
    const file = await zip({ 'project.json': '{"a":1}', 'scripts/a.js': 'send(1)' });
    for (let length = 0; length < file.length; length++) {
      expect(() => readEntries(file.subarray(0, length))).toThrow(BadArchive);
    }
  });

  it('is refused, and never breaks, whatever byte of it is another', async () => {
    const files = { 'project.json': '{"a":1}', 'scripts/a.js': 'send(1);'.repeat(9) };
    const file = await zip(files);
    for (let at = 0; at < file.length; at++) {
      for (const value of [0, 0xff, (file[at] ?? 0) ^ 1]) {
        const other = Buffer.from(file);
        other[at] = value;
        try {
          const { archive } = await Archive.read(other);
          // A name, a date or a flag: what there is in it is still what it was, or is not a script.
          for (const bytes of archive.texts([script('a.js')]).values()) expect(String(bytes)).toBe(files['scripts/a.js']);
        } catch (e) {
          expect(e).toBeInstanceOf(BadArchive);
        }
      }
    }
  });

  it('never takes out more than it said, nor more than there may be', async () => {
    const bomb = deflateRawSync(Buffer.alloc(50 * 1024 * 1024));
    const entry = (change: Partial<Entry>): Entry => ({
      name: 'project.json', method: 8, crc: 0, size: 10, data: bomb, ...change,
    });
    expect(await refused(writeEntries([entry({})]))).toBe('what is in it cannot be read');
    expect(await refused(writeEntries([entry({ size: 50 * 1024 * 1024 })]))).toBe('it is larger than 20 MB');
    const half = MAX_CONTENT_BYTES / 2 + 1;
    expect(await refused(writeEntries(['a', 'b'].map((name) => entry({ name, size: half }))))).toBe('it has too much in it');
    const many = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => entry({ name: String(i), size: 0, data: text('') }));
    expect(await refused(writeEntries(many))).toBe('it has too many files');
  });

  it('is refused when its files share their bytes', async () => {
    const big = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7919) % 251));
    const one = { name: 'a', method: 0, crc: 0, size: 0, data: big };
    const file = writeEntries([one, { ...one, name: 'b', data: text('') }]);
    // The second one says it is where the first is, and as long.
    const list = file.readUInt32LE(file.length - 6);
    const second = list + 46 + 1;
    file.writeUInt32LE(big.length, second + 20);
    file.writeUInt32LE(0, second + 42);
    expect(await refused(file)).toBe('it has too much in it');
  });

  it('is refused with the same file twice, encrypted, or compressed in another way', async () => {
    const one = await entryOf('project.json', text('{}'));
    expect(await refused(writeEntries([one, one]))).toBe('it has the same file twice');
    expect(await refused(writeEntries([{ ...one, method: 14 }]))).toContain('compressed in a way');
    const secret = writeEntries([one]);
    const list = secret.readUInt32LE(secret.length - 6);
    secret.writeUInt16LE(1, list + 8);
    expect(await refused(secret)).toBe('it is encrypted');
    expect(await refused(writeEntries([{ ...one, crc: 1 }]))).toBe('what is in it is not what it was');
  });

  it('gives only the names a script can have, and keeps the rest as it was', async () => {
    const odd = ['scripts/../../x.js', '/etc/x.js', 'scripts/a/b.js', 'scripts/.js', 'scripts/a\\b.js', 'scripts/a.txt', '../project.json'];
    const files = { 'project.json': '{}', ...Object.fromEntries(odd.map((name) => [name, 'x'])), 'scripts/ok.js': 'ok' };
    const { archive } = await Archive.read(await zip(files));
    const all = archive.listing([]);
    expect([...all.texts([]).keys()]).toEqual(['ok.js']);
    const again = readEntries(await all.file('{}', [])).map((e) => e.name);
    expect(again.sort()).toEqual(Object.keys(files).sort());
  });

  it('has each name once, also if one too large to be a script is called as another', async () => {
    const large = await entryOf('scripts/a.js', Buffer.alloc(MAX_SCRIPT_BYTES + 1, 32));
    const { archive } = await Archive.read(writeEntries([await entryOf('project.json', text('{}')), large]));
    expect(archive.texts([script('a.js')]).size).toBe(0);
    const other = await Archive.read(await zip({ 'scripts/a.js': 'small' }));
    expect(other.json).toBeNull();
    const written = readEntries(await archive.file('{}', [script('a.js')]));
    expect(written.map((e) => [e.name, e.size])).toEqual([['project.json', 2], ['scripts/a.js', MAX_SCRIPT_BYTES + 1]]);
  });

  it('is not written if it could not be read again', async () => {
    const scripts = Array.from({ length: 81 }, (_, i) => script(`${String(i)}.js`));
    const [project, data] = [await entryOf('project.json', text('{}')), await entryOf('x', Buffer.alloc(MAX_SCRIPT_BYTES, 32))];
    const entries = [project, ...scripts.slice(0, 79).map((s) => ({ ...data, name: `scripts/${s.file}` }))];
    const { archive } = await Archive.read(writeEntries(entries));
    expect(readEntries(await archive.file('{}', scripts))).toHaveLength(80);
    await expect(archive.file(' '.repeat(1024 * 1024 + 1), scripts)).rejects.toThrow('more than 80 MB');
  });
});
