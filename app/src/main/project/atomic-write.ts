// Writing a file whole or not at all: through a temporary one beside it, flushed to disk and
// renamed over it. A cut or a failure leaves what was there.
import { randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export type AtomicFiles = Pick<
  typeof fs,
  'stat' | 'writeFile' | 'chmod' | 'rename' | 'rm' | 'readlink' | 'open'
>;

/** What tells a file on disk apart from what was last read or written there. */
export interface Stamp {
  readonly mtimeMs: number;
  readonly size: number;
}

export const stampOf = ({ mtimeMs, size }: Stats): Stamp => ({ mtimeMs, size });

export interface WriteOptions {
  /** Who may read a new file (less the umask); one that replaces another keeps its mode. */
  readonly newMode?: number;
  /** Who may read it, whoever could read the one before. */
  readonly mode?: number;
  readonly files?: AtomicFiles;
}

export const temporaryName = () => `.${randomUUID()}.tmp`;
/** What a write leaves beside the file if the app is killed in the middle of it. */
export const isTemporaryName = (name: string): boolean => /^\.[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\.tmp$/.test(name);

/** The file a chain of symbolic links ends at: the link stays, its target is written. */
async function followed(path: string, files: AtomicFiles): Promise<string> {
  let target = path;
  for (let hops = 0; hops < 40; hops++) {
    const link = await files.readlink(target).catch(() => null);
    if (link === null) return target;
    target = resolve(dirname(target), link);
  }
  throw Object.assign(new Error('Too many links'), { code: 'ELOOP' });
}

/** Writes `text` (or bytes, or text as it comes) to `path`; the stamp of what is now there. */
export async function writeAtomic(
  path: string,
  text: string | Uint8Array | Iterable<string>,
  { newMode = 0o666, mode: given, files = fs }: WriteOptions = {},
): Promise<Stamp> {
  const target = await followed(path, files);
  const temporary = join(dirname(target), temporaryName());
  let stamp;
  try {
    const old = await files.stat(target).catch(() => null);
    const mode = given ?? (old ? old.mode & 0o777 : newMode);
    await files.writeFile(temporary, text, { flag: 'wx', mode, flush: true });
    if (old) await files.chmod(temporary, mode);
    // Before the rename, which keeps both: no one else's write can slip in between.
    stamp = stampOf(await files.stat(temporary));
    await files.rename(temporary, target);
  } catch (e) {
    await files.rm(temporary, { force: true }).catch(() => undefined);
    throw e;
  }
  // The rename itself to disk; not every file system can.
  try {
    const folder = await files.open(dirname(target), 'r');
    try {
      await folder.sync();
    } finally {
      await folder.close();
    }
  } catch {
    // Written anyway.
  }
  return stamp;
}

/** Not written, for a reason of ours: its message is to be shown. */
export class NotWritten extends Error {}

/** Why it was not written, to show. The system's own message has the path in it. */
export function writeReason(e: unknown): string {
  if (e instanceof NotWritten) return e.message;
  const code = e instanceof Error && 'code' in e ? String(e.code) : '';
  switch (code) {
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return 'You cannot write in that folder.';
    case 'ENOENT':
    case 'ENOTDIR':
      return 'That folder does not exist.';
    case 'ENOSPC':
    case 'EDQUOT':
      return 'The disk is full.';
    default:
      return `The file could not be written${code && ` (${code})`}.`;
  }
}
