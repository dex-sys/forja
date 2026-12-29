// The project files (S3-02, RF-41): the ones of the profile, one for each APK seen, and the ones
// the user saves where they like. What is on disk and cannot be used is never written over.
import type { Stats } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  FORMAT_VERSION,
  isProjectPath,
  MAX_PROJECT_BYTES,
  MAX_TEXT,
  newProject,
  parseProjectFile,
  PROJECT_SUFFIX,
  type ParsedProject,
  type ProjectFile,
  type ProjectInput,
  type Refusal,
  type Script,
} from '@shared/project-file';
import { isTemporaryName, stampOf, writeAtomic, type Stamp } from './atomic-write';
import { copyScripts, exists, folderOf, removeCopied, takeSessions, type Modes } from './script-files';

export const LINK_FORMAT = 'forja-link';
/** Automatic projects with nothing of the user's that are kept. */
export const KEPT_UNUSED = 20;

export interface Apk {
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}

export interface Loaded {
  /** Where the work goes. */
  readonly path: string;
  readonly file: ProjectFile;
  /** Of what is at `path` now; null if nothing is. */
  readonly stamp: Stamp | null;
  /** Something to tell the user, once. */
  readonly notice?: string;
  /** Why nothing may be written at `path`. */
  readonly blocked?: string;
  /** Its APK is another, or elsewhere, and the user said so: the file is to say it too. */
  readonly unwritten?: boolean;
}

export type Opened =
  | {
      readonly ok: true;
      readonly file: ProjectFile;
      readonly stamp: Stamp;
      /** The APK it names, made absolute. */
      readonly apkPath: string;
    }
  | { readonly ok: false; readonly message: string };

export function refusalMessage(refused: Refusal, detail: string): string {
  switch (refused) {
    case 'damaged':
      return `This project is damaged: ${detail}.`;
    case 'newer':
      return `This project was made by a newer Forja (format ${detail}); this one reads format ${String(FORMAT_VERSION)}.`;
    case 'notAProject':
      return 'This is not a Forja project.';
  }
}

const codeOf = (e: unknown) => (e instanceof Error && 'code' in e ? String(e.code) : '');

type Read =
  | { readonly kind: 'none' }
  /** Not to be touched: it could not be read, or it is not a file. */
  | { readonly kind: 'unreadable'; readonly why: string }
  | { readonly kind: 'link'; readonly to: string; readonly stamp: Stamp }
  | { readonly kind: 'project'; readonly parsed: ParsedProject; readonly stamp: Stamp };

function linkOf(content: string): string | null {
  try {
    const value: unknown = JSON.parse(content);
    if (typeof value !== 'object' || value === null) return null;
    const { format, path } = value as Record<string, unknown>;
    if (format !== LINK_FORMAT || typeof path !== 'string') return null;
    return isAbsolute(path) && path.length <= MAX_TEXT && isProjectPath(path) ? path : null;
  } catch {
    return null;
  }
}

type TextRead =
  | { readonly kind: 'none' }
  | { readonly kind: 'unreadable'; readonly why: string }
  | { readonly kind: 'tooLarge' | 'notText'; readonly stamp: Stamp }
  | { readonly kind: 'text'; readonly content: string; readonly stamp: Stamp };

/** A regular file of up to 20 MB, in UTF-8: Forja's projects, and those of jadx-gui. */
export async function readText(path: string): Promise<TextRead> {
  let info: Stats;
  let bytes: Buffer;
  try {
    info = await fs.stat(path);
    // A pipe or a device would never end.
    if (!info.isFile()) return { kind: 'unreadable', why: 'it is not a regular file' };
    if (info.size > MAX_PROJECT_BYTES) return { kind: 'tooLarge', stamp: stampOf(info) };
    bytes = await fs.readFile(path);
  } catch (e) {
    const code = codeOf(e);
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'none' };
    return { kind: 'unreadable', why: code === 'EACCES' ? 'access denied' : `error ${code}` };
  }
  const stamp = stampOf(info);
  try {
    // Fatal: writing back a file with its bad bytes replaced would change them.
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { kind: 'text', content, stamp };
  } catch {
    return { kind: 'notText', stamp };
  }
}

async function read(path: string): Promise<Read> {
  const found = await readText(path);
  if (found.kind === 'none' || found.kind === 'unreadable') return found;
  const { stamp } = found;
  if (found.kind !== 'text') {
    const detail = found.kind === 'tooLarge' ? 'it is larger than 20 MB' : 'it is not UTF-8';
    return { kind: 'project', parsed: { refused: 'damaged', detail }, stamp };
  }
  const { content } = found;
  const to = linkOf(content);
  return to === null
    ? { kind: 'project', parsed: parseProjectFile(content), stamp }
    : { kind: 'link', to, stamp };
}

/** The first folder below the root: what a relative path does not climb past. */
const tree = (path: string) => resolve(path).split('/')[1] ?? '';

/** How the project at `projectPath` writes the APK's: relative if both are in one tree. */
export function inputPathFor(projectPath: string, apkPath: string): string {
  const folder = dirname(resolve(projectPath));
  return tree(folder) === tree(apkPath) ? relative(folder, apkPath) : apkPath;
}

const hasUserWork = (file: ProjectFile) =>
  file.renames.length + file.notes.length + file.bookmarks.length > 0 || file.frida !== undefined;

async function moveIfThere(from: string, to: string): Promise<void> {
  if (await exists(from)) await fs.rename(from, to);
}

export class ProjectFiles {
  readonly dir: string;

  /** `userData/projects`. */
  constructor(dir: string) {
    this.dir = dir;
  }

  autoPath(sha256: string): string {
    return join(this.dir, `${sha256}${PROJECT_SUFFIX}`);
  }

  isOwn(path: string): boolean {
    return dirname(resolve(path)) === resolve(this.dir);
  }

  /**
   * `name`, or `name.2`… if that is taken: nothing put aside is ever written over. The folder of
   * the project goes with it, called the same.
   */
  async #putAside(path: string, suffix: string): Promise<string> {
    const folder = folderOf(path);
    let end = `.${suffix}`;
    for (let n = 2; (await exists(path + end)) || (await exists(folder + end)); n++) {
      end = `.${suffix}.${String(n)}`;
    }
    await moveIfThere(path, path + end);
    try {
      await moveIfThere(folder, folder + end);
    } catch (e) {
      // Both or none: one without the other is not found again.
      await moveIfThere(path + end, path);
      throw e;
    }
    return basename(path + end);
  }

  /** Who may read what is made beside the project at `path`. */
  modesFor(path: string): Modes {
    return this.isOwn(path) ? { folder: 0o700, file: 0o600 } : { folder: 0o777, file: 0o666 };
  }

  /**
   * Leaves the scripts of the project at `from` where one at `to` has them. If another project has
   * a folder there, both are put aside. Gives how to leave everything as it was, for when the
   * project itself cannot be written.
   */
  async takeScripts(
    from: string,
    to: string,
    scripts: readonly Script[],
  ): Promise<() => Promise<void>> {
    const nothing = () => Promise.resolve();
    if (resolve(from) === resolve(to)) return nothing;
    const folder = folderOf(to);
    if (this.isOwn(to)) await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const made = await copyScripts(folderOf(from), dirname(folder), scripts, this.modesFor(to));
    let aside: string | undefined;
    const back = async () => {
      if (aside === undefined) return;
      await moveIfThere(to + aside, to);
      await moveIfThere(folder + aside, folder);
    };
    try {
      // One without a project is only in the way of the scripts.
      if ((await exists(folder)) && (made !== null || (await exists(to)))) {
        aside = (await this.#putAside(to, 'kept')).slice(basename(to).length);
      }
      if (made) await fs.rename(made, folder);
    } catch (e) {
      if (made) await fs.rm(made, { recursive: true, force: true }).catch(() => undefined);
      await back();
      throw e;
    }
    return async () => {
      if (made) await fs.rm(folder, { recursive: true, force: true });
      await back();
    };
  }

  /** The project of the profile at `from` is at `to` now: its folder goes, or is put aside. */
  async leaveScripts(from: string, to: string, scripts: readonly Script[]): Promise<void> {
    const folder = folderOf(from);
    await takeSessions(folder, folderOf(to), this.modesFor(to)).catch(() => undefined);
    await removeCopied(folder, folderOf(to), scripts);
    if (!(await exists(folder))) return;
    let kept = `${folder}.kept`;
    for (let n = 2; await exists(kept); n++) kept = `${folder}.kept.${String(n)}`;
    await fs.rename(folder, kept);
  }

  /** The work of `apk`: of its project in the profile, or of the one that one points to. */
  async load(apk: Apk): Promise<Loaded> {
    const path = this.autoPath(apk.sha256);
    const input: ProjectInput = { path: apk.path, sha256: apk.sha256, size: apk.size };
    const fresh = newProject(input, { app: '', jadx: '', protocol: '' });
    await this.#touch(path);
    const found = await read(path);
    switch (found.kind) {
      case 'none':
        return { path, file: fresh, stamp: null };
      case 'unreadable':
        return blockedAt(path, fresh, `Its saved work could not be read (${found.why}).`);
      case 'link': {
        const target = await read(found.to);
        if (target.kind === 'project' && 'file' in target.parsed) {
          const { file } = target.parsed;
          if (file.inputs[0].sha256 === apk.sha256) {
            return { path: found.to, file, stamp: target.stamp };
          }
        }
        const name = basename(found.to);
        const parsed = target.kind === 'project' ? target.parsed : null;
        // Saved with another version of the app: that one is not to come back.
        const another = parsed !== null && 'file' in parsed;
        let why = 'cannot be used';
        if (target.kind === 'none') why = 'is not where it was';
        else if (another) why = 'is of another APK now';
        else if (parsed?.refused === 'newer') why = 'was made by a newer Forja';
        const blocked = `Its project, ${name}, ${why}.`;
        // Only ASCII: the window marks anything else in it, as the name may be made to deceive.
        const way = another ? '' : 'put that right and choose "Try again", or ';
        // A new one here would take the link's place, and that project would not be found again:
        // its drive may only be away.
        return {
          ...blockedAt(path, fresh, blocked),
          notice: `${blocked} Nothing you do is saved until you ${way}choose "Save project as".`,
        };
      }
      case 'project': {
        const { parsed } = found;
        if ('file' in parsed && parsed.file.inputs[0].sha256 === apk.sha256) {
          return { path, file: parsed.file, stamp: found.stamp };
        }
        if ('refused' in parsed && parsed.refused === 'newer') {
          return blockedAt(path, fresh, 'Its saved work was made by a newer Forja.');
        }
        try {
          const aside = await this.#putAside(path, 'damaged');
          return {
            path,
            file: fresh,
            stamp: null,
            notice: `Its saved work was damaged. It was kept as ${aside}, and a new one was started.`,
          };
        } catch {
          return blockedAt(path, fresh, 'Its saved work is damaged.');
        }
      }
    }
  }

  /** A project the user chose. */
  async open(projectPath: string): Promise<Opened> {
    const found = await read(projectPath);
    switch (found.kind) {
      case 'none':
        return { ok: false, message: `File not found: ${basename(projectPath)}` };
      case 'unreadable':
        return { ok: false, message: `The project cannot be read: ${found.why}.` };
      case 'link':
        return { ok: false, message: refusalMessage('notAProject', '') };
      case 'project': {
        const { parsed, stamp } = found;
        if ('refused' in parsed) {
          return { ok: false, message: refusalMessage(parsed.refused, parsed.detail) };
        }
        const apkPath = resolve(dirname(resolve(projectPath)), parsed.file.inputs[0].path);
        return { ok: true, file: parsed.file, stamp, apkPath };
      }
    }
  }

  /**
   * From now on, the APK `sha256` opens the project at `target`. `moved`: what the profile had for
   * it is now there; if not, any work in it is put aside, not lost.
   */
  async writeLink(sha256: string, target: string, moved: boolean): Promise<void> {
    const path = this.autoPath(sha256);
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const found = await read(path);
    const spare =
      found.kind === 'none' ||
      found.kind === 'link' ||
      (found.kind === 'project' &&
        'file' in found.parsed &&
        (moved || !hasUserWork(found.parsed.file)));
    if (!spare) await this.#putAside(path, 'kept');
    await writeAtomic(path, `${JSON.stringify({ format: LINK_FORMAT, path: target })}\n`, {
      newMode: 0o600,
    });
  }

  /**
   * Marks a file of the profile as used now, for `prune`: by its time of change, as reading alone
   * moves the access one. Before reading it, so that the saver compares the new time.
   */
  async #touch(path: string): Promise<void> {
    const info = await fs.lstat(path).catch(() => null);
    const now = new Date();
    if (info?.isFile()) await fs.utimes(path, now, now).catch(() => undefined);
  }

  /**
   * Removes the profile's projects with nothing made by the user, but the ones used last, and
   * what a write cut in the middle left. Before anything is written there. Links stay, also those
   * to nowhere: a drive may only be away, and `load` says so. Nothing outside the profile is ever
   * touched.
   */
  async prune(): Promise<void> {
    const names = await fs.readdir(this.dir).catch(() => []);
    const unused: { path: string; used: number }[] = [];
    for (const name of names) {
      if (isTemporaryName(name)) await fs.rm(join(this.dir, name), { recursive: true, force: true });
      if (!name.endsWith(PROJECT_SUFFIX)) continue;
      const path = join(this.dir, name);
      const info = await fs.lstat(path).catch(() => null);
      if (!info?.isFile()) continue;
      const found = await read(path);
      if (found.kind !== 'project' || !('file' in found.parsed)) continue;
      // A folder beside it is work too, whatever the project says.
      if (hasUserWork(found.parsed.file) || (await exists(folderOf(path)))) continue;
      unused.push({ path, used: info.mtimeMs });
    }
    unused.sort((a, b) => b.used - a.used);
    for (const { path } of unused.slice(KEPT_UNUSED)) await fs.rm(path, { force: true });
  }
}

function blockedAt(path: string, file: ProjectFile, blocked: string): Loaded {
  return { path, file, stamp: null, blocked };
}
