// The frida-server that Forja puts in a device (S5-07) and the gadget it puts in an APK (S5-08): one
// file for each processor, taken from what the user has or from what Frida publishes, and kept to be
// used again.
import { createHash } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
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
const MEGABYTES: Readonly<Record<FridaPart, Readonly<Record<string, number>>>> = {
  server: { arm64: 25, arm: 10, x86_64: 45, x86: 23 },
  gadget: { arm64: 10, arm: 8, x86_64: 10, x86: 11 },
};
export type FridaPart = 'server' | 'gadget';
export const megabytesOf = (arch: string, part: FridaPart = 'server'): number => MEGABYTES[part][arch] ?? 45;
/** How the file ends, in what Frida publishes. */
const END: Readonly<Record<FridaPart, string>> = { server: '', gadget: '.so' };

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
  /** Which of the two; the server, if it is not said. */
  readonly part?: FridaPart;
  readonly folder: string;
  /** Takes a file out of its `.xz`. */
  readonly unpack: (from: string, to: string) => Promise<void>;
  /** Where the releases of Frida are; another one only in the tests. */
  readonly releases?: string;
  readonly silenceMs?: number;
}

const RELEASES = 'https://api.github.com/repos/frida/frida/releases/tags/';
const VERSION = /^\d+\.\d+\.\d+$/;
/** Frida publishes nothing of those that are being made. */
export const isRelease = (version: string): boolean => VERSION.test(version);
/** What a release says of itself is much less. */
const MAX_ANSWER = 5_000_000;
/** Each job has a folder of its own: two may be getting the same file at once. */
const NEW = 'new-';
const DAY_MS = 24 * 60 * 60_000;
const SHA256 = /^[\da-f]{64}$/;
const XZ = Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]);

export class ServerFiles {
  readonly #deps: ServerFilesDeps;
  readonly #part: FridaPart;

  constructor(deps: ServerFilesDeps) {
    this.#deps = deps;
    this.#part = deps.part ?? 'server';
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
    const path = this.#path(arch);
    const room = roomIn(this.#deps.folder);
    const part = join(room, 'server');
    try {
      if (startOf(from).equals(XZ)) await this.#deps.unpack(from, part);
      else {
        if (statSync(from).size > MAX_SERVER) throw new ServerError(this.#other);
        await pipeline(createReadStream(from), createWriteStream(part), { signal });
      }
      signal?.throwIfAborted();
      const machine = machineOf(part);
      if (machine === -1 || (this.#part === 'gadget' && isProgram(part))) throw new ServerError(this.#other);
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
      rmSync(room, { recursive: true, force: true });
    }
  }

  get #other(): 'not-server' | 'not-gadget' {
    return this.#part === 'server' ? 'not-server' : 'not-gadget';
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
    if (arch === null) throw new ServerError('other-arch', abi);
    if (!isRelease(version)) throw new ServerError('not-published', version);
    const room = roomIn(this.#deps.folder);
    const packed = join(room, 'server.xz');
    try {
      const asset = await this.#published(`frida-${this.#part}-${version}-android-${arch}${END[this.#part]}.xz`, version, signal);
      const sha256 = await this.#fetchTo(packed, asset.url, asset.size, onProgress, signal);
      if (sha256 !== asset.sha256) throw new ServerError('bad-sum');
      return await this.take(abi, packed, version, signal);
    } finally {
      rmSync(room, { recursive: true, force: true });
    }
  }

  async #published(name: string, version: string, signal: AbortSignal) {
    const assets = await this.#assets(`${this.#deps.releases ?? RELEASES}${version}`, signal);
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

  async #assets(url: string, signal: AbortSignal): Promise<Readonly<Record<string, unknown>>[]> {
    const { response, alive, done } = await this.#get(url, signal);
    const pieces: Buffer[] = [];
    let size = 0;
    try {
      for await (const piece of Readable.fromWeb(response.body ?? new ReadableStream<Uint8Array>())) {
        alive();
        pieces.push(piece as Buffer);
        size += (piece as Buffer).length;
        if (size > MAX_ANSWER) break;
      }
    } catch (e) {
      throw signal.aborted ? e : networkError(e);
    } finally {
      done();
    }
    try {
      const { assets } = JSON.parse(Buffer.concat(pieces).toString('utf8')) as { assets?: unknown };
      if (Array.isArray(assets)) return assets as Readonly<Record<string, unknown>>[];
    } catch {
      // Said below.
    }
    // The page of a hotel's Wi-Fi, for one.
    throw new ServerError('network', 'Something else answered in its place.');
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
      if (signal.aborted || e instanceof ServerError) throw e;
      throw isOfDisk(e) ? new ServerError('file', messageOf(e)) : networkError(e);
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
    return join(this.#deps.folder, `frida-${this.#part}-android-${arch}${END[this.#part]}`);
  }

  #remember({ path, version, sha256 }: ServerFile): void {
    writeFileSync(`${path}.json`, JSON.stringify({ version, sha256 }));
  }
}

/** An empty folder for a job. What Forja left there when it was killed goes, once it is old. */
export function roomIn(folder: string): string {
  try {
    mkdirSync(folder, { recursive: true });
    for (const name of readdirSync(folder)) {
      const old = join(folder, name);
      if (name.startsWith(NEW) && Date.now() - statSync(old).mtimeMs > DAY_MS) {
        rmSync(old, { recursive: true, force: true });
      }
    }
    return mkdtempSync(join(folder, NEW));
  } catch (e) {
    throw new ServerError('file', messageOf(e));
  }
}

/** Of writing the file, not of the network: a full disk. */
const isOfDisk = (e: unknown): boolean =>
  e instanceof Error && 'syscall' in e && ['open', 'write', 'close'].includes(String(e.syscall));

/** `fetch failed` says nothing: why is in what caused it. */
function networkError(e: unknown): ServerError {
  const cause = e instanceof Error && e.cause instanceof Error ? e.cause : e;
  return new ServerError('network', messageOf(cause));
}

/** One that runs by itself, as the server does: a library, as the gadget is, asks for no linker. */
export const isProgram = (path: string): boolean => startOf(path, 4096).includes('/system/bin/linker');

export async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

function startOf(path: string, bytes = XZ.length): Buffer {
  const start = Buffer.alloc(bytes);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, start, 0, start.length, 0);
  } finally {
    closeSync(fd);
  }
  return start;
}
