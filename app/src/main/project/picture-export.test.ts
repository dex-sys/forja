import { MAX_PICTURE_BYTES, PNG_MAX_SIDE, type PictureFormat } from '@shared/picture';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  parsePictureArgs,
  parsePictureNameArgs,
  pictureFileName,
  PictureExport,
} from './picture-export';
import type { SaveDialog } from './trace-export';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';

/** The signature and header of a PNG of this size. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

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

/** The file chosen, of this format. */
async function choose(pictures: PictureExport, path: string, format: PictureFormat) {
  const chosen = await pictures.choose(dialog(path).show, 'x');
  if (!chosen) throw new Error('nothing chosen');
  expect(chosen.format).toBe(format);
  return chosen;
}

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forja-picture-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('picture arguments', () => {
  it('takes a name, then an SVG or the bytes of a PNG', () => {
    expect(parsePictureNameArgs(['x'])).toEqual(['x']);
    for (const bad of [[], [1], ['x', 'y']]) expect(() => parsePictureNameArgs(bad)).toThrow();
    expect(parsePictureArgs([1, SVG])).toEqual([1, SVG]);
    expect(parsePictureArgs([2, png(1, 1)])).toHaveLength(2);
    const big = new Uint8Array(MAX_PICTURE_BYTES + 1);
    for (const bad of [[], [1], [SVG], [1, {}], ['1', SVG], [1, SVG, SVG], [1, big]]) {
      expect(() => parsePictureArgs(bad)).toThrow();
    }
  });

  it('proposes a plain file name', () => {
    expect(pictureFileName('calls-of-open')).toBe('calls-of-open.png');
    expect(pictureFileName('../<a\0\u202e>')).toBe('..__a___.png');
    expect(pictureFileName('')).toBe('graph.png');
    expect(pictureFileName('n'.repeat(200))).toHaveLength(80);
  });
});

describe('saving a graph as an image', () => {
  it('writes the format of the file chosen, once', async () => {
    const pictures = new PictureExport();
    const path = join(dir, 'a.svg');
    const { file } = await choose(pictures, path, 'svg');
    await pictures.save(file, SVG);
    await expect(readFile(path, 'utf8')).resolves.toBe(SVG);
    await expect(pictures.save(file, SVG)).rejects.toThrow('No file was chosen.');
    const image = join(dir, 'b.PNG');
    await pictures.save((await choose(pictures, image, 'png')).file, png(10, 10));
    await expect(readFile(image)).resolves.toHaveLength(24);
  });

  it('writes each image to its own file, whichever is ready first', async () => {
    const pictures = new PictureExport();
    const [one, two] = [join(dir, 'one.svg'), join(dir, 'two.png')];
    const first = await choose(pictures, one, 'svg');
    const second = await choose(pictures, two, 'png');
    await pictures.save(second.file, png(10, 10));
    await pictures.save(first.file, SVG);
    await expect(readFile(one, 'utf8')).resolves.toBe(SVG);
    await expect(readFile(two)).resolves.toHaveLength(24);
  });

  it('writes nothing that is not an image of that format', async () => {
    const pictures = new PictureExport();
    const bad: [string, string | Uint8Array][] = [
      ['c.svg', '<html></html>'],
      ['c.svg', png(1, 1)],
      ['c.png', SVG],
      ['c.png', new Uint8Array(100)],
      ['c.png', png(0, 1)],
      ['c.png', png(PNG_MAX_SIDE + 1, 1)],
      ['c.png', png(PNG_MAX_SIDE, PNG_MAX_SIDE)],
    ];
    for (const [name, image] of bad) {
      const { file } = await choose(pictures, join(dir, name), name === 'c.svg' ? 'svg' : 'png');
      await expect(pictures.save(file, image)).rejects.toThrow('Invalid image');
    }
    expect((await readdir(dir)).filter((f) => f.startsWith('c.'))).toEqual([]);
  });

  it('adds .png to another name, asking again before it replaces a file', async () => {
    const pictures = new PictureExport();
    await writeFile(join(dir, 'd.txt.png'), 'keep');
    const asked = dialog(join(dir, 'd.txt'), null);
    await expect(pictures.choose(asked.show, 'x')).resolves.toBeNull();
    expect(asked.asked).toEqual(['x.png', join(dir, 'd.txt.png')]);
    await expect(pictures.save(1, png(1, 1))).rejects.toThrow('No file was chosen.');
    await pictures.save((await choose(pictures, join(dir, 'e'), 'png')).file, png(1, 1));
    await expect(readdir(dir)).resolves.toContain('e.png');
  });

  it('says why it could not be written', async () => {
    const pictures = new PictureExport();
    const { file } = await choose(pictures, join(dir, 'no', 'f.svg'), 'svg');
    await expect(pictures.save(file, SVG)).rejects.toThrow(/folder|write/i);
  });
});
