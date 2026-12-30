// Recently opened files (RF-06), kept in the app's profile on this machine only.
import { constants } from 'node:fs';
import { access, mkdir, open } from 'node:fs/promises';
import { dirname, isAbsolute, join, sep } from 'node:path';
import type { RecentFile } from '@shared/project';
import { writeAtomic } from './atomic-write';

export const MAX_RECENTS = 10;
export const RECENTS_FILE = 'recent-files.json';
/** Ten of the longest paths are far less. */
const MAX_RECENTS_BYTES = 1024 * 1024;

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

/** Without waiting: a pipe in its place would hold every open. */
async function readRecents(path: string): Promise<string> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_RECENTS_BYTES) return '';
    const { buffer, bytesRead } = await file.read(Buffer.alloc(info.size), 0, info.size, 0);
    return buffer.toString('utf8', 0, bytesRead);
  } finally {
    await file.close();
  }
}

/**
 * Reads and writes the list in `dir` (the app's profile); writes are atomic. Every operation
 * waits for the previous one, so a read never overwrites a change made meanwhile.
 */
export class RecentFiles {
  readonly #file: string;
  readonly #home: string;
  #list: RecentEntry[] | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(dir: string, home: string) {
    this.#file = join(dir, RECENTS_FILE);
    this.#home = home;
  }

  /** Runs `op` on the current list after every operation queued before it. */
  #run<T>(op: (list: RecentEntry[]) => Promise<T>): Promise<T> {
    const result = this.#queue.then(async () => {
      if (!this.#list) {
        try {
          this.#list = parseRecents(await readRecents(this.#file));
        } catch {
          this.#list = [];
        }
      }
      return op(this.#list);
    });
    this.#queue = result.catch(() => undefined);
    return result;
  }

  list(): Promise<RecentFile[]> {
    return this.#run((entries) =>
      Promise.all(
        entries.map(async (e) => ({
          ...e,
          folder: displayFolder(e.path, this.#home),
          missing: await access(e.path).then(
            () => false,
            () => true,
          ),
        })),
      ),
    );
  }

  has(path: string): Promise<boolean> {
    return this.#run((entries) => Promise.resolve(entries.some((e) => e.path === path)));
  }

  add(entry: RecentEntry): Promise<void> {
    return this.#run((entries) => this.#save(withRecent(entries, entry)));
  }

  remove(path: string): Promise<void> {
    return this.#run((entries) => this.#save(withoutRecent(entries, path)));
  }

  /** Keeps `list` and writes it whole or not at all. */
  async #save(list: RecentEntry[]): Promise<void> {
    this.#list = list;
    try {
      await mkdir(dirname(this.#file), { recursive: true });
      await writeAtomic(this.#file, serializeRecents(list), { newMode: 0o600 });
    } catch {
      // Not remembered on disk this time; opening files keeps working.
    }
  }
}
