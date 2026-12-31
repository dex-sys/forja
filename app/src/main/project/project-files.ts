// The project files (S3-02, RF-41): the ones of the profile, one for each APK seen, and the ones
// the user saves where they like, each in one file (ADR-0011). What is on disk and cannot be used is
// never written over.
import { createHash, randomUUID } from 'node:crypto';
import type { Stats } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  FORMAT_VERSION,
  isArchivePath,
  isProjectPath,
  JSON_SUFFIX,
  MAX_PROJECT_BYTES,
  MAX_TEXT,
  newProject,
  parseProjectFile,
  PROJECT_SUFFIX,
  type ParsedProject,
  type ProjectFile,
  type ProjectInput,
  scriptsOf,
  type Refusal,
  type Script,
} from '@shared/project-file';
import { Archive, BadArchive, MAX_ARCHIVE_BYTES } from './archive';
import { isTemporaryName, stampOf, writeAtomic, type Stamp } from './atomic-write';
import type { Written } from './project-saver';
import {
  copyScripts,
  exists,
  folderBeside,
  folderProblem,
  makeFolder,
  otherScripts,
  removeCopied,
  scriptsIn,
  unpackScripts,
  type Modes,
  type ScriptsPlace,
} from './script-files';

export const LINK_FORMAT = 'forja-link';
/** Automatic projects with nothing of the user's that are kept. */
export const KEPT_UNUSED = 20;
/** The scripts of the projects in one file, while they are open. In the folder of the profile. */
const OPEN = 'open';
/** In each: which state of its project they are the scripts of. */
const OF = 'project.json';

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
  /** What it has besides its JSON, if it is a project in one file. */
  readonly archive?: Archive | undefined;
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
      readonly archive?: Archive | undefined;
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
  | { readonly kind: 'project'; readonly parsed: ParsedProject; readonly stamp: Stamp; readonly archive?: Archive };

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

type BytesRead =
  | Extract<TextRead, { kind: 'none' | 'unreadable' }>
  | { readonly kind: 'tooLarge'; readonly stamp: Stamp }
  | { readonly kind: 'bytes'; readonly bytes: Buffer; readonly stamp: Stamp };

async function readBytes(path: string, max: number): Promise<BytesRead> {
  let info: Stats;
  let bytes: Buffer;
  try {
    info = await fs.stat(path);
    // A pipe or a device would never end.
    if (!info.isFile()) return { kind: 'unreadable', why: 'it is not a regular file' };
    if (info.size > max) return { kind: 'tooLarge', stamp: stampOf(info) };
    bytes = await fs.readFile(path);
  } catch (e) {
    const code = codeOf(e);
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'none' };
    return { kind: 'unreadable', why: code === 'EACCES' ? 'access denied' : `error ${code}` };
  }
  return { kind: 'bytes', bytes, stamp: stampOf(info) };
}

/** Fatal: writing back a file with its bad bytes replaced would change them. */
function decoded(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** A regular file of up to 20 MB, in UTF-8: Forja's projects, and those of jadx-gui. */
export async function readText(path: string): Promise<TextRead> {
  const found = await readBytes(path, MAX_PROJECT_BYTES);
  if (found.kind !== 'bytes') return found;
  const { bytes, stamp } = found;
  const content = decoded(bytes);
  return content === null ? { kind: 'notText', stamp } : { kind: 'text', content, stamp };
}

/** A project in one file. */
async function readArchive(path: string): Promise<Read> {
  const found = await readBytes(path, MAX_ARCHIVE_BYTES);
  if (found.kind === 'none' || found.kind === 'unreadable') return found;
  const { stamp } = found;
  const damaged = (detail: string): Read => ({ kind: 'project', parsed: { refused: 'damaged', detail }, stamp });
  if (found.kind === 'tooLarge') return damaged('it is larger than 80 MB');
  try {
    const { json, archive } = await Archive.read(found.bytes);
    if (json === null) return { kind: 'project', parsed: { refused: 'notAProject', detail: '' }, stamp };
    const content = decoded(json);
    if (content === null) return damaged('it is not UTF-8');
    const parsed = parseProjectFile(content);
    if (!('file' in parsed)) return { kind: 'project', parsed, stamp };
    return { kind: 'project', parsed, stamp, archive: archive.listing(scriptsOf(parsed.file).scripts) };
  } catch (e) {
    if (e instanceof BadArchive) return damaged(e.message);
    throw e;
  }
}

async function read(path: string): Promise<Read> {
  if (isArchivePath(path)) return readArchive(path);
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

const OWN_MODES: Modes = { folder: 0o700, file: 0o600 };
const ofText = (path: string, { mtimeMs, size }: Stamp) => `${JSON.stringify({ path: resolve(path), mtimeMs, size })}\n`;
const readFileOr = (path: string) => fs.readFile(path, 'utf8').catch(() => null);

export class ProjectFiles {
  readonly dir: string;
  /** Projects in one file whose scripts could not be taken out, and the empty place they have instead. */
  readonly #elsewhere = new Map<string, string>();

  /** `userData/projects`. */
  constructor(dir: string) {
    this.dir = dir;
  }

  autoPath(sha256: string): string {
    return join(this.dir, `${sha256}${JSON_SUFFIX}`);
  }

  isOwn(path: string): boolean {
    return dirname(resolve(path)) === resolve(this.dir);
  }

  /** Where the scripts of the project at `path` are while it is open. */
  folderOf(path: string): string {
    if (!isArchivePath(path)) return folderBeside(path);
    const name = createHash('sha256').update(resolve(path)).digest('hex').slice(0, 32);
    return join(this.dir, OPEN, this.#elsewhere.get(resolve(path)) ?? name);
  }

  placeOf(path: string): ScriptsPlace {
    const folder = this.folderOf(path);
    if (!isArchivePath(path)) return { folder, where: `the folder ${basename(folder)}, beside the project` };
    const where = this.#elsewhere.has(resolve(path))
      ? "Forja's own folder, which could not be written (what the project has of them stays in it)"
      : 'the project file';
    return { folder, where };
  }

  /**
   * Leaves the scripts of a project in one file in their folder. Those that are there stay if they
   * are of this very file: Forja, or another program, may have been cut before they were in it.
   * Gives those that the project does not know of, for the same reason.
   */
  async unpack(
    path: string,
    archive: Archive,
    scripts: readonly Script[],
    stamp: Stamp | null,
  ): Promise<string[]> {
    this.#elsewhere.delete(resolve(path));
    try {
      const texts = archive.texts(scripts);
      if (!(await this.#unpack(path, texts, stamp))) return [];
      return await otherScripts(this.folderOf(path), [...texts.keys(), ...scripts.map((s) => s.file)]).catch(() => []);
    } catch (e) {
      // What is there may be of an older file: it is not to be taken for what somebody wrote since.
      this.#elsewhere.set(resolve(path), randomUUID());
      throw e;
    }
  }

  /** Whether what there was in the folder has stayed. */
  async #unpack(path: string, texts: ReadonlyMap<string, Uint8Array>, stamp: Stamp | null): Promise<boolean> {
    const folder = this.folderOf(path);
    await fs.mkdir(dirname(folder), { recursive: true, mode: 0o700 });
    const problem = await folderProblem(folder);
    // A link would lead out of there.
    const usable = problem === null || problem === 'missing';
    if (stamp === null || !usable || (await readFileOr(join(folder, OF))) !== ofText(path, stamp)) {
      await unpackScripts(folder, texts, OWN_MODES);
      if (stamp) await this.#note(path, stamp);
      return false;
    }
    // Somebody may have taken it away: the user can see where it is.
    await makeFolder(folder, OWN_MODES);
    for (const [file, bytes] of texts) {
      await fs.writeFile(join(scriptsIn(folder), file), bytes, { flag: 'wx', mode: 0o600 }).catch((e: unknown) => {
        if (codeOf(e) !== 'EEXIST') throw e;
      });
    }
    await this.#touch(join(folder, OF));
    return true;
  }

  /** The scripts in the folder of `path` are those of that file as it is now. */
  async #note(path: string, stamp: Stamp): Promise<void> {
    await writeAtomic(join(this.folderOf(path), OF), ofText(path, stamp), { newMode: 0o600 });
  }

  /** Writes a project in one file, with its scripts as they are in their folder now. */
  async writeArchive(
    path: string,
    file: ProjectFile,
    text: string,
    before: Archive,
  ): Promise<Written> {
    const { scripts } = scriptsOf(file);
    const archive = await before.taking(this.folderOf(path), scripts);
    const stamp = await writeAtomic(path, await archive.file(text, scripts));
    // Without it they are taken from the file next time, which has them.
    await this.#note(path, stamp).catch(() => undefined);
    return { stamp, archive };
  }

  /**
   * `name`, or `name.2`… if that is taken: nothing put aside is ever written over. The folder of
   * the project goes with it, called the same.
   */
  async #putAside(path: string, suffix: string): Promise<string> {
    const folder = folderBeside(path);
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

  /** Whether `path` is anywhere in the folder of the profile: not a place to save in. */
  isInside(path: string): boolean {
    return resolve(path).startsWith(resolve(this.dir) + sep);
  }

  /** A name that nothing has, for the project at `jsonPath` in one file. */
  async freeName(jsonPath: string): Promise<string> {
    const stem = resolve(jsonPath).replace(/\.forja\.json$/i, '');
    let path = `${stem}${PROJECT_SUFFIX}`;
    for (let n = 2; await exists(path); n++) path = `${stem}-${String(n)}${PROJECT_SUFFIX}`;
    return path;
  }

  /**
   * Puts `paths` aside, those that there are, all with one ending; gives it, and how to undo it.
   * `later` can take that ending too: nothing is called so.
   */
  async setAside(
    paths: readonly string[],
    later: string,
  ): Promise<{ readonly end: string; undo(): Promise<void> }> {
    let end = '.kept';
    const taken = async () =>
      (await Promise.all([...paths, later].map((path) => exists(path + end)))).some(Boolean);
    for (let n = 2; await taken(); n++) end = `.kept.${String(n)}`;
    const undo = async () => {
      for (const path of paths) if (!(await exists(path))) await moveIfThere(path + end, path);
    };
    try {
      for (const path of paths) await moveIfThere(path, path + end);
    } catch (e) {
      await undo().catch(() => undefined);
      throw e;
    }
    return { end, undo };
  }

  /** Who may read what is made beside the project at `path`. */
  modesFor(path: string): Modes {
    return this.isOwn(path) || isArchivePath(path) ? OWN_MODES : { folder: 0o777, file: 0o666 };
  }

  /**
   * Leaves the scripts of the project at `from` where the one of the profile at `to` has them. If another project has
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
    const folder = this.folderOf(to);
    if (this.isOwn(to)) await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const made = await copyScripts(this.folderOf(from), dirname(folder), scripts, this.modesFor(to));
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

  /**
   * The project of the profile at `from` is at `to` now: its folder goes, or is put aside with what
   * else it has. Gives where, then.
   */
  async leaveScripts(from: string, to: string, scripts: readonly Script[]): Promise<string | null> {
    const folder = this.folderOf(from);
    await removeCopied(folder, this.folderOf(to), scripts);
    if (!(await exists(folder))) return null;
    let kept = `${folder}.kept`;
    for (let n = 2; await exists(kept); n++) kept = `${folder}.kept.${String(n)}`;
    await fs.rename(folder, kept);
    return kept;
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
            return { path: found.to, file, stamp: target.stamp, archive: target.archive };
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
        const { parsed, stamp, archive } = found;
        if ('refused' in parsed) {
          return { ok: false, message: refusalMessage(parsed.refused, parsed.detail) };
        }
        const apkPath = resolve(dirname(resolve(projectPath)), parsed.file.inputs[0].path);
        return { ok: true, file: parsed.file, stamp, archive, apkPath };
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

  /** Whether opening `sha256` alone opens the project at `path`. */
  async leadsTo(sha256: string, path: string): Promise<boolean> {
    const found = await read(this.autoPath(sha256));
    return found.kind === 'link' && resolve(found.to) === resolve(path);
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
      if (!name.endsWith(JSON_SUFFIX)) continue;
      const path = join(this.dir, name);
      const info = await fs.lstat(path).catch(() => null);
      if (!info?.isFile()) continue;
      const found = await read(path);
      if (found.kind !== 'project' || !('file' in found.parsed)) continue;
      // A folder beside it is work too, whatever the project says.
      if (hasUserWork(found.parsed.file) || (await exists(folderBeside(path)))) continue;
      unused.push({ path, used: info.mtimeMs });
    }
    unused.sort((a, b) => b.used - a.used);
    for (const { path } of unused.slice(KEPT_UNUSED)) await fs.rm(path, { force: true });
    await this.#pruneOpen();
  }

  /** The scripts of the projects open last stay, for `unpack`; all are in their files. */
  async #pruneOpen(): Promise<void> {
    const open = join(this.dir, OPEN);
    const folders: { path: string; used: number }[] = [];
    for (const name of await fs.readdir(open).catch(() => [])) {
      const path = join(open, name);
      if (isTemporaryName(name)) {
        await fs.rm(path, { recursive: true, force: true });
        continue;
      }
      const info = await fs.lstat(join(path, OF)).catch(() => null);
      folders.push({ path, used: info?.mtimeMs ?? 0 });
    }
    folders.sort((a, b) => b.used - a.used);
    for (const { path } of folders.slice(KEPT_UNUSED)) await fs.rm(path, { recursive: true, force: true });
  }
}

function blockedAt(path: string, file: ProjectFile, blocked: string): Loaded {
  return { path, file, stamp: null, blocked };
}
