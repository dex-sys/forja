// Which scripts the user has read or written (S5-05): a project may come from someone else, and a
// script runs inside an app with all it can do. In the profile, never in the project: a project
// cannot say of itself that it was read.
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import * as fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writeAtomic } from './atomic-write';

export const APPROVED_FILE = 'approved-scripts.json';
const MAX_SCRIPTS = 2000;
/** Of each script: what it said before may come back, from git say. */
const MAX_VERSIONS = 20;
const MAX_BYTES = 8 * 1024 * 1024;

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

function parse(value: unknown): Map<string, string[]> {
  const known = new Map<string, string[]>();
  if (typeof value !== 'object' || value === null || !('scripts' in value)) return known;
  if (!Array.isArray(value.scripts)) return known;
  for (const entry of (value.scripts as unknown[]).slice(-MAX_SCRIPTS)) {
    if (!Array.isArray(entry)) continue;
    const [id, hashes] = entry as unknown[];
    if (typeof id !== 'string' || id.length > 200 || !Array.isArray(hashes)) continue;
    known.set(id, hashes.filter(isHash).slice(-MAX_VERSIONS));
  }
  return known;
}

export class ApprovedScripts {
  readonly #file: string;
  readonly #write: typeof writeAtomic;
  #known: Promise<Map<string, string[]>> | undefined;
  #queue: Promise<void> = Promise.resolve();

  constructor(dir: string, write: typeof writeAtomic = writeAtomic) {
    this.#file = join(dir, APPROVED_FILE);
    this.#write = write;
  }

  async has(id: string, text: string): Promise<boolean> {
    return (await this.#load()).get(id)?.includes(sha256(text)) ?? false;
  }

  /** For this run whatever happens to the file: without it, it is asked again another day. */
  async add(id: string, text: string): Promise<void> {
    const known = await this.#load();
    const hash = sha256(text);
    const before = known.get(id) ?? [];
    if (before.at(-1) === hash) return;
    // Last, as the oldest go first.
    known.delete(id);
    known.set(id, [...before.filter((h) => h !== hash), hash].slice(-MAX_VERSIONS));
    for (const oldest of known.keys()) {
      if (known.size <= MAX_SCRIPTS) break;
      known.delete(oldest);
    }
    this.#queue = this.#queue.then(() => this.#save(known));
    await this.#queue;
  }

  #load(): Promise<Map<string, string[]>> {
    this.#known ??= this.#read();
    return this.#known;
  }

  /** A file that cannot be read approves nothing. */
  async #read(): Promise<Map<string, string[]>> {
    let handle;
    try {
      handle = await fs.open(this.#file, constants.O_RDONLY | constants.O_NONBLOCK);
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_BYTES) return new Map();
      return parse(JSON.parse(await handle.readFile('utf8')));
    } catch {
      return new Map();
    } finally {
      await handle?.close();
    }
  }

  async #save(known: ReadonlyMap<string, readonly string[]>): Promise<void> {
    try {
      await fs.mkdir(dirname(this.#file), { recursive: true });
      const text = `${JSON.stringify({ version: 1, scripts: [...known] })}\n`;
      await this.#write(this.#file, text, { newMode: 0o600 });
    } catch {
      // Not on disk: see `add`.
    }
  }
}
