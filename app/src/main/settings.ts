// The settings of this computer (S3-07) in the profile: read once, before the engine starts, and
// written whole at each change. The file is not trusted: any failure gives the defaults.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DEFAULT_SETTINGS, parseSettings, type Settings } from '@shared/settings';
import { writeAtomic, writeReason } from './project/atomic-write';

export const SETTINGS_FILE = 'settings.json';
/** Forja's own is under 1 KB. */
export const MAX_SETTINGS_BYTES = 64 * 1024;

function readSettings(file: string): Settings {
  let fd: number | undefined;
  try {
    // Without waiting: a pipe in its place would hold the app before its window.
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
    const { size } = fstatSync(fd);
    if (!fstatSync(fd).isFile() || size > MAX_SETTINGS_BYTES) return DEFAULT_SETTINGS;
    const bytes = Buffer.alloc(size);
    const length = readSync(fd, bytes, 0, size, 0);
    return parseSettings(JSON.parse(bytes.toString('utf8', 0, length)));
  } catch {
    return DEFAULT_SETTINGS;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export class SettingsFile {
  readonly #file: string;
  readonly #write: typeof writeAtomic;
  #current: Settings;
  /** What is in the file, as far as this run knows: `null` until it writes. */
  #written: Settings | null = null;
  #problem: string | null = null;
  #queue: Promise<void> = Promise.resolve();

  constructor(dir: string, write: typeof writeAtomic = writeAtomic) {
    this.#file = join(dir, SETTINGS_FILE);
    this.#write = write;
    this.#current = readSettings(this.#file);
  }

  get current(): Settings {
    return this.#current;
  }

  /** Why the last change is not in the file, to show. */
  get problem(): string | null {
    return this.#problem;
  }

  /** Used at once, whatever happens to the file. Never rejects; resolves once it is written. */
  set(settings: Settings): Promise<void> {
    this.#current = settings;
    this.#queue = this.#queue.then(() => this.#save());
    return this.#queue;
  }

  /** Once the changes made so far are written, or could not be. */
  settled(): Promise<void> {
    return this.#queue;
  }

  async #save(): Promise<void> {
    // The latest: several quick changes are one write, or two.
    const settings = this.#current;
    if (this.#written === settings) return;
    try {
      await mkdir(dirname(this.#file), { recursive: true });
      const text = `${JSON.stringify({ version: 1, ...settings }, null, 2)}\n`;
      await this.#write(this.#file, text, { newMode: 0o600 });
      this.#written = settings;
      this.#problem = null;
    } catch (e) {
      this.#problem = writeReason(e);
    }
  }
}

/** The one argument of `settings:set`: whole and valid settings, or it is refused. */
export function parseSettingsArgs(args: readonly unknown[]): [Settings] {
  if (args.length !== 1) throw new Error('Expected the settings');
  return [parseSettings(args[0], true)];
}
