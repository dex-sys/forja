// Saving an exported trace (S3-19): the renderer writes the document, here it is checked, the
// user says where, and it is written whole or not at all. The renderer never learns the path.
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import type { TraceExportAnswer } from '@shared/trace';

export const MAX_EXPORT_BYTES = 32 * 1024 * 1024;
const MAX_FILE_NAME = 80;

/** `trace:export` takes the document and the traced value's name. */
export function parseTraceExportArgs(args: readonly unknown[]): [string, string] {
  const [html, name] = args;
  if (args.length !== 2 || typeof html !== 'string' || typeof name !== 'string') {
    throw new Error('Expected a document and a name');
  }
  if (!html.startsWith('<!doctype html>')) throw new Error('Invalid document');
  if (Buffer.byteLength(html) > MAX_EXPORT_BYTES) throw new Error('It is larger than 32 MB.');
  return [html, name];
}

/** The name the dialog proposes: the value's is from the APK, so only plain characters stay. */
export function exportFileName(name: string): string {
  const stem = `trace-${name.slice(0, MAX_FILE_NAME).replace(/[^A-Za-z0-9._-]/g, '_') || 'value'}`;
  return `${stem.slice(0, MAX_FILE_NAME - '.html'.length)}.html`;
}

export interface SaveOptions {
  readonly defaultPath: string;
  readonly filters: { name: string; extensions: string[] }[];
}

export type SaveDialog = (
  options: SaveOptions,
) => Promise<{ readonly canceled: boolean; readonly filePath: string }>;

export type ExportFiles = Pick<
  typeof fs,
  'access' | 'stat' | 'writeFile' | 'chmod' | 'rename' | 'rm'
>;

export async function exportTrace(
  showSaveDialog: SaveDialog,
  html: string,
  name: string,
  files: ExportFiles = fs,
): Promise<TraceExportAnswer> {
  const filters = [{ name: 'HTML', extensions: ['html', 'htm'] }];
  let defaultPath = exportFileName(name);
  for (;;) {
    const { canceled, filePath } = await showSaveDialog({ defaultPath, filters });
    if (canceled || !filePath) return 'cancelled';
    let path = filePath;
    if (extname(path) === '') {
      path += '.html';
      // The dialog asked about replacing the name without the extension, not this one.
      if (await files.access(path).then(() => true, () => false)) {
        defaultPath = path;
        continue;
      }
    }
    await writeWhole(path, html, files);
    return 'saved';
  }
}

/** Why it was not written, to show. The system's own message has the path in it. */
function reasonOf(e: unknown): string {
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

/**
 * Through a file of its own beside it, so that a failed write leaves what was there. Who may read
 * it is as with any other file: as before if it replaces one, else as the user's umask says.
 */
async function writeWhole(path: string, text: string, files: ExportFiles): Promise<void> {
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    const old = await files.stat(path).catch(() => null);
    const mode = old ? old.mode & 0o777 : 0o666;
    await files.writeFile(temporary, text, { flag: 'wx', mode });
    if (old) await files.chmod(temporary, mode);
    await files.rename(temporary, path);
  } catch (e) {
    await files.rm(temporary, { force: true }).catch(() => undefined);
    throw new Error(reasonOf(e), { cause: e });
  }
}
