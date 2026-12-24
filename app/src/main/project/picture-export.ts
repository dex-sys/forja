// Saving a graph as an image (S2-19): the user says where first, so that only the format chosen is
// made; then what the renderer made is checked and written whole or not at all. The renderer never
// learns the path, and can only write to the one the user just chose.
import * as fs from 'node:fs/promises';
import { extname } from 'node:path';
import {
  MAX_PICTURE_BYTES,
  PNG_MAX_PIXELS,
  PNG_MAX_SIDE,
  type PictureChosen,
  type PictureFormat,
} from '@shared/picture';
import { writeAtomic, writeReason } from './atomic-write';
import { chooseFile, type ExportFiles, type SaveDialog } from './trace-export';

const MAX_FILE_NAME = 80;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** `picture:choose` takes a name for the file. */
export function parsePictureNameArgs(args: readonly unknown[]): [string] {
  const [name] = args;
  if (args.length !== 1 || typeof name !== 'string') throw new Error('Expected a name');
  return [name];
}

/** `picture:save` takes the file's number and the image: the text of an SVG, or a PNG's bytes. */
export function parsePictureArgs(args: readonly unknown[]): [number, string | Uint8Array] {
  const [file, image] = args;
  if (
    args.length !== 2 ||
    typeof file !== 'number' ||
    !(typeof image === 'string' || image instanceof Uint8Array)
  ) {
    throw new Error('Expected a file and an image');
  }
  const bytes = typeof image === 'string' ? Buffer.byteLength(image) : image.byteLength;
  if (bytes > MAX_PICTURE_BYTES) throw new Error('It is larger than 64 MB.');
  return [file, image];
}

/** The name the dialog proposes: the graph's is from the APK, so only plain characters stay. */
export function pictureFileName(name: string): string {
  const stem = name.slice(0, MAX_FILE_NAME - '.png'.length).replace(/[^A-Za-z0-9._-]/g, '_');
  return `${stem || 'graph'}.png`;
}

/** Whether `image` is what the format says, and of a size an image of Forja's can have. */
function checked(image: string | Uint8Array, format: PictureFormat): boolean {
  if (format === 'svg') {
    return typeof image === 'string' && image.startsWith('<svg ') && image.endsWith('</svg>\n');
  }
  if (typeof image === 'string' || image.byteLength < 24) return false;
  if (PNG_SIGNATURE.some((byte, i) => image[i] !== byte)) return false;
  // The width and height of its header.
  const header = new DataView(image.buffer, image.byteOffset + 16, 8);
  const [width, height] = [header.getUint32(0), header.getUint32(4)];
  return (
    width > 0 &&
    height > 0 &&
    width <= PNG_MAX_SIDE &&
    height <= PNG_MAX_SIDE &&
    width * height <= PNG_MAX_PIXELS
  );
}

export class PictureExport {
  /** The files chosen and not yet written: two graphs may be on their way at once. */
  readonly #chosen = new Map<number, { readonly path: string; readonly format: PictureFormat }>();
  #count = 0;
  readonly #files: ExportFiles;

  constructor(files: ExportFiles = fs) {
    this.#files = files;
  }

  /** The file the user chose, by its number, and its format; null if none. */
  async choose(showSaveDialog: SaveDialog, name: string): Promise<PictureChosen | null> {
    const path = await chooseFile(
      showSaveDialog,
      pictureFileName(name),
      {
        filters: [
          { name: 'PNG image', extensions: ['png'] },
          { name: 'SVG image', extensions: ['svg'] },
        ],
        takes: (extension) => extension === '.png' || extension === '.svg',
        fallback: '.png',
      },
      this.#files,
    );
    if (path === null) return null;
    const format = extname(path).toLowerCase() === '.svg' ? 'svg' : 'png';
    const file = ++this.#count;
    this.#chosen.set(file, { path, format });
    return { file, format };
  }

  /** Writes the image to the file chosen for it, once. */
  async save(file: number, image: string | Uint8Array): Promise<void> {
    const chosen = this.#chosen.get(file);
    this.#chosen.delete(file);
    if (!chosen) throw new Error('No file was chosen.');
    if (!checked(image, chosen.format)) throw new Error('Invalid image');
    try {
      await writeAtomic(chosen.path, image, { files: this.#files });
    } catch (e) {
      throw new Error(writeReason(e), { cause: e });
    }
  }
}
