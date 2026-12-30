// Checks a file before asking the engine to open it: the engine closes the open project as soon
// as a load starts, so a mistaken drop must be refused here, without touching the engine.
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute } from 'node:path';
import { isJadxPath } from '@shared/jadx-project';

/** What jadx opens (as jadx-gui's dialog lists it). */
export const OPENABLE_EXTENSIONS = [
  'apk',
  'apks',
  'apkm',
  'xapk',
  'aab',
  'aar',
  'dex',
  'jar',
  'class',
  'smali',
  'zip',
] as const;

export const MAX_PATH_LENGTH = 4096;

/** Argument parser for `project:open`: one absolute path, as a string. */
export function parseOpenArgs(args: readonly unknown[]): [string] {
  const [path] = args;
  if (args.length !== 1 || typeof path !== 'string') throw new Error('Expected one path');
  if (path.length === 0 || path.length > MAX_PATH_LENGTH || path.includes('\0')) {
    throw new Error('Invalid path');
  }
  if (!isAbsolute(path)) throw new Error('Expected an absolute path');
  return [path];
}

export type FileCheck =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly name: string; readonly message: string };

/** `true` if the name has an extension Forja opens. */
export function isOpenable(name: string): boolean {
  const ext = extname(name).slice(1).toLowerCase();
  return (OPENABLE_EXTENSIONS as readonly string[]).includes(ext);
}

/** Can `path` be opened? The messages are shown as they are. */
export async function checkOpenable(path: string): Promise<FileCheck> {
  const name = basename(path);
  let info;
  try {
    info = await stat(path);
  } catch {
    return { ok: false, name, message: `File not found: ${name}` };
  }
  if (info.isDirectory()) return { ok: false, name, message: `${name} is a folder, not a file.` };
  if (!info.isFile()) return { ok: false, name, message: `${name} is not a regular file.` };
  // Also what the system makes as it is read, such as those in /proc, which may never end.
  if (info.size === 0) return { ok: false, name, message: `${name} is empty.` };
  if (isJadxPath(name)) {
    return {
      ok: false,
      name,
      message: `${name} is a jadx-gui project. Open its APK first, then use File > Import from jadx-gui….`,
    };
  }
  if (!isOpenable(name)) {
    return {
      ok: false,
      name,
      message: `${name} is not an Android app. Forja opens APK, DEX, JAR and AAR files (also AAB, APKS, XAPK and ZIP).`,
    };
  }
  try {
    await access(path, constants.R_OK);
  } catch {
    return { ok: false, name, message: `Cannot read ${name}: access denied.` };
  }
  return { ok: true, name };
}
