// Saving an exported trace (S3-19): the renderer writes the document, here it is checked, the
// user says where, and it is written whole or not at all. The renderer never learns the path.
import * as fs from 'node:fs/promises';
import { extname } from 'node:path';
import type { TraceExportAnswer } from '@shared/trace';
import { DOCUMENT_HEAD } from '@shared/trace-document';
import { writeAtomic, writeReason, type AtomicFiles } from './atomic-write';

export const MAX_EXPORT_BYTES = 32 * 1024 * 1024;
const MAX_FILE_NAME = 80;

/** `trace:export` takes the document and the traced value's name. */
export function parseTraceExportArgs(args: readonly unknown[]): [string, string] {
  const [html, name] = args;
  if (args.length !== 2 || typeof html !== 'string' || typeof name !== 'string') {
    throw new Error('Expected a document and a name');
  }
  // Only with its policy: a file saved here is opened in a browser.
  if (!html.startsWith(DOCUMENT_HEAD)) throw new Error('Invalid document');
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

export type ExportFiles = Pick<typeof fs, 'access'> & AtomicFiles;

/** How a file name without one of the extensions gets the first of them. */
export interface FileKinds {
  readonly filters: SaveOptions['filters'];
  /** Whether a name with this extension, in small letters, is kept as it is. */
  readonly takes: (extension: string) => boolean;
  readonly fallback: string;
}

/** Asks where to save; null if the user did not say. */
export async function chooseFile(
  showSaveDialog: SaveDialog,
  proposed: string,
  { filters, takes, fallback }: FileKinds,
  files: Pick<ExportFiles, 'access'> = fs,
): Promise<string | null> {
  let defaultPath = proposed;
  for (;;) {
    const { canceled, filePath } = await showSaveDialog({ defaultPath, filters });
    if (canceled || !filePath) return null;
    if (takes(extname(filePath).toLowerCase())) return filePath;
    const path = filePath + fallback;
    // The dialog asked about replacing the name without the extension, not this one.
    if (await files.access(path).then(() => true, () => false)) {
      defaultPath = path;
      continue;
    }
    return path;
  }
}

export async function exportTrace(
  showSaveDialog: SaveDialog,
  html: string,
  name: string,
  files: ExportFiles = fs,
): Promise<TraceExportAnswer> {
  const path = await chooseFile(
    showSaveDialog,
    exportFileName(name),
    {
      filters: [{ name: 'HTML', extensions: ['html', 'htm'] }],
      // Not whatever comes after a dot: `login v1.2` is a whole name.
      takes: (extension) => extension === '.html' || extension === '.htm',
      fallback: '.html',
    },
    files,
  );
  if (path === null) return 'cancelled';
  try {
    await writeAtomic(path, html, { files });
  } catch (e) {
    throw new Error(writeReason(e), { cause: e });
  }
  return 'saved';
}
