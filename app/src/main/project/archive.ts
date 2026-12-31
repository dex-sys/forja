// A project in one file (ADR-0011): a ZIP with `project.json` and `scripts/…`. It may come from
// someone else, so all it says of itself is checked, and nothing in it chooses where it is written.
import { constants, crc32, deflateRaw, inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import {
  isScriptFile,
  MAX_PROJECT_BYTES,
  MAX_SCRIPT_BYTES,
  type Script,
} from '@shared/project-file';
import { NotWritten } from './atomic-write';
import { readScript } from './script-files';

/** Of all there is in it, once out. */
export const MAX_CONTENT_BYTES = 80 * 1024 * 1024;
/** Of the file: what does not compress takes a little more than it is. */
export const MAX_ARCHIVE_BYTES = MAX_CONTENT_BYTES + 1024 * 1024;
export const MAX_ENTRIES = 1000;
const PROJECT = 'project.json';
const SCRIPTS = 'scripts/';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const ENCRYPTED = 1;
const UTF8 = 0x800;
const STORED = 0;
const DEFLATED = 8;
/** 1980-01-01, the first there is: the same project is the same bytes. */
const DATE = 0x21;

const deflate = promisify(deflateRaw);
const inflate = promisify(inflateRaw);

/** Something in the ZIP, as it is there. */
export interface Entry {
  readonly name: string;
  readonly method: number;
  readonly crc: number;
  readonly size: number;
  readonly data: Buffer;
}

/** Why it cannot be used, to go after "This project is damaged: ". */
export class BadArchive extends Error {}

function endOf(file: Buffer): number {
  const first = Math.max(0, file.length - END_SIZE - MAX_COMMENT);
  for (let at = file.length - END_SIZE; at >= first; at--) {
    if (file.readUInt32LE(at) === END && at + END_SIZE + file.readUInt16LE(at + 20) === file.length) return at;
  }
  throw new BadArchive('it is not a complete ZIP file');
}

function dataOf(file: Buffer, at: number, length: number, end: number): Buffer {
  if (at + LOCAL_SIZE > end || file.readUInt32LE(at) !== LOCAL) throw new BadArchive('its list of files is wrong');
  const start = at + LOCAL_SIZE + file.readUInt16LE(at + 26) + file.readUInt16LE(at + 28);
  if (start + length > end) throw new BadArchive('its list of files is wrong');
  return file.subarray(start, start + length);
}

/** What there is in it, without taking anything out. */
export function readEntries(file: Buffer): Entry[] {
  const end = endOf(file);
  const count = file.readUInt16LE(end + 10);
  const start = file.readUInt32LE(end + 16);
  if (count > MAX_ENTRIES) throw new BadArchive('it has too many files');
  const entries: Entry[] = [];
  const names = new Set<string>();
  let size = 0;
  let packed = 0;
  let at = start;
  for (let n = 0; n < count; n++) {
    if (at + CENTRAL_SIZE > end || file.readUInt32LE(at) !== CENTRAL) {
      throw new BadArchive('its list of files is wrong');
    }
    const [nameLength, extra, comment] = [28, 30, 32].map((o) => file.readUInt16LE(at + o)) as [number, number, number];
    const next = at + CENTRAL_SIZE + nameLength + extra + comment;
    if (next > end) throw new BadArchive('its list of files is wrong');
    const name = file.toString('utf8', at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
    const method = file.readUInt16LE(at + 10);
    const entry = {
      name,
      method,
      crc: file.readUInt32LE(at + 16),
      size: file.readUInt32LE(at + 24),
      data: dataOf(file, file.readUInt32LE(at + 42), file.readUInt32LE(at + 20), start),
    };
    if (file.readUInt16LE(at + 8) & ENCRYPTED) throw new BadArchive('it is encrypted');
    if (method !== STORED && method !== DEFLATED) throw new BadArchive('it is compressed in a way Forja does not read');
    if (names.has(name)) throw new BadArchive('it has the same file twice');
    names.add(name);
    size += entry.size;
    packed += entry.data.length;
    // Entries that share their bytes would be many times what the file is.
    if (size > MAX_CONTENT_BYTES || packed > file.length) throw new BadArchive('it has too much in it');
    if (!name.endsWith('/')) entries.push(entry);
    at = next;
  }
  return entries;
}

/** What it says, whole: never more than it said it was. */
export async function contentOf({ method, crc, size, data }: Entry): Promise<Buffer> {
  let bytes: Buffer = data;
  if (method === DEFLATED) {
    try {
      bytes = await inflate(data, { maxOutputLength: Math.max(1, size) });
    } catch {
      throw new BadArchive('what is in it cannot be read');
    }
  }
  if (bytes.length !== size || crc32(bytes) !== crc) throw new BadArchive('what is in it is not what it was');
  return bytes;
}

export async function entryOf(name: string, bytes: Buffer): Promise<Entry> {
  const small = await deflate(bytes, { level: constants.Z_BEST_COMPRESSION });
  const deflated = small.length < bytes.length;
  return {
    name,
    method: deflated ? DEFLATED : STORED,
    crc: crc32(bytes),
    size: bytes.length,
    data: deflated ? small : bytes,
  };
}

export function writeEntries(entries: readonly Entry[]): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const { name, method, crc, size, data } of entries) {
    const called = Buffer.from(name);
    // The same in both places, from the version needed to the length of the name.
    const said = Buffer.alloc(24);
    said.writeUInt16LE(20, 0);
    said.writeUInt16LE(UTF8, 2);
    said.writeUInt16LE(method, 4);
    said.writeUInt16LE(DATE, 8);
    said.writeUInt32LE(crc, 10);
    said.writeUInt32LE(data.length, 14);
    said.writeUInt32LE(size, 18);
    said.writeUInt16LE(called.length, 22);
    const local = Buffer.alloc(LOCAL_SIZE);
    local.writeUInt32LE(LOCAL, 0);
    said.copy(local, 4);
    const central = Buffer.alloc(CENTRAL_SIZE);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    said.copy(central, 6);
    central.writeUInt32LE(at, 42);
    parts.push(local, called, data);
    list.push(central, called);
    at += LOCAL_SIZE + called.length + data.length;
  }
  const central = Buffer.concat(list);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, central, end]);
}

interface Packed {
  readonly bytes: Buffer;
  readonly entry: Entry;
}

/**
 * What a project in one file has besides its JSON. While it is open its scripts are files in a
 * folder; this is what each said when it could last be read, so that another program that breaks or
 * deletes one does not take it out of the project.
 */
export class Archive {
  readonly #scripts: ReadonlyMap<string, Packed>;
  /** Those that were not on the list of the project as it was read: nobody takes them off. */
  readonly #loose: ReadonlySet<string>;
  /** What this version does not know: it is written back as it was. */
  readonly #others: readonly Entry[];

  private constructor(
    scripts: ReadonlyMap<string, Packed>,
    loose: ReadonlySet<string>,
    others: readonly Entry[],
  ) {
    this.#scripts = scripts;
    this.#loose = loose;
    this.#others = others;
  }

  static readonly empty = new Archive(new Map(), new Set(), []);

  /** The JSON of the project, null if it has none, and the rest. */
  static async read(file: Buffer): Promise<{ readonly json: Buffer | null; readonly archive: Archive }> {
    let json: Buffer | null = null;
    const scripts = new Map<string, Packed>();
    const others: Entry[] = [];
    for (const entry of readEntries(file)) {
      const script = entry.name.startsWith(SCRIPTS) ? entry.name.slice(SCRIPTS.length) : null;
      if (entry.name === PROJECT) {
        if (entry.size > MAX_PROJECT_BYTES) throw new BadArchive('it is larger than 20 MB');
        json = await contentOf(entry);
      } else if (script !== null && isScriptFile(script) && entry.size <= MAX_SCRIPT_BYTES) {
        scripts.set(script, { bytes: await contentOf(entry), entry });
      } else others.push(entry);
    }
    return { json, archive: new Archive(scripts, new Set(), others) };
  }

  /** Once its JSON is read, with the scripts that are on its list. */
  listing(scripts: readonly Script[]): Archive {
    const listed = new Set(scripts.map((s) => s.file));
    return new Archive(
      this.#scripts,
      new Set([...this.#scripts.keys()].filter((file) => !listed.has(file))),
      this.#others,
    );
  }

  /** The scripts of the project, and those that nobody took off. */
  #kept(scripts: readonly Script[]): [string, Packed][] {
    const listed = new Set(scripts.map((s) => s.file));
    return [...this.#scripts].filter(([file]) => listed.has(file) || this.#loose.has(file));
  }

  /** What each says, for their folder. */
  texts(scripts: readonly Script[]): ReadonlyMap<string, Buffer> {
    return new Map(this.#kept(scripts).map(([file, { bytes }]) => [file, bytes]));
  }

  /** A script has another name: what it said goes with it. */
  renamed(from: string, to: string): Archive {
    const said = this.#scripts.get(from);
    if (!said) return this;
    const scripts = new Map(this.#scripts);
    scripts.delete(from);
    scripts.set(to, { ...said, entry: { ...said.entry, name: SCRIPTS + to } });
    return new Archive(scripts, this.#loose, this.#others);
  }

  /** With what the files of `folder` say now; the same one if it is what this has. */
  async taking(folder: string, scripts: readonly Script[]): Promise<Archive> {
    let next: Map<string, Packed> | undefined;
    for (const { file } of scripts) {
      const read = await readScript(folder, file);
      if ('problem' in read) continue;
      const bytes = Buffer.from(read.text);
      if (this.#scripts.get(file)?.bytes.equals(bytes)) continue;
      next ??= new Map(this.#scripts);
      next.set(file, { bytes, entry: await entryOf(SCRIPTS + file, bytes) });
    }
    return next ? new Archive(next, this.#loose, this.#others) : this;
  }

  /** The file of the project: its JSON, the scripts on its list, and what else it had. */
  async file(json: string, scripts: readonly Script[]): Promise<Buffer> {
    const kept = this.#kept(scripts).map(([, { entry }]) => entry);
    const names = new Set(kept.map((e) => e.name));
    const entries = [
      await entryOf(PROJECT, Buffer.from(json)),
      ...kept,
      // One too large to be a script may be called as one there is now.
      ...this.#others.filter((e) => !names.has(e.name)),
    ];
    const size = entries.reduce((sum, e) => sum + e.size, 0);
    if (size > MAX_CONTENT_BYTES) throw new NotWritten('Its scripts are too large: with them it would be more than 80 MB.');
    if (entries.length > MAX_ENTRIES) throw new NotWritten('It has too many scripts.');
    return writeEntries(entries);
  }
}
