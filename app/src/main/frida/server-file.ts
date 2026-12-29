// The frida-server that Forja puts in a device (S5-07): one file for each processor, taken from what
// the user has or from what Frida publishes, and kept to be used again.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, openSync, readFileSync, readSync, closeSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ServerProblem } from '@shared/frida';
import { messageOf } from '../child';
import { MACHINES, machineOf } from './gadget-file';

/** How Frida calls each processor of Android. */
const ARCHES: Readonly<Record<string, string>> = {
  'arm64-v8a': 'arm64',
  'armeabi-v7a': 'arm',
  x86_64: 'x86_64',
  x86: 'x86',
};
export const archOf = (abi: string): string | null => ARCHES[abi] ?? null;

/** What one takes to download, more or less: said before anybody asks the network. */
const MEGABYTES: Readonly<Record<string, number>> = { arm64: 25, arm: 10, x86_64: 45, x86: 23 };
export const megabytesOf = (arch: string): number => MEGABYTES[arch] ?? 45;

/** Of a server, in bytes: more than twice what the biggest takes now. */
const MAX_DOWNLOAD = 150_000_000;
export const MAX_SERVER = 500_000_000;
/** How long the network may say nothing. */
const SILENCE_MS = 20_000;

/** Why there is no server, for people: `why` has its words in the window. */
export class ServerError extends Error {
  constructor(
    readonly why: ServerProblem,
    detail = '',
  ) {
    super(detail);
  }
}

export interface ServerFile {
  readonly path: string;
  /** Null: only running it in the device will tell. */
  readonly version: string | null;
  readonly sha256: string;
}

export type Progress = (done: number, total: number) => void;

export interface ServerFilesDeps {
  readonly folder: string;
  /** Takes a file out of its `.xz`. */
  readonly unpack: (from: string, to: string) => Promise<void>;
  /** Where the releases of Frida are; another one only in the tests. */
  readonly releases?: string;
  readonly silenceMs?: number;
}

const RELEASES = 'https://api.github.com/repos/frida/frida/releases/tags/';
const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[\da-f]{64}$/;
const XZ = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]);

export class ServerFiles {
  readonly #deps: ServerFilesDeps;

  constructor(deps: ServerFilesDeps) {
    this.#deps = deps;
  }

  /** The one there is for a processor. */
  find(abi: string): ServerFile | null {
    const arch = archOf(abi);
    if (arch === null) return null;
    const path = this.#path(arch);
    try {
      const { version, sha256 } = JSON.parse(readFileSync(`${path}.json`, 'utf8')) as Record<string, unknown>;
      if (typeof sha256 !== 'string' || !SHA256.test(sha256) || !statSync(path).isFile()) return null;
      return { path, sha256, version: typeof version === 'string' && VERSION.test(version) ? version : null };
    } catch {
      return null;
    }
  }

  /** Takes the user's file, or what is in its `.xz`. It stays where it was. */
  async take(abi: string, from: string, version: string | null = null, signal?: AbortSignal): Promise<ServerFile> {
    const arch = archOf(abi);
    if (arch === null) throw new ServerError('other-arch', abi);
    mkdirSync(this.#deps.folder, { recursive: true });
    const path = this.#path(arch);
    const part = `${path}.part`;
    try {
      if (startOf(from).equals(XZ)) await this.#deps.unpack(from, part);
      else {
        if (statSync(from).size > MAX_SERVER) throw new ServerError('not-server');
        await pipeline(createReadStream(from), createWriteStream(part), { signal });
      }
      signal?.throwIfAborted();
      const machine = machineOf(part);
      if (machine === -1) throw new ServerError('not-server');
      if (machine !== MACHINES[abi]) throw new ServerError('other-arch', abi);
      const sha256 = await sha256Of(part);
      signal?.throwIfAborted();
      rmSync(`${path}.json`, { force: true });
      renameSync(part, path);
      const file = { path, version, sha256 };
      this.#remember(file);
      return file;
    } catch (e) {
      if (e instanceof ServerError || signal?.aborted) throw e;
      throw new ServerError('file', messageOf(e));
    } finally {
      rmSync(part, { force: true });
    }
  }

  /** What the device said when it was run. */
  known(file: ServerFile, version: string): void {
    if (file.version !== version) this.#remember({ ...file, version });
  }

  forget(file: ServerFile): void {
    rmSync(`${file.path}.json`, { force: true });
    rmSync(file.path, { force: true });
  }

  /**
   * What Frida publishes in GitHub, of the version of this computer. Only this goes to the network
   * in all of Forja, and only because the user has asked for it (ADR-0008).
   */
  async download(abi: string, version: string, onProgress: Progress, signal: AbortSignal): Promise<ServerFile> {
    const arch = archOf(abi);
    if (arch === null || !VERSION.test(version)) throw new ServerError('other-arch', abi);
    mkdirSync(this.#deps.folder, { recursive: true });
    const packed = `${this.#path(arch)}.xz.part`;
    try {
      const asset = await this.#published(`frida-server-${version}-android-${arch}.xz`, version, signal);
      const sha256 = await this.#fetchTo(packed, asset.url, asset.size, onProgress, signal);
      if (sha256 !== asset.sha256) throw new ServerError('bad-sum');
      return await this.take(abi, packed, version, signal);
    } finally {
      rmSync(packed, { force: true });
    }
  }

  async #published(name: string, version: string, signal: AbortSignal) {
    const answer = await this.#get(`${this.#deps.releases ?? RELEASES}${version}`, signal);
    const release = (await answer.response.json().catch(() => null)) as { assets?: unknown } | null;
    answer.done();
    const assets = Array.isArray(release?.assets) ? (release.assets as Readonly<Record<string, unknown>>[]) : [];
    const asset = assets.find((a) => a.name === name);
    if (!asset) throw new ServerError('not-published', name);
    const { size, digest, browser_download_url: url } = asset;
    const sha256 = typeof digest === 'string' ? digest.replace(/^sha256:/, '') : '';
    // The old versions have none: what comes could not be told from anything else.
    if (!SHA256.test(sha256)) throw new ServerError('no-sum', name);
    if (typeof url !== 'string' || typeof size !== 'number' || size > MAX_DOWNLOAD) {
      throw new ServerError('not-published', name);
    }
    return { url, size, sha256 };
  }

  async #fetchTo(to: string, url: string, size: number, onProgress: Progress, signal: AbortSignal): Promise<string> {
    const { response, alive, done } = await this.#get(url, signal);
    const hash = createHash('sha256');
    let read = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, next) {
        alive();
        read += chunk.length;
        hash.update(chunk);
        // Longer than what was said: it is something else, however long it is.
        if (read > size) next(new ServerError('bad-sum'));
        else {
          onProgress(read, size);
          next(null, chunk);
        }
      },
    });
    try {
      if (!response.body) throw new ServerError('network');
      await pipeline(Readable.fromWeb(response.body), count, createWriteStream(to));
    } catch (e) {
      throw signal.aborted || e instanceof ServerError ? e : networkError(e);
    } finally {
      done();
    }
    return hash.digest('hex');
  }

  /** Gives up when the network says nothing for a while, however long the whole takes. */
  async #get(url: string, signal: AbortSignal) {
    const quiet = new AbortController();
    const wait = this.#deps.silenceMs ?? SILENCE_MS;
    let timer: NodeJS.Timeout | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        quiet.abort(new Error('It does not answer.'));
      }, wait);
    };
    const done = () => {
      clearTimeout(timer);
    };
    alive();
    try {
      const response = await fetch(url, {
        signal: AbortSignal.any([signal, quiet.signal]),
        credentials: 'omit',
        // Nothing of Forja, of the APK or of the user goes with it.
        headers: { 'user-agent': 'frida-server-download' },
      });
      if (!response.ok) {
        throw new ServerError(response.status === 404 ? 'not-published' : 'network', `HTTP ${response.status}`);
      }
      return { response, alive, done };
    } catch (e) {
      done();
      throw signal.aborted || e instanceof ServerError ? e : networkError(e);
    }
  }

  #path(arch: string): string {
    return join(this.#deps.folder, `frida-server-android-${arch}`);
  }

  #remember({ path, version, sha256 }: ServerFile): void {
    writeFileSync(`${path}.json`, JSON.stringify({ version, sha256 }));
  }
}

/** `fetch failed` says nothing: why is in what caused it. */
function networkError(e: unknown): ServerError {
  const cause = e instanceof Error && e.cause instanceof Error ? e.cause : e;
  return new ServerError('network', messageOf(cause));
}

export async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

function startOf(path: string): Buffer {
  const start = Buffer.alloc(XZ.length);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, start, 0, start.length, 0);
  } finally {
    closeSync(fd);
  }
  return start;
}
