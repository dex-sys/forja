// The code the engine keeps on disk to search it again (S3-08, RNF-05): how much there is, clearing
// it, and dropping the oldest when it is too much. The engine writes `<folder>/<sha256>/search-text`
// (TextStore.java); nothing else in that folder is counted or touched, and no link is followed.
import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

const FILE = 'search-text';
const APK = /^[0-9a-f]{64}$/;
/**
 * For all the APKs together: some eleven the size of Element. Looked at as an APK opens, so what it
 * adds may go over until the next one.
 */
export const MAX_SEARCHED_BYTES = 512 * 1024 * 1024;

/** Forja's folder in the user's cache, as the XDG specification says: a relative one is ignored. */
export function searchedFolder(env: NodeJS.ProcessEnv, home: string): string {
  const base = env.XDG_CACHE_HOME;
  return join(base && isAbsolute(base) ? base : join(home, '.cache'), 'forja');
}

interface Kept {
  readonly sha256: string;
  readonly bytes: number;
  readonly usedAt: number;
}

export class SearchedCode {
  constructor(
    readonly folder: string,
    private readonly max = MAX_SEARCHED_BYTES,
  ) {}

  async #list(): Promise<Kept[]> {
    const names = await readdir(this.folder).catch(() => []);
    const found = await Promise.all(
      names.filter((name) => APK.test(name)).map(async (sha256): Promise<Kept | null> => {
        try {
          if (!(await lstat(join(this.folder, sha256))).isDirectory()) return null;
          const file = await lstat(join(this.folder, sha256, FILE));
          return file.isFile() ? { sha256, bytes: file.size, usedAt: file.mtimeMs } : null;
        } catch {
          return null;
        }
      }),
    );
    return found.filter((kept) => kept !== null);
  }

  async bytes(): Promise<number> {
    return (await this.#list()).reduce((sum, kept) => sum + kept.bytes, 0);
  }

  /**
   * Deletes all of it. An engine that has one open goes on with a file that is no longer in any
   * folder, and whose space is freed as the APK closes. Rejects at the end if something
   * could not be deleted.
   */
  async clear(): Promise<void> {
    let failure: Error | undefined;
    for (const kept of await this.#list()) {
      await this.#drop(kept).catch((e: unknown) => {
        failure ??= e as Error;
      });
    }
    if (failure) throw failure;
  }

  /** Deletes those used longest ago while there is too much, but not `keep`. Never rejects. */
  async trim(keep: string): Promise<void> {
    const all = (await this.#list()).sort((a, b) => a.usedAt - b.usedAt);
    let total = all.reduce((sum, kept) => sum + kept.bytes, 0);
    for (const kept of all) {
      if (total <= this.max) return;
      if (kept.sha256 === keep) continue;
      await this.#drop(kept).then(
        () => (total -= kept.bytes),
        () => undefined,
      );
    }
  }

  async #drop({ sha256 }: Kept): Promise<void> {
    await unlink(join(this.folder, sha256, FILE)).catch((e: unknown) => {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    });
    // Only if nothing else is there.
    await rmdir(join(this.folder, sha256)).catch(() => undefined);
  }
}
