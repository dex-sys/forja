// The open project's file (S3-02): what changes is written a while later, one write at a time,
// and never over what someone else wrote there.
import * as fs from 'node:fs/promises';
import {
  MAX_PROJECT_BYTES,
  mergeUi,
  orderedUi,
  serializeProject,
  tooMuch,
  type ProjectFile,
  type UiWork,
} from '@shared/project-file';
import type { Archive } from './archive';
import { stampOf, writeAtomic, writeReason, type Stamp } from './atomic-write';

export const SAVE_DELAY_MS = 2000;
/** With changes that do not stop, how long the first of them waits at most. */
export const SAVE_MAX_DELAY_MS = 10_000;

export type SaveStatus = 'saved' | 'pending' | 'saving' | 'failed' | 'conflict';

export interface SaverState {
  readonly status: SaveStatus;
  readonly reason?: string;
}

export const CHANGED_OUTSIDE = 'The project file was changed outside Forja.';

export interface SaverOptions {
  readonly path: string;
  /** What is there, or would be. */
  readonly file: ProjectFile;
  /** Of `path` when it was read or written; null if nothing was there. */
  readonly stamp: Stamp | null;
  /** Who may read it, if it is new. */
  readonly newMode: number;
  /** Puts in what is not the user's: the APK's path, hash and size, and who wrote it. */
  readonly prepare: (file: ProjectFile) => ProjectFile;
  readonly onState: (state: SaverState) => void;
  /** Why nothing may be written there. */
  readonly blocked?: string | undefined;
  /** What `prepare` puts in is news to the file: it is written with no other change. */
  readonly unwritten?: boolean | undefined;
  /** What the file has besides its JSON; none if the JSON is all of it. */
  readonly archive?: Archive | undefined;
  /** Writes one that has an `archive`, with `text` for its JSON. */
  readonly writeArchive?: (file: ProjectFile, text: string, archive: Archive) => Promise<Written>;
  readonly write?: typeof writeAtomic;
  readonly now?: () => number;
}

export interface Written {
  readonly stamp: Stamp;
  /** What it has now besides its JSON. */
  readonly archive: Archive;
}

/** The part the user made: a file is written only when this changes. */
function workOf(file: ProjectFile): string {
  return JSON.stringify([orderedUi(file.ui), file.renames, file.notes, file.bookmarks, file.frida]);
}

/** `file` as it is written, or why it is not: Forja would not open it again. */
export function textOf(file: ProjectFile): { readonly text: string } | { readonly problem: string } {
  const problem = tooMuch(file);
  if (problem !== null) return { problem };
  const text = serializeProject(file);
  return Buffer.byteLength(text) > MAX_PROJECT_BYTES
    ? { problem: 'It would be larger than 20 MB.' }
    : { text };
}

export class ProjectSaver {
  readonly path: string;
  readonly blocked: string | undefined;
  #file: ProjectFile;
  #stamp: Stamp | null;
  #written: string;
  #archive: Archive | undefined;
  /** The scripts renamed since the write under way began. */
  #renamed: (readonly [from: string, to: string])[] | undefined;
  /** Counts the changes of its scripts, which are not in the JSON. */
  #scripts = 0;
  #state: SaverState = { status: 'saved' };
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** When the first change not yet written arrived. */
  #since: number | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  #stopped = false;
  readonly #options: SaverOptions;

  constructor(options: SaverOptions) {
    this.#options = options;
    this.path = options.path;
    this.blocked = options.blocked;
    this.#file = options.file;
    this.#stamp = options.stamp;
    this.#archive = options.archive;
    this.#written = this.#work(options.file);
    if (options.unwritten) this.#written = '';
    if (options.blocked !== undefined) this.#state = { status: 'failed', reason: options.blocked };
    else if (options.unwritten) {
      this.#state = { status: 'pending' };
      this.#schedule();
    }
  }

  get state(): SaverState {
    return this.#state;
  }

  get file(): ProjectFile {
    return this.#file;
  }

  /** The file on disk as this one last read or wrote it. */
  get stamp(): Stamp | null {
    return this.#stamp;
  }

  get archive(): Archive | undefined {
    return this.#archive;
  }

  /** Something here is not on disk. */
  get dirty(): boolean {
    return this.#work(this.#file) !== this.#written;
  }

  #work(file: ProjectFile): string {
    return `${String(this.#scripts)} ${workOf(file)}`;
  }

  scriptRenamed(from: string, to: string): void {
    this.#archive = this.#archive?.renamed(from, to);
    this.#renamed?.push([from, to]);
  }

  /** Whether another program changed the file, though there is nothing to write: a conflict, then. */
  async isChangedOutside(): Promise<boolean> {
    await this.idle();
    const there = await this.#onDisk();
    if (there && (there.mtimeMs !== this.#stamp?.mtimeMs || there.size !== this.#stamp.size)) {
      this.#clear();
      this.#set({ status: 'conflict', reason: CHANGED_OUTSIDE });
    }
    return this.#state.status === 'conflict';
  }

  /** What a script says changed: nothing to do if they are not in the file. */
  scriptsChanged(): void {
    if (!this.#archive) return;
    this.#scripts++;
    this.change((file) => file);
  }

  update(ui: UiWork): void {
    this.change((file) => ({ ...file, ui: mergeUi(file.ui, ui) }));
  }

  /** Any change of the user's work. */
  change(edit: (file: ProjectFile) => ProjectFile): void {
    this.#file = edit(this.#file);
    if (this.blocked !== undefined) return;
    const { status } = this.#state;
    if (!this.dirty) {
      this.#clear();
      if (status === 'pending') this.#set({ status: 'saved' });
      return;
    }
    if (status === 'conflict') return;
    // A failure stays said until a write succeeds.
    if (status === 'saved') this.#set({ status: 'pending' });
    this.#schedule();
  }

  /** Writes now what is not written; whether everything is on disk. */
  async flush(): Promise<boolean> {
    this.#clear();
    if (this.#state.status !== 'conflict') {
      await this.#write();
      // Changed during the write, as by a rename that ended then: that too.
      if (this.#state.status === 'pending' && !this.#stopped) {
        this.#clear();
        await this.#write();
      }
    } else await this.idle();
    return !this.dirty;
  }

  /** "Keep mine": writes over what was changed outside. */
  async overwrite(): Promise<boolean> {
    await this.idle();
    this.#stamp = await this.#onDisk();
    this.#set({ status: 'pending' });
    // Their file is not ours, whatever ours changed.
    this.#written = '';
    return this.flush();
  }

  /** No more writes; resolves once one under way has ended. */
  async stop(): Promise<void> {
    this.#stopped = true;
    this.#clear();
    await this.idle();
  }

  resume(): void {
    this.#stopped = false;
    if (this.dirty && this.blocked === undefined) this.#schedule();
  }

  idle(): Promise<unknown> {
    return this.#queue;
  }

  #schedule(): void {
    if (this.#stopped) return;
    const now = (this.#options.now ?? Date.now)();
    this.#since ??= now;
    const wait = Math.max(0, Math.min(SAVE_DELAY_MS, this.#since + SAVE_MAX_DELAY_MS - now));
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#clear();
      void this.#write();
    }, wait);
  }

  #clear(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#since = undefined;
  }

  #write(): Promise<void> {
    const run = this.#queue.then(() => this.#writeNow());
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #onDisk(): Promise<Stamp | null> {
    try {
      return stampOf(await fs.stat(this.path));
    } catch {
      return null;
    }
  }

  async #writeNow(): Promise<void> {
    if (this.#stopped || this.blocked !== undefined || !this.dirty) return;
    try {
      // Gone is not changed: there is nothing there to write over.
      const there = await this.#onDisk();
      const expected = this.#stamp;
      if (there && (there.mtimeMs !== expected?.mtimeMs || there.size !== expected.size)) {
        this.#clear();
        this.#set({ status: 'conflict', reason: CHANGED_OUTSIDE });
        return;
      }
      // A failure stays said until a write succeeds: it does not blink as it is tried again.
      if (this.#state.status !== 'failed') this.#set({ status: 'saving' });
      const file = this.#options.prepare(this.#file);
      // Before they are read: one that changes meanwhile is written next.
      const work = this.#work(file);
      const made = textOf(file);
      if ('problem' in made) {
        this.#set({ status: 'failed', reason: made.problem });
        return;
      }
      const { write = writeAtomic, writeArchive, newMode } = this.#options;
      if (this.#archive && writeArchive) {
        this.#renamed = [];
        const written = await writeArchive(file, made.text, this.#archive);
        this.#stamp = written.stamp;
        // It began with the names of before.
        this.#archive = this.#renamed.reduce((all, [from, to]) => all.renamed(from, to), written.archive);
      } else this.#stamp = await write(this.path, made.text, { newMode });
      this.#written = work;
      if (this.#work(this.#file) !== work) {
        this.#set({ status: 'pending' });
        this.#schedule();
      } else this.#set({ status: 'saved' });
    } catch (e) {
      this.#set({ status: 'failed', reason: writeReason(e) });
    } finally {
      this.#renamed = undefined;
    }
  }

  #set(state: SaverState): void {
    const last = this.#state;
    this.#state = state;
    if (last.status !== state.status || last.reason !== state.reason) this.#options.onState(state);
  }
}
