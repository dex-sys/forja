// Reads one file of an APK, to see that what was asked for is in it (S5-08).
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_COMMENT = 0xffff;
const MAX_DIRECTORY = 200_000_000;
/** Unpacked: ten times the largest gadget. */
const MAX_ENTRY = 500_000_000;

/** The SHA-256 of what is in `name`; null if it is not there. Throws with a ZIP it cannot read. */
export async function sha256InZip(path: string, name: string, signal?: AbortSignal): Promise<string | null> {
  const file = await open(path);
  let at: number;
  let size: number;
  let stored: boolean;
  try {
    const read = async (from: number, length: number) => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, from);
      if (bytesRead !== length) throw new Error('The ZIP is cut.');
      return buffer;
    };
    const { size: whole } = await file.stat();
    const tail = await read(Math.max(0, whole - 22 - MAX_COMMENT), Math.min(whole, 22 + MAX_COMMENT));
    let end = tail.length - 22;
    while (end >= 0 && tail.readUInt32LE(end) !== END) end--;
    if (end < 0) throw new Error('It is not a ZIP.');
    const length = tail.readUInt32LE(end + 12);
    if (length > MAX_DIRECTORY) throw new Error('The ZIP is too big.');
    const directory = await read(tail.readUInt32LE(end + 16), length);
    const entry = entryOf(directory, Buffer.from(name));
    if (entry === -1) return null;
    const method = directory.readUInt16LE(entry + 10);
    if (method !== 0 && method !== 8) throw new Error('The ZIP is packed in an unknown way.');
    stored = method === 0;
    size = directory.readUInt32LE(entry + 20);
    const local = directory.readUInt32LE(entry + 42);
    const header = await read(local, 30);
    if (header.readUInt32LE(0) !== LOCAL) throw new Error('The ZIP is damaged.');
    at = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  } finally {
    await file.close();
  }
  const hash = createHash('sha256');
  if (size > 0) {
    const from = createReadStream(path, { start: at, end: at + size - 1 });
    let unpacked = 0;
    const into = new Writable({
      write(chunk: Buffer, _encoding, next) {
        hash.update(chunk);
        unpacked += chunk.length;
        next(unpacked > MAX_ENTRY ? new Error('What is in the ZIP is too big.') : null);
      },
    });
    const how = signal ? { signal } : {};
    await (stored ? pipeline(from, into, how) : pipeline(from, createInflateRaw(), into, how));
  }
  return hash.digest('hex');
}

function entryOf(directory: Buffer, name: Buffer): number {
  let at = 0;
  while (at + 46 <= directory.length && directory.readUInt32LE(at) === ENTRY) {
    const length = directory.readUInt16LE(at + 28);
    if (directory.subarray(at + 46, at + 46 + length).equals(name)) return at;
    at += 46 + length + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32);
  }
  return -1;
}
