// Recently opened files (RF-06), kept in the app's profile on this machine only.
import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, sep } from 'node:path';
import type { RecentFile } from '@shared/project';

export const MAX_RECENTS = 10;
export const RECENTS_FILE = 'recent-files.json';

/** What is stored for each file; `folder` and `missing` are worked out when listed. */
export type RecentEntry = Omit<RecentFile, 'folder' | 'missing'>;

/** `entry` first, without an older entry for the same path, at most `MAX_RECENTS`. */
export function withRecent(list: readonly RecentEntry[], entry: RecentEntry): RecentEntry[] {
  return [entry, ...list.filter((e) => e.path !== entry.path)].slice(0, MAX_RECENTS);
}

export function withoutRecent(list: readonly RecentEntry[], path: string): RecentEntry[] {
  return list.filter((e) => e.path !== path);
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** The stored list, keeping only well-formed entries; anything else gives an empty list. */
export function parseRecents(raw: string): RecentEntry[] {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof value !== 'object' || value === null || !('files' in value)) return [];
  const { files } = value;
  if (!Array.isArray(files)) return [];
  const entries: RecentEntry[] = [];
  for (const f of files as unknown[]) {
    if (typeof f !== 'object' || f === null) continue;
    const e = f as Record<string, unknown>;
    const { path, name, sizeBytes, classCount, openedAt } = e;
    if (typeof path !== 'string' || !isAbsolute(path) || typeof name !== 'string') continue;
    if (!isCount(sizeBytes) || !isCount(classCount) || !isCount(openedAt)) continue;
    if (entries.some((x) => x.path === path)) continue;
    entries.push({ path, name, sizeBytes, classCount, openedAt });
  }
  return entries.slice(0, MAX_RECENTS);
}

export function serializeRecents(list: readonly RecentEntry[]): string {
  return `${JSON.stringify({ version: 1, files: list }, null, 2)}\n`;
}

/** The folder of `path` for display: the home folder becomes `~`. */
export function displayFolder(path: string, home: string): string {
  const folder = dirname(path);
  if (home && (folder === home || folder.startsWith(home + sep))) {
    return `~${folder.slice(home.length)}`;
  }
  return folder;
}

/** Reads and writes the list in `dir` (the app's profile); writes are atomic. */
export class RecentFiles {
  readonly #file: string;
  readonly #home: string;
  #list: RecentEntry[] | undefined;
  #writing: Promise<void> = Promise.resolve();

  constructor(dir: string, home: string) {
    this.#file = join(dir, RECENTS_FILE);
    this.#home = home;
  }

  async #load(): Promise<RecentEntry[]> {
    if (!this.#list) {
      try {
        this.#list = parseRecents(await readFile(this.#file, 'utf8'));
      } catch {
        this.#list = [];
      }
    }
    return this.#list;
  }

  async list(): Promise<RecentFile[]> {
    const entries = await this.#load();
    return Promise.all(
      entries.map(async (e) => ({
        ...e,
        folder: displayFolder(e.path, this.#home),
        missing: await access(e.path).then(
          () => false,
          () => true,
        ),
      })),
    );
  }

  async has(path: string): Promise<boolean> {
    return (await this.#load()).some((e) => e.path === path);
  }

  async add(entry: RecentEntry): Promise<void> {
    this.#list = withRecent(await this.#load(), entry);
    await this.#save();
  }

  async remove(path: string): Promise<void> {
    this.#list = withoutRecent(await this.#load(), path);
    await this.#save();
  }

  #save(): Promise<void> {
    const content = serializeRecents(this.#list ?? []);
    // One write at a time, each through a temporary file and a rename.
    this.#writing = this.#writing.then(async () => {
      const tmp = `${this.#file}.${randomUUID()}.tmp`;
      try {
        await mkdir(dirname(this.#file), { recursive: true });
        await writeFile(tmp, content, { mode: 0o600 });
        await rename(tmp, this.#file);
      } catch {
        // Not remembered this time; opening files keeps working.
      }
    });
    return this.#writing;
  }
}
