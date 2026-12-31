// The open project's work (S3-02): which file it lives in, what opening a project does, and
// saving before anything that would lose it. The dialogs and the window are given from outside.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import type { FileState, Notice, ProjectState, RenameAnswer, WorkAnswer } from '@shared/project';
import { NO_FILE } from '@shared/project';
import {
  ErrorCodes,
  Methods,
  MAX_RENAMES,
  type NodeDescribeResult,
  type NodeRenameResult,
  type RenamesCheckResult,
} from '@shared/protocol';
import type { ScriptAnswer, ScriptStamp, ScriptState } from '@shared/scripts';
import {
  parseJadxProject,
  planImport,
  withImported,
  withoutImported,
  type JadxChecked,
  type JadxProject,
} from '@shared/jadx-project';
import {
  applyMarks,
  applyRename,
  bookmarksOf,
  isArchivePath,
  isProjectPath,
  joinMarks,
  joinUi,
  mergeUi,
  notesOf,
  parseMarkChange,
  parseUiWork,
  PROJECT_SUFFIX,
  renamesOf,
  isScriptFile,
  scriptKey,
  MAX_SCRIPT_BYTES,
  MAX_SCRIPTS,
  scriptsOf,
  withScripts,
  type MarkChange,
  type ProjectFile,
  type Script,
  type UiWork,
} from '@shared/project-file';
import { writeAtomic, writeReason, type Stamp } from './atomic-write';
import { Archive } from './archive';
import { importedText, importQuestion, type ImportQuestion } from './jadx-import';
import type { FileCheck } from './open-file';
import { inputPathFor, readText, type Apk, type Loaded, type ProjectFiles } from './project-files';
import { ProjectSaver, textOf, type SaverState } from './project-saver';
import type { RecentEntry } from './recents';
import { setAll, type EngineRequest } from './rename-service';
import {
  createScript,
  folderBeside,
  isAllCopied,
  named,
  readScript,
  removeScript,
  renameScript,
  scriptReason,
  scriptsIn,
  scriptsNotice,
  writeAgain,
  writeScript,
} from './script-files';
import type { ApprovedScripts } from './approved-scripts';

/** How long quitting, or opening something else, waits for a write. */
export const FLUSH_TIMEOUT_MS = 3000;

export interface WorkController {
  readonly state: ProjectState;
  open(path: string, rememberAs?: string): Promise<void>;
  refuse(name: string, message: string): void;
  recover(
    sameFile: () => Promise<boolean>,
    beforeReady?: (request: EngineRequest) => Promise<void>,
  ): Promise<boolean>;
  onState(listener: (s: ProjectState) => void): unknown;
}

export type GiveUp = 'Open anyway' | 'Quit anyway';

export interface WorkDialogs {
  /** The APK of a project is not at `apkPath`: where it is now, or null. */
  locate(apkPath: string): Promise<string | null>;
  /** The APK is not the one the project was saved with: open it all the same? */
  confirmChanged(): Promise<boolean>;
  /** The project file was changed outside. */
  conflict(): Promise<'reload' | 'keep' | 'later'>;
  /** It could not be saved: go on and lose what is not saved? */
  giveUp(reason: string, choice: GiveUp): Promise<boolean>;
  /** A rename waits for a class being decompiled: whether to go on without it (#195). */
  renameWaits(choice: GiveUp): Promise<boolean>;
  /**
   * The project is a JSON and a folder, as those of before 1.0.0: make it one file? The old ones go
   * to the trash, or stay with another name.
   */
  oneFile(names: { readonly old: string; readonly now: string }): Promise<'trash' | 'keep' | 'later'>;
  saveAs(defaultPath: string): Promise<string | null>;
  failed(reason: string): Promise<void>;
  /** Which jadx-gui project to import, or null. */
  chooseJadx(): Promise<string | null>;
  /** Import it, once told what goes in and what does not? */
  confirmImport(question: ImportQuestion): Promise<boolean>;
  importFailed(reason: string): Promise<void>;
}

export interface ProjectWorkDeps {
  readonly files: ProjectFiles;
  readonly approved: ApprovedScripts;
  readonly controller: WorkController;
  readonly dialogs: WorkDialogs;
  readonly checkFile: (path: string) => Promise<FileCheck>;
  /** To the engine that holds the open project. */
  readonly request: EngineRequest;
  /** Asks the window to send its work as it is now; resolves once it has, or will not. */
  readonly collect: () => Promise<void>;
  readonly versions: { readonly app: string; readonly protocol: string };
  readonly remember: (entry: RecentEntry) => void;
  /** It is not there any more: another file has taken its place. */
  readonly forget: (path: string) => void;
  readonly trash: (path: string) => Promise<void>;
  readonly onFileState: (state: FileState) => void;
  readonly flushTimeoutMs?: number;
}

type OpenState = Extract<ProjectState, { kind: 'open' }>;

interface Current {
  readonly saver: ProjectSaver;
  readonly apk: Apk;
  readonly jadx: string;
  readonly classCount: number;
  readonly session: number;
  readonly notice?: Notice | undefined;
  /** The scripts of its list that are not there, or cannot be used. */
  readonly missing?: Notice | undefined;
  /**
   * Names of the file the engine does not have. Changed in place, as `unsent`: a "Save as" under
   * way knows its project by the object.
   */
  unapplied: number;
  /** Of the notice that says so: another one when they are others. In place, too. */
  unappliedId: number;
  /** The file took other names while settling, and the engine has not had them. */
  unsent?: boolean;
}

/** What a script was before it was deleted, to put it back. */
interface Removed {
  readonly session: number;
  readonly script: Script;
  readonly index: number;
  /** Null: its file could not be used, and is still there or never was. */
  readonly text: string | null;
  readonly approved: boolean;
}
/** Each may have 1 MB. */
const MAX_REMOVED = 20;

/** A project the user chose, waiting for its APK to open. */
interface Pending {
  readonly apkPath: string;
  readonly loaded: Loaded;
  /**
   * The saver of the project it opens again: what changes until the open is under way
   * counts too, so the file is taken from it once it ends.
   */
  readonly from?: ProjectSaver;
  ended?: Promise<unknown>;
  /** It is the open project now. */
  used?: boolean;
}

/** The same names for the same symbols: the order of the entries says nothing by itself. */
const sameRenames = (a: ProjectFile, b: ProjectFile) => {
  const of = (file: ProjectFile) =>
    JSON.stringify(renamesOf(file).renames.map((r) => [r.node, r.name, r.jadx]).sort());
  return of(a) === of(b);
};

const sameStamp = (a: Stamp, b: Stamp | null | undefined) =>
  a.mtimeMs === b?.mtimeMs && a.size === b.size;

/** Why a script was not written, to show. */
function whyNot({ refused, detail }: Extract<ScriptAnswer, { refused: unknown }>): string {
  if (refused === 'tooLarge') return 'it is larger than 1 MB';
  if (refused === 'changed') return 'another program changed it';
  return (detail ?? 'it could not be written').replace(/\.$/, '');
}

const isCancelled = (e: unknown) =>
  e instanceof Error && 'code' in e && e.code === ErrorCodes.RequestCancelled;

const notApplied = (n: number) =>
  `${n === 1 ? '1 name was' : `${String(n)} names were`} not applied; ${n === 1 ? 'it is' : 'they are'} kept in the project.`;

/** Rejects once `over`: a project may name a file so large that nobody waits for it. */
export async function sha256Of(path: string, over: () => boolean = () => false): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    if (over()) throw new Error('Another file was opened.');
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

const isFolder = (path: string) =>
  fs.stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

const gone = (path: string) =>
  fs.stat(path).then(
    () => false,
    (e: unknown) => e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'),
  );

export class ProjectWork {
  readonly #deps: ProjectWorkDeps;
  readonly #pruned: Promise<unknown>;
  #current: Current | undefined;
  #pending: Pending | undefined;
  #attaching: Promise<unknown> = Promise.resolve();
  /** One rename at a time, in the order asked: engine, then file (S3-01). */
  #renaming: Promise<unknown> = Promise.resolve();
  /** Of the rename the engine has now. */
  #renameNow: AbortController | undefined;
  /** A question or a "Save as" write under way, which settling waits for. */
  #asking: Promise<unknown> | undefined;
  /** One thing at a time with the folder of the scripts: also "Save as", which copies it. */
  #filing: Promise<unknown> = Promise.resolve();
  /** The scripts whose last write was refused, and why: asked about before anything loses them. */
  readonly #unwritten = new Map<string, string>();
  /** What the user let go of, to not ask twice in one open. */
  #letGo = '';
  readonly #removed = new Map<string, Removed>();
  /** Counts the changes between open and not: a load that one overtakes is dropped. */
  #generation = 0;
  /** While settling, a conflict is asked about there and not twice. */
  #settling = false;
  /** How many `openPath` are under way. */
  #opens = 0;
  #sessions = 0;
  #notices = 0;
  /** Counts what was asked to open: a newer one drops the older. */
  #turn = 0;
  #isOpen = false;
  #importing = false;
  /** The projects of two pieces that are to stay so: not asked again in this run. */
  readonly #inPieces = new Set<string>();

  constructor(deps: ProjectWorkDeps) {
    this.#deps = deps;
    this.#pruned = deps.files.prune().catch(() => undefined);
    deps.controller.onState((s) => {
      this.#onState(s);
    });
  }

  get fileState(): FileState {
    const now = this.#current;
    if (!now) return NO_FILE;
    const { saver } = now;
    return {
      session: now.session,
      name: this.#deps.files.isOwn(saver.path) ? null : basename(saver.path),
      ...saver.state,
      notices: [
        ...(now.notice ? [now.notice] : []),
        ...(now.missing ? [now.missing] : []),
        ...(now.unapplied > 0 ? [{ id: now.unappliedId, text: notApplied(now.unapplied) }] : []),
      ],
    };
  }

  /** Of the open project; null without one. It may not be there. */
  get scriptsFolder(): string | null {
    return this.#current ? this.#deps.files.folderOf(this.#current.saver.path) : null;
  }

  /** Where what is made of the open project is offered to be saved: by the project, or by its APK. */
  get folder(): string | null {
    const now = this.#current;
    if (!now) return null;
    return dirname(this.#deps.files.isOwn(now.saver.path) ? now.apk.path : now.saver.path);
  }

  /** The file of a script, for another program. */
  scriptPath(session: number, id: string): string | null {
    const now = this.#current;
    const script = now?.session === session && scriptsOf(now.saver.file).scripts.find((s) => s.id === id);
    return now && script ? join(scriptsIn(this.#deps.files.folderOf(now.saver.path)), script.file) : null;
  }

  async work(): Promise<WorkAnswer | null> {
    await this.#attaching;
    const now = this.#current;
    if (!now) return null;
    const { file } = now.saver;
    const { bookmarks, unread } = bookmarksOf(file);
    return {
      session: now.session,
      ui: file.ui,
      ...notesOf(file),
      bookmarks,
      unreadBookmarks: unread,
      renames: renamesOf(file).renames,
      unreadRenames: renamesOf(file).unread,
    };
  }

  /**
   * Renames a symbol in the engine and then in the file; a lost answer writes nothing, so a
   * restart gives the old name everywhere. `null` if `session` is not the open one any more.
   */
  rename(session: number, node: string, name: string | null): Promise<RenameAnswer | null> {
    const done = this.#renaming.then(() => this.#rename(session, node, name));
    this.#renaming = done.catch(() => undefined);
    return done;
  }

  /**
   * Cancels the rename under way (#195): one waiting for a class to be decompiled changes nothing
   * and answers null. One the engine has begun is done all the same.
   */
  cancelRename(session: number): void {
    if (this.#current?.session === session) this.#cancelNow();
  }

  /** The window's process ended: whoever asked for a rename is gone. Resolves once none is under way. */
  async windowLost(): Promise<void> {
    this.#cancelNow();
    await this.#renamed();
  }

  #cancelNow(): void {
    this.#renameNow?.abort();
  }

  /** Whether `done` ends before too long. */
  async #inTime(done: Promise<unknown>): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((end) => {
      timer = setTimeout(() => {
        end(false);
      }, this.#deps.flushTimeoutMs ?? FLUSH_TIMEOUT_MS);
    });
    const ended = await Promise.race([done.then(() => true), late]);
    clearTimeout(timer);
    return ended;
  }

  /** Whether the renames under way are done: one may wait for minutes (#195). */
  async #renamed(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((done) => {
      timer = setTimeout(() => {
        done(false);
      }, (this.#deps.flushTimeoutMs ?? FLUSH_TIMEOUT_MS) / 2);
    });
    const done = await Promise.race([this.#renaming.then(() => true), late]);
    clearTimeout(timer);
    return done;
  }

  async #rename(
    session: number,
    node: string,
    name: string | null,
  ): Promise<RenameAnswer | null> {
    const before = this.#current;
    if (before?.session !== session) return null;
    const { renames } = renamesOf(before.saver.file);
    if (name !== null && renames.length >= MAX_RENAMES && !renames.some((r) => r.node === node)) {
      return { refused: 'full' };
    }
    const asked = new AbortController();
    this.#renameNow = asked;
    let result: NodeRenameResult;
    try {
      result = await this.#deps.request<NodeRenameResult>(
        Methods.nodeRename,
        { nodeId: node, name },
        asked.signal,
      );
    } catch (e) {
      // By the user, or by the engine as it opens another APK: nothing changed.
      if (isCancelled(e)) return null;
      throw e;
    } finally {
      if (this.#renameNow === asked) this.#renameNow = undefined;
    }
    // "Save as" keeps the session and takes another saver: the one of now.
    const now = this.#current;
    if (now?.session !== session) return null;
    if (result.refused) {
      const { reason, detail } = result.refused;
      return { refused: reason, ...(detail != null && { detail }) };
    }
    const { changed, family } = result;
    const applied = applyRename(now.saver.file, node, family, name, now.jadx);
    now.saver.change((file) => applyRename(file, node, family, name, now.jadx).file);
    return { name: result.name, before: applied.before, changed, family };
  }

  changed(session: number, ui: UiWork): void {
    if (this.#current?.session === session) this.#current.saver.update(ui);
  }

  marksChanged(session: number, change: MarkChange): void {
    if (this.#current?.session !== session) return;
    this.#current.saver.change((file) => applyMarks(file, change));
  }

  #filed<T>(run: () => Promise<T>): Promise<T> {
    const done = this.#filing.then(run);
    this.#filing = done.catch(() => undefined);
    return done;
  }

  /** The scripts of the project, read now: another program may have changed them. */
  scripts(session: number): Promise<readonly ScriptState[] | null> {
    return this.#filed(async () => {
      const now = this.#current;
      if (now?.session !== session) return null;
      const states: ScriptState[] = [];
      for (const script of scriptsOf(now.saver.file).scripts) states.push(await this.#stateOf(now, script));
      await this.#look(now);
      return states;
    });
  }

  /** Something changed in their folder: another program may have written one. */
  async scriptsEdited(): Promise<void> {
    await this.#filed(async () => {
      if (this.#current) await this.#look(this.#current);
    });
  }

  /** What another program wrote in a script goes to the file of the project too. */
  async #look({ saver }: Current): Promise<void> {
    const { archive, path, file } = saver;
    if (!archive) return;
    const now = await archive.taking(this.#deps.files.folderOf(path), scriptsOf(file).scripts);
    if (now !== archive) saver.scriptsChanged();
  }

  /** One of them, without reading the others. */
  script(session: number, id: string): Promise<ScriptState | null> {
    return this.#filed(async () => {
      const now = this.#current;
      const script = now?.session === session && scriptsOf(now.saver.file).scripts.find((s) => s.id === id);
      return now && script ? this.#stateOf(now, script) : null;
    });
  }

  async #stateOf(now: Current, script: Script): Promise<ScriptState> {
    const read = await readScript(this.#deps.files.folderOf(now.saver.path), script.file);
    if ('problem' in read) return { ...script, ...read };
    return { ...script, ...read, approved: await this.#deps.approved.has(script.id, read.text) };
  }

  /** The folder of the scripts, once it can be written in. */
  async #scriptsFolder(path: string) {
    const { files } = this.#deps;
    const folder = files.folderOf(path);
    if (files.isInside(folder)) await fs.mkdir(dirname(folder), { recursive: true, mode: 0o700 });
    return { folder, modes: files.modesFor(path) };
  }

  /** What `run` does with one script of the project of `session`, one at a time. */
  #withScript(
    session: number,
    id: string,
    run: (now: Current, script: Script) => Promise<ScriptAnswer | null>,
  ): Promise<ScriptAnswer | null> {
    return this.#filed(async () => {
      const now = this.#current;
      if (now?.session !== session) return null;
      const script = scriptsOf(now.saver.file).scripts.find((s) => s.id === id);
      if (!script) return { refused: 'changed' };
      try {
        return await run(now, script);
      } catch (e) {
        return { refused: 'failed', detail: scriptReason(e) };
      }
    });
  }

  #changeScript(now: Current, script: Script): void {
    now.saver.change((f) =>
      withScripts(f, scriptsOf(f).scripts.map((s) => (s.id === script.id ? script : s))),
    );
  }

  /** A new script, with another name if there is one called so. Its file first: a cut loses nothing. */
  addScript(session: number, file: string, text: string): Promise<ScriptAnswer | null> {
    const createdAt = new Date().toISOString();
    return this.#filed(() =>
      this.#addScript(session, { id: randomUUID(), file, enabled: true, createdAt }, text, true),
    );
  }

  async #addScript(
    session: number,
    wanted: Script,
    text: string,
    approved: boolean,
    index = MAX_SCRIPTS,
  ): Promise<ScriptAnswer | null> {
    const now = this.#current;
    if (now?.session !== session) return null;
    const { path, blocked } = now.saver;
    if (blocked !== undefined) return { refused: 'failed', detail: blocked };
    if (!isScriptFile(wanted.file)) return { refused: 'name' };
    if (Buffer.byteLength(text) > MAX_SCRIPT_BYTES) return { refused: 'tooLarge' };
    const { scripts } = scriptsOf(now.saver.file);
    if (scripts.length >= MAX_SCRIPTS) return { refused: 'full' };
    let made;
    try {
      const { folder, modes } = await this.#scriptsFolder(path);
      made = await createScript(folder, wanted.file, text, scripts, modes);
    } catch (e) {
      return { refused: 'failed', detail: scriptReason(e) };
    }
    if (approved) await this.#deps.approved.add(wanted.id, text);
    // The names are taken again by "Reload it": the project of now, if it is still the same.
    const after = this.#current;
    if (after?.session !== session) {
      await removeScript(this.#deps.files.folderOf(path), made.file).catch(() => undefined);
      return null;
    }
    const script = { ...wanted, file: made.file };
    after.saver.change((f) => withScripts(f, scriptsOf(f).scripts.toSpliced(index, 0, script)));
    return { script: { ...script, text, stamp: made.stamp, approved } };
  }

  /**
   * What the user wrote in a script, unless its file is not the one of `stamp` any more; null: it is
   * not there, and is made again. What was approved goes on so; what was not still has to be read,
   * as what is made again: nobody knows here what it came from.
   */
  async writeScript(
    session: number,
    id: string,
    text: string,
    stamp: ScriptStamp | null,
  ): Promise<ScriptAnswer | null> {
    let name = 'A script';
    const answer = await this.#withScript(session, id, async (now, script) => {
      name = script.file;
      const { approved: known } = this.#deps;
      if (Buffer.byteLength(text) > MAX_SCRIPT_BYTES) return { refused: 'tooLarge' };
      const { folder, modes } = await this.#scriptsFolder(now.saver.path);
      let approved = false;
      let written;
      if (stamp) {
        const before = await this.#stateOf(now, script);
        if (!('stamp' in before) || !sameStamp(before.stamp, stamp)) return { refused: 'changed' };
        approved = before.approved;
        written = await writeScript(folder, script.file, text, stamp);
      } else written = await writeAgain(folder, script.file, text, modes);
      if (written === 'changed') return { refused: 'changed' };
      if (approved) await known.add(id, text);
      this.#current?.saver.scriptsChanged();
      return { script: { ...script, text, stamp: written, approved: await known.has(id, text) } };
    });
    if (answer && 'refused' in answer) {
      this.#unwritten.set(id, `${name} has changes that are not saved: ${whyNot(answer)}.`);
    } else this.#unwritten.delete(id);
    return answer;
  }

  /** Its file first, as in `addScript`. */
  renameScript(session: number, id: string, file: string): Promise<ScriptAnswer | null> {
    return this.#withScript(session, id, async (now, script) => {
      if (!isScriptFile(file)) return { refused: 'name' };
      if (file === script.file) return { script: await this.#stateOf(now, script) };
      const { scripts } = scriptsOf(now.saver.file);
      if (scripts.some((s) => s.id !== id && scriptKey(s.file) === scriptKey(file))) {
        return { refused: 'taken' };
      }
      // One that another program has just broken: the project keeps what it said by its name.
      if ('problem' in (await this.#stateOf(now, script))) return { refused: 'changed' };
      const { folder, modes } = await this.#scriptsFolder(now.saver.path);
      const done = await renameScript(folder, script.file, file, modes);
      if (done !== 'done') return { refused: done };
      const renamed = { ...script, file };
      (this.#current ?? now).saver.scriptRenamed(script.file, file);
      this.#changeScript(this.#current ?? now, renamed);
      return { script: await this.#stateOf(now, renamed) };
    });
  }

  enableScript(session: number, id: string, enabled: boolean): Promise<ScriptAnswer | null> {
    return this.#withScript(session, id, async (now, script) => {
      const changed = { ...script, enabled };
      this.#changeScript(now, changed);
      return { script: await this.#stateOf(now, changed) };
    });
  }

  /** The user has read `text`, which is what its file says: another program may have just changed it. */
  approveScript(session: number, id: string, text: string): Promise<ScriptAnswer | null> {
    return this.#withScript(session, id, async (now, script) => {
      const state = await this.#stateOf(now, script);
      if (!('text' in state) || state.text !== text) return { refused: 'changed' };
      await this.#deps.approved.add(id, text);
      return { script: { ...state, approved: true } };
    });
  }

  /** Off the list, and its file off the folder: one that is not a script that can be read stays. */
  removeScript(session: number, id: string): Promise<ScriptAnswer | null> {
    return this.#withScript(session, id, async (now, script) => {
      const state = await this.#stateOf(now, script);
      const text = 'text' in state ? state.text : null;
      if (text !== null) await removeScript(this.#deps.files.folderOf(now.saver.path), script.file);
      const { saver } = this.#current?.session === session ? this.#current : now;
      const index = scriptsOf(saver.file).scripts.findIndex((s) => s.id === id);
      this.#removed.set(id, { session, script, index, text, approved: 'text' in state && state.approved });
      for (const oldest of this.#removed.keys()) {
        if (this.#removed.size <= MAX_REMOVED) break;
        this.#removed.delete(oldest);
      }
      saver.change((f) => withScripts(f, scriptsOf(f).scripts.filter((s) => s.id !== id)));
      this.#unwritten.delete(id);
      return { script: state };
    });
  }

  /** Undoes `removeScript`: with another name if its own was taken meanwhile. */
  restoreScript(session: number, id: string): Promise<ScriptAnswer | null> {
    return this.#filed(async () => {
      const now = this.#current;
      const removed = this.#removed.get(id);
      if (now?.session !== session) return null;
      if (removed?.session !== session) return { refused: 'changed' };
      const { script, index, text, approved } = removed;
      if (text !== null) {
        const answer = await this.#addScript(session, script, text, approved, index);
        if (answer && 'script' in answer) this.#removed.delete(id);
        return answer;
      }
      const { scripts } = scriptsOf(now.saver.file);
      if (scripts.some((s) => scriptKey(s.file) === scriptKey(script.file))) return { refused: 'taken' };
      now.saver.change((f) => withScripts(f, scriptsOf(f).scripts.toSpliced(index, 0, script)));
      this.#removed.delete(id);
      return { script: await this.#stateOf(now, script) };
    });
  }

  /** The dialog, a drop, a recent file and the command line: an APK, or a project (RF-41). */
  async openPath(path: string): Promise<void> {
    this.#opens++;
    try {
      await this.#openFile(path);
    } finally {
      if (--this.#opens === 0) await this.#resend();
    }
  }

  async #openFile(path: string): Promise<void> {
    if (isProjectPath(path)) {
      await this.#openProject(path, ++this.#turn);
      return;
    }
    // A file that will be refused leaves the project as it is: nothing to ask about it.
    if ((await this.#deps.checkFile(path)).ok) {
      const turn = ++this.#turn;
      if (!(await this.settle('Open anyway')) || turn !== this.#turn) return;
      this.#pending = undefined;
    }
    await this.#deps.controller.open(path);
  }

  /** Opens the project on screen again (S3-07): the settings of now apply when an APK is opened. */
  async reopen(): Promise<void> {
    this.#opens++;
    try {
      await this.#reopen();
    } finally {
      if (--this.#opens === 0) await this.#resend();
    }
  }

  async #reopen(): Promise<void> {
    await this.#attaching;
    const { state } = this.#deps.controller;
    if (state.kind !== 'open') return;
    const turn = ++this.#turn;
    const same = (await sha256Of(state.path).catch(() => null)) === state.project.sha256;
    if (turn !== this.#turn) return;
    if (!same) {
      await this.#openWhatThereIs(state, turn);
      return;
    }
    if (!(await this.settle('Open anyway')) || turn !== this.#turn) return;
    const now = this.#current;
    if (!now) {
      // Its project file could not be loaded.
      this.#pending = undefined;
      await this.#deps.controller.open(state.path);
      return;
    }
    const { path, file, stamp, archive, blocked } = now.saver;
    const loaded = {
      path,
      file,
      stamp,
      archive,
      ...(blocked !== undefined && { blocked }),
      // It may not have been read yet.
      ...(now.notice !== undefined && { notice: now.notice.text }),
    };
    await this.#openAgain(now, loaded, now.saver);
  }

  /** "Restart engine" with a project on screen (S3-11): in place, unless its APK is another now. */
  async recover(): Promise<void> {
    await this.#attaching;
    const { controller } = this.#deps;
    const state = controller.state;
    if (state.kind !== 'open' || state.engine !== 'stopped') return;
    const now = this.#current;
    const turn = this.#turn;
    const same = await controller.recover(
      async () => {
        const check = await this.#deps.checkFile(state.path);
        return check.ok && (await sha256Of(state.path).catch(() => null)) === state.project.sha256;
      },
      async (request) => {
        const open = this.#current;
        if (!open) return;
        const { renames, unread } = renamesOf(open.saver.file);
        const left = unread + (await setAll(request, renames, open.jadx).catch(() => renames.length));
        // "Save as" may have taken another object meanwhile, for the same project.
        const current = this.#current;
        if (current?.session !== open.session) return;
        // The same ones as before were told already.
        if (left !== current.unapplied) current.unappliedId = ++this.#notices;
        current.unapplied = left;
        current.unsent = false;
        this.#emit();
      },
    );
    if (same || turn !== this.#turn || this.#current !== now) return;
    await this.#openWhatThereIs(state, ++this.#turn);
  }

  /** The APK of the open project is gone, or is another: what opening it says then (#28). */
  async #openWhatThereIs(state: OpenState, turn: number): Promise<void> {
    const now = this.#current;
    if (now && !this.#deps.files.isOwn(now.saver.path)) {
      await this.#openProject(now.saver.path, turn);
      return;
    }
    // Without a project file (it could not be loaded) there is still the APK.
    const { sha256, sizeBytes: size } = state.project;
    await this.#reopenOwn(now?.apk ?? { path: state.path, sha256, size }, turn);
  }

  /** The APK of a project of the profile, which is not where it was or is not what it was. */
  async #reopenOwn(apk: Apk, turn: number): Promise<void> {
    const { controller, dialogs } = this.#deps;
    let { path } = apk;
    if (await gone(path)) {
      const found = await dialogs.locate(path);
      if (found === null || turn !== this.#turn) return;
      path = found;
    }
    const check = await this.#deps.checkFile(path);
    if (!check.ok) {
      controller.refuse(check.name, check.message);
      return;
    }
    const sha256 = await sha256Of(path, () => turn !== this.#turn).catch(() => null);
    if (turn !== this.#turn) return;
    if (sha256 !== apk.sha256 && !(await dialogs.confirmChanged())) return;
    if (!(await this.settle('Open anyway')) || turn !== this.#turn) return;
    // Said yes to going on with another APK: the work goes too, unless that one has its own.
    this.#pending = undefined;
    const now = this.#current;
    if (now && sha256 !== null && sha256 !== apk.sha256) {
      const size = (await fs.stat(path)).size;
      const theirs = await this.#deps.files.load({ path, sha256, size }).catch(() => null);
      if (turn !== this.#turn) return;
      if (theirs?.stamp === null && !theirs.blocked) {
        await this.#openWithWork(now, path, theirs, turn);
        return;
      }
    }
    await controller.open(path);
  }

  /** Opens another version of the APK with the work of `now`, its scripts too. */
  async #openWithWork(now: Current, apkPath: string, theirs: Loaded, turn: number): Promise<void> {
    const { files, controller, dialogs } = this.#deps;
    let pending: Pending | undefined;
    let undo = () => Promise.resolve();
    try {
      await this.#filed(async () => {
        undo = await files.takeScripts(now.saver.path, theirs.path, scriptsOf(now.saver.file).scripts);
        if (turn !== this.#turn) return;
        // Here, where no script is added: the list is the one of what was copied.
        pending = { apkPath, loaded: { ...theirs, file: now.saver.file, unwritten: true } };
        this.#pending = pending;
      });
    } catch (e) {
      await dialogs.failed(writeReason(e));
      return;
    }
    if (pending) {
      await controller.open(apkPath);
      await this.#attaching;
      if (pending.used) return;
    }
    // It did not open: nothing of it stays, unless it is there by another way.
    await this.#filed(async () => {
      if (this.#pending === pending) this.#pending = undefined;
      const used = [this.#current?.saver.path, this.#pending?.loaded.path].includes(theirs.path);
      if (!used) await undo().catch(() => undefined);
    });
  }

  async #openProject(path: string, turn: number): Promise<void> {
    const { files, controller, dialogs } = this.#deps;
    // Before reading: it may be the project that is open.
    if (!(await this.settle('Open anyway')) || turn !== this.#turn) return;
    const name = basename(path);
    let opened = await files.open(path);
    if (turn !== this.#turn) return;
    if (!opened.ok) {
      controller.refuse(name, opened.message);
      return;
    }
    let { apkPath } = opened;
    if (await gone(apkPath)) {
      const found = await dialogs.locate(apkPath);
      if (found === null || turn !== this.#turn) return;
      apkPath = found;
    }
    const check = await this.#deps.checkFile(apkPath);
    if (!check.ok) {
      controller.refuse(name, check.message);
      return;
    }
    let sha256;
    try {
      sha256 = await sha256Of(apkPath, () => turn !== this.#turn);
    } catch {
      if (turn !== this.#turn) return;
      controller.refuse(name, `Cannot read ${check.name}.`);
      return;
    }
    let from: ProjectSaver | undefined;
    let changed: boolean;
    let expected: string;
    do {
      expected = opened.file.inputs[0].sha256;
      changed = sha256 !== expected;
      if (changed && !(await dialogs.confirmChanged())) return;
      // The project on screen may have changed while the APK was read, or the user answered. It may
      // be this one: what was read of it is old then.
      if (!(await this.settle('Open anyway')) || turn !== this.#turn) return;
      const own: ProjectSaver | undefined = this.#current?.saver;
      const before = own?.stamp;
      opened = await files.open(path);
      if (turn !== this.#turn) return;
      if (!opened.ok) {
        controller.refuse(name, opened.message);
        return;
      }
      const { stamp } = opened;
      // It goes on until the open is under way, unless someone else wrote there.
      from =
        own && resolve(own.path) === resolve(path) && (sameStamp(stamp, before) || sameStamp(stamp, own.stamp))
          ? own
          : undefined;
      // Now of another APK than the one it was of: that is asked about again.
    } while (opened.file.inputs[0].sha256 !== expected);
    const unwritten = changed || apkPath !== opened.apkPath;
    this.#pending = {
      apkPath,
      loaded: { path, file: opened.file, stamp: opened.stamp, archive: opened.archive, unwritten },
      ...(from && { from }),
    };
    await controller.open(apkPath, path);
  }

  /**
   * Saves what is not saved; whether it is safe to go on. A write that fails, or takes too long,
   * is asked about.
   */
  async settle(choice: GiveUp): Promise<boolean> {
    await this.#attaching;
    await this.#asking;
    const before = this.#current;
    if (!before) return true;
    // The window sends again all that is not written.
    this.#unwritten.clear();
    await this.#deps.collect();
    const now = this.#current;
    // Another file began to open meanwhile, and took it off the screen.
    if (!now) return true;
    this.#settling = true;
    try {
      if (!(await this.#inTime(this.#filing))) {
        // What is let go is only that: the project itself is still to be saved.
        if (!(await this.#deps.dialogs.giveUp('Writing its scripts took too long.', choice))) return false;
      }
      // What another program has just written, before anybody could tell.
      if (this.#current?.saver.archive) await this.#inTime(this.scriptsEdited());
      const unwritten = [...this.#unwritten.values()].join('\n');
      const asked = `${choice} ${String(this.#turn)} ${unwritten}`;
      if (unwritten && asked !== this.#letGo) {
        if (!(await this.#deps.dialogs.giveUp(unwritten, choice))) return false;
        this.#letGo = asked;
      }
      // A rename under way is part of what there is to save.
      const renamed = await this.#renamed();
      const saved = await this.#flushed(now, choice);
      if (!saved || renamed || !this.#renameNow) return saved;
      if (!(await this.#deps.dialogs.renameWaits(choice))) return false;
      this.#cancelNow();
      // It may have been done while the question was there.
      return now.saver.dirty ? await this.#flushed(now, choice) : true;
    } finally {
      this.#settling = false;
    }
  }

  /** Writes what there is to write, or asks what to do if it cannot. */
  async #flushed(now: Current, choice: GiveUp): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((done) => {
      timer = setTimeout(() => {
        done('late');
      }, this.#deps.flushTimeoutMs ?? FLUSH_TIMEOUT_MS);
    });
    const written = await Promise.race([now.saver.flush(), late]);
    clearTimeout(timer);
    if (written === true) return true;
    const { status, reason } = now.saver.state;
    if (status === 'conflict') {
      const answer = await this.#deps.dialogs.conflict();
      if (answer === 'keep') return await now.saver.overwrite();
      if (answer === 'reload') return await this.#reload(now);
      return false;
    }
    return await this.#deps.dialogs.giveUp(
      written === 'late' ? 'Writing it took too long.' : (reason ?? ''),
      choice,
    );
  }

  /** Ctrl+S: now; for the project in the profile, where the user says. */
  async save(): Promise<void> {
    await this.#attaching;
    const now = this.#current;
    if (!now) return;
    if (this.#deps.files.isOwn(now.saver.path)) await this.saveAs();
    else await this.retry();
  }

  /** "Try again". */
  async retry(): Promise<void> {
    const now = this.#current;
    if (!now) return;
    await this.#deps.collect();
    if (this.#current !== now) return;
    const { saver } = now;
    if (saver.blocked !== undefined) {
      const loaded = await this.#unpack(await this.#deps.files.load(now.apk));
      const missing = await scriptsNotice(this.#deps.files.placeOf(loaded.path), scriptsOf(loaded.file));
      await this.#renamed(); // one still waiting goes to the saver of then
      if (this.#current !== now) return;
      if (loaded.blocked !== undefined) {
        // Said again, as it may be for another reason.
        const { file, dirty } = saver;
        this.#current = {
          ...now,
          saver: this.#saverFor(now.apk, now.jadx, { ...loaded, file, unwritten: dirty }),
          notice: this.#tell(loaded.notice),
        };
        this.#emit();
        return;
      }
      // What could not be read, with what was opened meanwhile, for the window to take again.
      const joined = saver.dirty ? joinUi(loaded.file.ui, saver.file.ui) : loaded.file.ui;
      const { renames } = renamesOf(saver.file);
      const withMine = joinMarks(loaded.file, { notes: [], bookmarks: [], renames });
      const differs = !sameRenames(withMine, saver.file);
      const next = this.#saverFor(now.apk, now.jadx, loaded);
      const current: Current = {
        ...now,
        saver: next,
        session: ++this.#sessions,
        notice: this.#tell(loaded.notice),
        missing: this.#tell(missing),
        unsent: differs,
      };
      this.#current = current;
      next.update(joined);
      const { notes } = notesOf(saver.file);
      const { bookmarks } = bookmarksOf(saver.file);
      if (notes.length || bookmarks.length || renames.length) {
        next.change((file) => joinMarks(file, { notes, bookmarks, renames }));
      }
      this.#emit();
      // Names the engine does not have yet: the APK is opened again, with all of them. First they
      // go to disk: the open may be cancelled.
      if (this.#settling || !differs) return;
      if (!(await next.flush()) || this.#current !== current) return;
      const { path, file, stamp, archive } = next;
      const { notice } = loaded;
      await this.#openAgain(current, { path, file, stamp, archive, ...(notice && { notice }) }, next);
      return;
    }
    if (saver.state.status === 'conflict') await this.#askConflict();
    // Names that could not be written before go to the engine once they are.
    else if ((await saver.flush()) && !this.#settling && this.#opens === 0) await this.#resend();
  }

  async saveAs(): Promise<void> {
    await this.#attaching;
    const now = this.#current;
    if (!now) return;
    const { files, dialogs } = this.#deps;
    await this.#deps.collect();
    const stem = basename(now.apk.path, extname(now.apk.path));
    let proposed = files.isOwn(now.saver.path)
      ? join(dirname(now.apk.path), `${stem}${PROJECT_SUFFIX}`)
      : now.saver.archive
        ? now.saver.path
        : await files.freeName(now.saver.path);
    let path;
    for (;;) {
      const chosen = await dialogs.saveAs(proposed);
      if (chosen === null || this.#current !== now) return;
      path = isArchivePath(chosen)
        ? resolve(chosen)
        : `${resolve(chosen).replace(/(\.forja)?\.json$/i, '')}${PROJECT_SUFFIX}`;
      // The dialog asked about replacing the name the user typed, not this one: proposed whole,
      // it will.
      if (path !== resolve(chosen) && existsSync(path)) {
        proposed = path;
      } else if (files.isInside(path)) {
        await dialogs.failed('Choose a folder outside Forja’s own.');
      } else if (await isFolder(path)) {
        // The scripts of a project of before 1.0.0, most likely.
        await dialogs.failed(`There is a folder called ${basename(path)} there. Choose another name.`);
      } else break;
    }
    const writing = this.#filed(() => this.#moveTo(now, path));
    this.#asking = writing.finally(() => {
      this.#asking = undefined;
    });
    await writing;
  }

  /** "Import from jadx-gui…" (RF-45): its names and comments, where the user has none. */
  async importJadx(): Promise<void> {
    if (this.#importing) return;
    this.#importing = true;
    try {
      const failed = await this.#importJadx();
      if (failed !== null) await this.#deps.dialogs.importFailed(failed);
    } finally {
      this.#importing = false;
    }
  }

  /** Why nothing was imported; null if it was, or the user did not want it. */
  async #importJadx(): Promise<string | null> {
    await this.#attaching;
    const { controller, dialogs } = this.#deps;
    const session = this.#current?.session;
    const turn = this.#turn;
    /** Why it cannot go on: the engine, or another project. "Save as" keeps the session. */
    const over = () => {
      const { state } = controller;
      const now = this.#current;
      if (!now || turn !== this.#turn || state.kind !== 'open') return 'Another project was opened.';
      if (now.session !== session) return 'Your project was read again from its file. Import it again.';
      return state.engine === 'ready' ? null : 'The engine stopped.';
    };
    if (!this.#current) return 'There is no project open to import it into.';
    if (over() !== null) return over();
    if (this.#current.saver.blocked !== undefined) return 'Your project could not be saved first.';
    const { apk, jadx } = this.#current;

    const path = await dialogs.chooseJadx();
    if (path === null) return null;
    const read = await readText(path);
    if (read.kind === 'none') return 'The file is not there.';
    if (read.kind === 'unreadable') return `It cannot be read: ${read.why}.`;
    if (read.kind === 'tooLarge') return 'It is larger than 20 MB.';
    const parsed = read.kind === 'text' ? parseJadxProject(read.content) : { refused: 'damaged' };
    if ('refused' in parsed) {
      return parsed.refused === 'damaged' ? 'It is damaged.' : 'This is not a jadx-gui project.';
    }
    let checked;
    try {
      checked = await this.#checkJadx(parsed, jadx);
    } catch {
      return over() ?? 'The engine could not check its names.';
    }
    const plan = (file: ProjectFile) =>
      planImport(file, parsed, checked, { time: new Date().toISOString(), newId: randomUUID });
    // Told apart from the last look: the user may go on working while the question is there.
    if (over() !== null) return over();
    const question = importQuestion(plan(this.#current.saver.file), parsed, apk.path);
    if (!(await dialogs.confirmImport(question))) return null;

    // The names were checked against the APK as it was opened: another one there now is not it.
    const sha256 = await sha256Of(apk.path).catch(() => null);
    if (over() !== null) return over();
    if (sha256 === null) return 'The APK cannot be read any more.';
    if (sha256 !== apk.sha256) return 'The APK has changed since it was opened. Open it again first.';
    await this.#deps.collect();
    if (!(await this.#renamed())) {
      return 'A rename is still waiting for a class that is being decompiled. Try again when it is done.';
    }
    if (over() !== null) return over();
    const { saver } = this.#current;
    await saver.flush();
    // A conflict is asked about by itself: one question at a time.
    await this.#asking;
    if (over() !== null) return over();
    if (this.#current.saver !== saver || saver.dirty) return 'Your project could not be saved first.';
    // Planned again, on what is there now, and on disk before the APK opens again: it may not.
    const { added, names, notes } = plan(saver.file);
    if (names + notes === 0) return null;
    saver.change((file) => withImported(file, added));
    const current = this.#current;
    current.unsent = true;
    if (!(await saver.flush())) {
      saver.change((file) => withoutImported(file, added));
      current.unsent = false;
      return 'Your project could not be saved.';
    }
    const imported = `Imported ${importedText({ names, notes })}.`;
    if (over() === null) {
      const { path, file, stamp, archive } = saver;
      await this.#openAgain(this.#current, { path, file, stamp, archive, notice: imported }, saver);
      await this.#attaching;
    }
    // Still the old one, or none.
    const now = this.fileState.session;
    if (turn === this.#turn && (now === null || now === session)) {
      await dialogs.confirmImport({
        message: imported,
        detail: 'The APK could not be opened again. They will be there when you open it.',
        list: null,
        some: false,
      });
    }
    return null;
  }

  async #checkJadx({ renames, comments }: JadxProject, jadx: string): Promise<JadxChecked> {
    const { request } = this.#deps;
    const ids = [...new Set(comments.map((c) => c.node))];
    const names = renames.length
      ? (await request<RenamesCheckResult>(Methods.renamesCheck, { renames })).checked
      : [];
    const nodes = ids.length
      ? (await request<NodeDescribeResult>(Methods.nodeDescribe, { ids })).nodes
      : [];
    return { names, nodes: new Set(ids.filter((_, i) => nodes[i])), jadx };
  }

  /** `pieces`: the project was a JSON and a folder, and what to do with them once it is one file. */
  async #moveTo(now: Current, path: string, pieces?: 'trash' | 'keep'): Promise<void> {
    const { files, dialogs } = this.#deps;
    const old = now.saver;
    await old.stop();
    const file = this.#prepare(now.apk, now.jadx, path, old.file, true);
    const made = textOf(file);
    if ('problem' in made) {
      old.resume();
      await dialogs.failed(made.problem);
      return;
    }
    const { scripts } = scriptsOf(file);
    const before = now.missing && (await scriptsNotice(files.placeOf(old.path), scriptsOf(file)));
    let aside;
    let written;
    try {
      let archive = old.archive ?? Archive.empty;
      if (resolve(path) !== resolve(old.path)) {
        archive = await archive.taking(files.folderOf(old.path), scripts);
        await files.unpack(path, archive, scripts, null).catch((e: unknown) => {
          // Without scripts, their folder is no reason not to save.
          if (scripts.length > 0) throw e;
        });
      }
      // The folder of its scripts is called as the file is to be. Its JSON goes last: while it is
      // there, it is the project.
      if (pieces) {
        const beside = folderBeside(old.path);
        // Something else called so is of the user, and the file has another name.
        aside = await files.setAside(beside === resolve(path) ? [beside] : [], old.path);
      }
      written = await files.writeArchive(path, file, made.text, archive);
    } catch (e) {
      await aside?.undo().catch(() => undefined);
      old.resume();
      await dialogs.failed(writeReason(e));
      return;
    }
    const notices: string[] = [];
    try {
      const moved = files.isOwn(old.path) && old.blocked === undefined;
      // Another file for the same project: its APK opens this one only if it opened that one.
      if (!pieces || (await files.leadsTo(now.apk.sha256, old.path))) {
        await files.writeLink(now.apk.sha256, path, moved);
      }
      const left = moved ? await files.leaveScripts(old.path, path, scripts).catch(() => null) : null;
      if (left !== null) notices.push(`What else its scripts had beside them is now in ${left}.`);
    } catch {
      notices.push(`Saved. Opening the APK alone will not open ${basename(path)}: Forja could not note it.`);
    }
    if (aside && pieces) notices.push(...(await this.#leavePieces(old.path, path, aside.end, pieces)));
    // The same as before, already closed or not, of the folder it has now.
    // One that was there as it opened, and could not be copied, is news.
    const text = await scriptsNotice(files.placeOf(path), scriptsOf(file));
    const same = now.missing && before === now.missing.text;
    const missing = text !== undefined && same ? { id: now.missing.id, text } : this.#tell(text);
    if (this.#current !== now) return;
    const saver = this.#saverFor(now.apk, now.jadx, { path, file, ...written });
    this.#current = { ...now, saver, notice: this.#tell(notices.join(' ') || undefined), missing };
    // What changed while it was being written.
    saver.change((f) => ({
      ...f,
      ui: mergeUi(f.ui, old.file.ui),
      renames: old.file.renames,
      notes: old.file.notes,
      bookmarks: old.file.bookmarks,
    }));
    this.#deps.remember({
      path,
      name: basename(path),
      sizeBytes: now.apk.size,
      classCount: now.classCount,
      openedAt: Date.now(),
    });
    this.#emit();
  }

  /** The JSON and the folder that are one file now. What is not in it is never thrown away. */
  async #leavePieces(json: string, path: string, end: string, what: 'trash' | 'keep'): Promise<string[]> {
    const { files, trash, forget } = this.#deps;
    const folder = folderBeside(json) + end;
    try {
      await fs.rename(json, json + end);
      forget(json);
    } catch {
      return [`${basename(json)} could not be put aside: ${basename(path)} is your project now.`];
    }
    if (what === 'keep') return [];
    try {
      await trash(json + end);
      if (!existsSync(folder)) return [];
      if (await isAllCopied(folder, files.folderOf(path))) await trash(folder);
      else return [`${basename(folder)} has more than the scripts of the project: it is still there.`];
    } catch {
      return [`The old files could not go to the trash: they are beside your project, ending in ${end}.`];
    }
    return [];
  }

  /** A project of two pieces, as those of before 1.0.0: whether to make it one file. */
  #offerOneFile(now: Current): void {
    const { path, archive, blocked } = now.saver;
    const { files, dialogs } = this.#deps;
    if (archive || blocked !== undefined || files.isOwn(path) || this.#asking || this.#inPieces.has(path)) return;
    this.#inPieces.add(path);
    this.#asking = (async () => {
      // Its folder is called as the file, and makes way for it.
      const plain = folderBeside(path);
      const to = (await isFolder(plain)) ? plain : await files.freeName(path);
      const answer = await dialogs.oneFile({ old: basename(path), now: basename(to) });
      if (answer === 'later' || this.#current !== now) return;
      await this.#deps.collect();
      // Changed outside meanwhile: that is asked about, and this another day.
      if (await now.saver.isChangedOutside()) return;
      await this.#filed(async () => {
        if (this.#current === now) await this.#moveTo(now, to, answer);
      });
    })().finally(() => {
      this.#asking = undefined;
      if (this.#current === now && now.saver.state.status === 'conflict' && !this.#settling) void this.#askConflict();
    });
  }

  #onState(state: ProjectState): void {
    if (state.kind === 'open') {
      if (this.#isOpen) return;
      this.#isOpen = true;
      this.#attaching = this.#attach(state);
      return;
    }
    this.#isOpen = false;
    this.#generation++;
    if (state.kind === 'opening') this.#detach();
    else {
      this.#pending = undefined;
      // The engine stopped: what there is goes to disk, and stays here if it cannot.
      void this.#current?.saver.flush();
    }
  }

  #detach(): void {
    if (!this.#current) return;
    const { saver } = this.#current;
    // What came after it was settled.
    const ended = saver.flush().then(() => saver.stop());
    if (this.#pending?.from === saver) this.#pending.ended = ended;
    this.#current = undefined;
    this.#emit();
  }

  async #attach(state: OpenState): Promise<void> {
    this.#detach();
    const apk = { path: state.path, sha256: state.project.sha256, size: state.project.sizeBytes };
    const generation = this.#generation;
    const pending = this.#pending;
    this.#pending = undefined;
    await this.#pruned;
    let loaded;
    try {
      if (pending?.apkPath === state.path) {
        const { from } = pending;
        await pending.ended;
        loaded = from
          ? { ...pending.loaded, file: from.file, stamp: from.stamp, archive: from.archive, unwritten: from.dirty || pending.loaded.unwritten === true }
          : pending.loaded;
        // Its scripts are where they were, with what may not be in the file yet.
        if (!from) loaded = await this.#unpack(loaded);
      } else {
        loaded = await this.#unpack(await this.#deps.files.load(apk));
      }
    } catch {
      // Without a project file the APK is still usable; nothing to show for it.
      return;
    }
    if (generation !== this.#generation) return;
    // Before the window has anything to show: it waits for this.
    const jadx = state.project.jadxVersion;
    // Entries that are not a rename count as not applied too: the file keeps them all.
    const { renames, unread } = renamesOf(loaded.file);
    let left;
    try {
      left = unread + (await setAll(this.#deps.request, renames, jadx));
    } catch {
      // The project opens all the same, with its names still in the file.
      left = unread + renames.length;
    }
    if (generation !== this.#generation) return;
    const missing = await scriptsNotice(this.#deps.files.placeOf(loaded.path), scriptsOf(loaded.file));
    if (generation !== this.#generation) return;
    const saver = this.#saverFor(apk, jadx, loaded);
    if (pending) pending.used = true;
    this.#current = {
      saver,
      apk,
      jadx,
      classCount: state.project.classCount,
      session: ++this.#sessions,
      notice: this.#tell(loaded.notice),
      missing: this.#tell(missing),
      unapplied: left,
      unappliedId: ++this.#notices,
    };
    this.#emit();
    // What another program wrote in them as Forja closed, or was cut.
    await this.#look(this.#current);
    if (generation === this.#generation && this.#current.saver === saver) this.#offerOneFile(this.#current);
  }

  /** The scripts of a project in one file, to where they can be used. Without them it opens all the same. */
  async #unpack(loaded: Loaded): Promise<Loaded> {
    const { path, file, stamp, archive } = loaded;
    if (!archive) return loaded;
    const { scripts } = scriptsOf(file);
    const found = await this.#deps.files.unpack(path, archive, scripts, stamp).catch((): string[] => []);
    // Forja ended before they were in the file: no other place says that they are there.
    const added = found.slice(0, Math.max(0, MAX_SCRIPTS - scripts.length));
    if (added.length === 0 || loaded.blocked !== undefined) return loaded;
    const createdAt = new Date().toISOString();
    const news = added.map((name) => ({ id: randomUUID(), file: name, enabled: false, createdAt }));
    const notice = `Not saved the last time, and back in the project, turned off: ${named(added)}.`;
    return {
      ...loaded,
      file: withScripts(file, [...scripts, ...news]),
      unwritten: true,
      notice: loaded.notice === undefined ? notice : `${loaded.notice} ${notice}`,
    };
  }

  /** `anew`: written to a new place, where the path is worked out again. */
  #prepare(apk: Apk, jadx: string, path: string, file: ProjectFile, anew = false): ProjectFile {
    const [input, ...others] = file.inputs;
    let written = apk.path;
    if (!this.#deps.files.isOwn(path)) {
      // The path the file has stays while it leads to this APK, or to a copy of it elsewhere.
      const kept =
        !anew && input.sha256 === apk.sha256 && existsSync(resolve(dirname(path), input.path));
      written = kept ? input.path : inputPathFor(path, apk.path);
    }
    return {
      ...file,
      createdWith: { ...file.createdWith, ...this.#deps.versions, jadx },
      inputs: [{ ...input, path: written, sha256: apk.sha256, size: apk.size }, ...others],
    };
  }

  #saverFor(apk: Apk, jadx: string, loaded: Loaded): ProjectSaver {
    const own = this.#deps.files.isOwn(loaded.path);
    const saver: ProjectSaver = new ProjectSaver({
      path: loaded.path,
      file: loaded.file,
      stamp: loaded.stamp,
      blocked: loaded.blocked,
      unwritten: loaded.unwritten,
      newMode: own ? 0o600 : 0o666,
      prepare: (file) => this.#prepare(apk, jadx, loaded.path, file),
      archive: loaded.archive,
      writeArchive: (file, text, archive) => this.#deps.files.writeArchive(loaded.path, file, text, archive),
      write: async (path, text, options) => {
        if (own) await fs.mkdir(this.#deps.files.dir, { recursive: true, mode: 0o700 });
        return writeAtomic(path, text, options);
      },
      onState: (state: SaverState) => {
        if (this.#current?.saver !== saver) return;
        this.#emit();
        if (state.status === 'conflict' && !this.#settling) void this.#askConflict();
      },
    });
    return saver;
  }

  #askConflict(): Promise<unknown> {
    this.#asking ??= (async () => {
      const now = this.#current;
      if (!now) return;
      const answer = await this.#deps.dialogs.conflict();
      if (this.#current !== now) return;
      if (answer === 'keep') await now.saver.overwrite();
      else if (answer === 'reload') await this.#reload(now);
    })().finally(() => {
      this.#asking = undefined;
    });
    return this.#asking;
  }

  /** "Reload it": the file's work in place of ours. False if the file cannot be used. */
  async #reload(now: Current): Promise<boolean> {
    const { files, dialogs } = this.#deps;
    const opened = await files.open(now.saver.path);
    if (!opened.ok) {
      await dialogs.failed(opened.message);
      return false;
    }
    const changed = opened.file.inputs[0].sha256 !== now.apk.sha256;
    if (changed && !(await dialogs.confirmChanged())) return false;
    // Of the work the user leaves for the file's.
    if (!(await this.#renamed())) this.#cancelNow();
    await this.#renaming;
    if (this.#current !== now) return false;
    let loaded: Loaded = {
      path: now.saver.path,
      file: opened.file,
      stamp: opened.stamp,
      archive: opened.archive,
      unwritten: changed,
    };
    // The engine only takes a whole set of names into a project it has just opened.
    const differs = !sameRenames(opened.file, now.saver.file);
    if (!this.#settling && differs) {
      await this.#openAgain(now, loaded);
      return true;
    }
    await now.saver.stop();
    await this.#filed(async () => {
      loaded = await this.#unpack(loaded);
    });
    const missing = await scriptsNotice(this.#deps.files.placeOf(loaded.path), scriptsOf(loaded.file));
    if (this.#current !== now) return false;
    const saver = this.#saverFor(now.apk, now.jadx, loaded);
    // A new session: the window takes the work again, and what it had on the way is dropped.
    this.#current = {
      ...now,
      saver,
      session: ++this.#sessions,
      notice: this.#tell(loaded.notice),
      missing: this.#tell(missing),
      unsent: differs,
    };
    this.#emit();
    return true;
  }

  /**
   * Opens the APK of the open project again, to show `loaded`. The old saver goes on until the
   * open is under way: it may be refused.
   */
  async #openAgain(now: Current, loaded: Loaded, from?: ProjectSaver): Promise<void> {
    this.#pending = { apkPath: now.apk.path, loaded, ...(from && { from }) };
    const own = this.#deps.files.isOwn(loaded.path);
    await this.#deps.controller.open(now.apk.path, own ? undefined : loaded.path);
  }

  /**
   * Names taken while settling are for the project that was about to come. If it did not, the APK
   * is opened again to take them.
   */
  async #resend(): Promise<void> {
    const now = this.#current;
    const state = this.#deps.controller.state;
    // A stopped engine takes them from the file when it is restarted.
    if (!now?.unsent || state.kind !== 'open' || state.engine !== 'ready') return;
    const { saver } = now;
    await this.#deps.collect();
    if (!(await saver.flush()) || this.#current !== now) return;
    now.unsent = false;
    await this.#openAgain(now, { path: saver.path, file: saver.file, stamp: saver.stamp, archive: saver.archive }, saver);
  }

  #tell(text: string | undefined): Notice | undefined {
    return text === undefined ? undefined : { id: ++this.#notices, text };
  }

  #emit(): void {
    this.#deps.onFileState(this.fileState);
  }
}

/** `project:work-changed`: the session and the work. */
export function parseWorkArgs(args: readonly unknown[]): [number, UiWork] {
  const [session, value] = args;
  const ui = args.length === 2 ? parseUiWork(value) : null;
  if (typeof session !== 'number' || !Number.isSafeInteger(session) || !ui) {
    throw new Error('Expected a session and its work');
  }
  return [session, ui];
}

/** `project:marks-changed`: the session and what changed. */
export function parseMarksArgs(args: readonly unknown[]): [number, MarkChange] {
  const [session, value] = args;
  const change = args.length === 2 ? parseMarkChange(value) : null;
  if (typeof session !== 'number' || !Number.isSafeInteger(session) || !change) {
    throw new Error('Expected a session and a change of its notes or bookmarks');
  }
  return [session, change];
}

const isSession = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 10_000;
/** Longer than any script or name: `ProjectWork` says what is wrong with those. */
const isShort = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 4 * MAX_SCRIPT_BYTES;

function refuseScript(): never {
  throw new Error('Expected a session and a script');
}

/** `scripts:list`. */
export function parseScriptsArgs(args: readonly unknown[]): [number] {
  const [session] = args;
  return args.length === 1 && isSession(session) ? [session] : refuseScript();
}

/** `scripts:remove` and `scripts:restore`: the script. */
export function parseScriptArgs(args: readonly unknown[]): [number, string] {
  const [session, id] = args;
  return args.length === 2 && isSession(session) && isId(id) ? [session, id] : refuseScript();
}

/** `scripts:add`, a name and a text; `scripts:rename` and `scripts:approve`, a script and a text. */
export function parseScriptTextArgs(args: readonly unknown[]): [number, string, string] {
  const [session, id, text] = args;
  if (args.length !== 3 || !isSession(session) || !isId(id) || !isShort(text)) return refuseScript();
  return [session, id, text];
}

/** `scripts:enable`. */
export function parseEnableArgs(args: readonly unknown[]): [number, string, boolean] {
  const [session, id, enabled] = args;
  if (args.length !== 3 || !isSession(session) || !isId(id) || typeof enabled !== 'boolean') {
    return refuseScript();
  }
  return [session, id, enabled];
}

/** `scripts:write`: the text, and what the file was; null if it is not there. */
export function parseWriteScriptArgs(
  args: readonly unknown[],
): [number, string, string, ScriptStamp | null] {
  const [session, id, text, stamp] = args;
  // Of any length: `writeScript` refuses it and remembers it, or it would be lost without a question.
  if (args.length !== 4 || !isSession(session) || !isId(id) || typeof text !== 'string') {
    return refuseScript();
  }
  if (stamp === null) return [session, id, text, null];
  if (typeof stamp !== 'object' || !('mtimeMs' in stamp) || !('size' in stamp)) return refuseScript();
  const { mtimeMs, size } = stamp;
  if (typeof mtimeMs !== 'number' || typeof size !== 'number') return refuseScript();
  return [session, id, text, { mtimeMs, size }];
}

/** `project:collected`: the same, or nothing when the window has no work. */
export function parseCollectedArgs(args: readonly unknown[]): [[number, UiWork] | null] {
  if (args.length === 1 && args[0] === null) return [null];
  return [parseWorkArgs(args)];
}
