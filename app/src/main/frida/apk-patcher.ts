// Puts Frida's gadget in a copy of the open APK with the user's `objection` (S5-08, ADR-0010). What
// `objection` says is not enough: the result is only good once the gadget is seen in it.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, readFileSync, statSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { PatchChoice, PatchPlan, PatchProblem, PatchState, PatchStep, PatchWork } from '@shared/frida';
import { messageOf, printable } from '../child';
import { lookAtApk, type ApkLook } from './apk-look';
import { MACHINES, machineOf } from './gadget-file';
import { lookAt, wholeOf } from './patch-progress';
import { apktoolVersion, findPatchTools, isSafeApktool, shims, type PatchTools } from './patch-tools';
import { archOf, isProgram, isRelease, megabytesOf, roomIn, ServerError, sha256Of, type ServerFiles } from './server-file';
import { sha256InZip } from './zip-entry';

export interface ApkPatcherDeps {
  /** The APK that is open. */
  readonly apk: () => string | null;
  /** Of the gadgets. */
  readonly files: Pick<ServerFiles, 'find' | 'take' | 'download' | 'forget'>;
  /** Where it works: an APK open in pieces is big. */
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  /** The version of Frida of this computer; null while it is not known. */
  readonly version: () => string | null;
  /** Bytes that have to be left in the disk. */
  readonly minFree?: number;
}

export class PatchError extends Error {
  constructor(
    readonly why: PatchProblem,
    detail = '',
    readonly log = '',
  ) {
    super(detail);
  }
}

export interface PatchOptions {
  readonly abi: string;
  readonly wait: boolean;
  readonly certificates: boolean;
  readonly together: boolean;
}

interface Gadget {
  readonly path: string;
  readonly version: string | null;
  readonly from: 'forja' | 'objection';
  readonly sha256?: string;
}

const MAX_LOG = 200_000;
/** The lines with which `objection` says what it is at. */
const STEPS: readonly (readonly [string, PatchStep])[] = [
  ['Unpacking ', 'unpack'],
  ['Rebuilding the APK', 'build'],
  ['Performing zipalign', 'sign'],
];
/**
 * Only this phone reaches it, and only by its cable. With blanks that are never the same: finding this
 * one in what comes out proves that it was put there now, and not by whoever made the APK.
 */
const configOf = (wait: boolean): string =>
  JSON.stringify({
    interaction: { type: 'listen', address: '127.0.0.1', port: 27042, on_load: wait ? 'wait' : 'resume' },
  }) + [...randomBytes(16)].map((b) => b.toString(2).padStart(8, '0').replaceAll('0', ' ').replaceAll('1', '\t')).join('');
/** What has to be left in the disk: an APK of nothing may unpack to fill it. */
const MIN_FREE = 1024 ** 3;
/** Of a folder that something killed may still be writing in. */
const GONE = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 } as const;
const NOTHING_SEEN = { said: '', built: 0, written: 0, size: 1 };
const major = (version: string): string | undefined => version.split('.')[0];

export class ApkPatcher {
  readonly #deps: ApkPatcherDeps;
  readonly #listeners = new Set<() => void>();
  #plan: PatchPlan | null = null;
  #work: PatchWork = { state: 'off' };
  /** How far the patch under way is; null if it is something else. */
  #whole: number | null = null;
  #since = 0;
  /** What was looked at: the plan is of this one. */
  #seen: { readonly apk: string; readonly look: ApkLook | null; readonly arch: string | null } | null = null;
  #looking: AbortController | null = null;
  #job: { readonly given: AbortController; readonly over: Promise<void> } | null = null;

  constructor(deps: ApkPatcherDeps) {
    this.#deps = deps;
  }

  get state(): PatchState {
    return { plan: this.#plan, work: this.#work };
  }

  /** The last one it made of the APK that is open. */
  get made(): string | null {
    return this.#work.state === 'done' && this.#seen?.apk === this.#deps.apk() ? this.#work.file : null;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** What there is to patch it with, for a device with that processor. */
  async look(arch: string | null): Promise<void> {
    if (this.#job) return;
    this.#looking?.abort();
    const given = new AbortController();
    this.#looking = given;
    this.#plan = null;
    this.#seen = null;
    this.#say({ state: 'off' });
    const apk = this.#deps.apk();
    const { tools } = this.#tools();
    let look: ApkLook | null = null;
    let problem: PatchPlan['problem'] = apk === null ? { why: 'no-apk', detail: '' } : null;
    if (apk !== null && tools.aapt) {
      try {
        const [seen, version] = await Promise.all([
          lookAtApk(tools.aapt, apk, this.#deps.env, given.signal),
          tools.apktool ? apktoolVersion(tools.apktool, this.#deps.env, given.signal) : null,
        ]);
        look = seen;
        if (version !== null && !isSafeApktool(version)) problem = { why: 'apktool', detail: version };
      } catch (e) {
        problem = { why: 'unreadable', detail: printable(messageOf(e)).slice(0, 300) };
      }
    }
    if (given.signal.aborted) return;
    this.#looking = null;
    if (look && !look.named) problem = { why: 'unreadable', detail: 'The name of its first screen is not one of a class.' };
    else if (look?.split) problem = { why: 'split', detail: '' };
    else if (look && !look.launcher) problem = { why: 'no-launcher', detail: '' };
    else if (look && abisOf(look).length === 0) problem = { why: 'processors', detail: look.abis.map(printable).join(', ') };
    this.#seen = { apk: apk ?? '', look, arch };
    this.#planned(problem);
  }

  download(abi: string): Promise<void> {
    return this.#run(async (signal) => {
      const version = this.#deps.version();
      if (version === null) throw new PatchError('not-published');
      this.#step('download');
      let said = 0;
      await this.#deps.files.download(
        abi,
        version,
        (done, total) => {
          if (done < total && done - said < total / 100) return;
          said = done;
          if (!signal.aborted) this.#step('download', done, total);
        },
        signal,
      );
      return { state: 'off' };
    });
  }

  take(abi: string, from: string): Promise<void> {
    return this.#run(async (signal) => {
      this.#step('file');
      // Only its name says which one it is.
      const version = /(?<![\d.])\d+\.\d+\.\d+(?![\d.])/.exec(basename(from))?.[0] ?? null;
      const here = this.#deps.version();
      if (version !== null && here !== null && major(version) !== major(here)) {
        throw new PatchError('other-version', version);
      }
      await this.#deps.files.take(abi, from, version, signal);
      return { state: 'off' };
    });
  }

  /** Leaves the patched APK in `to`. The open one is only read. */
  start(options: PatchOptions, to: string): Promise<void> {
    return this.#run(async (signal) => {
      const apk = this.#deps.apk();
      const gadget = this.#gadget(options.abi);
      const found = this.#tools();
      const problem = this.#plan?.problem;
      if (problem) throw new PatchError(problem.why, problem.detail);
      if (apk === null || apk !== this.#seen?.apk) throw new PatchError('no-apk');
      if (!gadget || !found.objection || found.missing.length > 0) throw new PatchError('objection', found.missing.join(', '));
      if (isSame(apk, to)) throw new PatchError('original');
      // Again: it may be another one since it was looked at.
      const version = await apktoolVersion(found.tools.apktool ?? '', this.#deps.env, signal);
      if (!isSafeApktool(version)) throw new PatchError('apktool', version);
      this.#whole = 0;
      this.#step('copy');
      const room = roomIn(this.#deps.folder);
      try {
        const made = await this.#patch(room, apk, gadget, found, options, signal);
        signal.throwIfAborted();
        await leave(made, to);
        return { state: 'done', file: to };
      } finally {
        await rm(room, GONE);
      }
    });
  }

  /** Resolves once nothing of it is left running. */
  async cancel(): Promise<void> {
    this.#looking?.abort();
    this.#looking = null;
    const job = this.#job;
    if (!job) return;
    job.given.abort();
    await job.over;
  }

  async #patch(
    room: string,
    apk: string,
    gadget: Gadget,
    tools: PatchTools,
    { abi, wait, certificates, together }: PatchOptions,
    signal: AbortSignal,
  ): Promise<string> {
    const env = shims(room, tools, this.#deps.env, this.#deps.home, together);
    const kept = join(room, 'home', '.objection');
    const library = join(kept, 'android', abi, 'libfrida-gadget.so');
    const config = join(room, 'gadget.json');
    // It takes the gadget from there if it is told the same version; which one is all the same to it.
    const version = gadget.version ?? '1.0.0';
    try {
      await mkdir(join(kept, 'android', abi), { recursive: true });
      await copyFile(gadget.path, library, constants.COPYFILE_FICLONE);
      await copyFile(apk, join(room, 'app.apk'), constants.COPYFILE_FICLONE);
      await writeFile(join(kept, 'gadget_versions'), JSON.stringify({ [`android_${abi}`]: version }));
      // It has just looked for a newer one of itself, so it does not look.
      await writeFile(join(kept, 'version_info'), JSON.stringify({ remote_version: '0.0.0', last_check: stamp(new Date()) }));
      await writeFile(config, configOf(wait));
    } catch (e) {
      throw new PatchError('file', messageOf(e));
    }
    const sum = await sha256Of(library);
    if (gadget.sha256 !== undefined && gadget.sha256 !== sum) {
      // It will never do: without it, another is offered.
      this.#deps.files.forget({ path: gadget.path, version: gadget.version, sha256: gadget.sha256 });
      throw new PatchError('changed');
    }
    signal.throwIfAborted();
    const args = ['patchapk', '-s', 'app.apk', '-a', abi, '-V', version, '-c', config, ...(certificates ? ['-N'] : [])];
    const full = new AbortController();
    // Of the copy: the original may be gone by now.
    const { size } = statSync(join(room, 'app.apk'));
    let looking = false;
    const watch = setInterval(() => {
      if (!looking) {
        looking = true;
        void this.#tell(room, size, signal).finally(() => {
          looking = false;
        });
      }
      void statfs(room).then(
        ({ bavail, bsize }) => {
          if (bavail * bsize < (this.#deps.minFree ?? MIN_FREE)) full.abort();
        },
        () => undefined,
      );
    }, 500);
    const both = AbortSignal.any([signal, full.signal]);
    const { code, log } = await run(tools.objection ?? '', args, { cwd: room, env, signal: both }, (line) => {
      const step = STEPS.find(([start]) => line.startsWith(start))?.[1];
      if (step) this.#step(step);
    }).finally(() => {
      clearInterval(watch);
    });
    signal.throwIfAborted();
    if (full.signal.aborted) throw new PatchError('file', 'The disk is almost full.', log);
    // Not even started: it is there, and what runs it is not, for one.
    if (code === null) throw new PatchError('objection', '', log);
    this.#step('check');
    const made = join(room, 'app.objection.apk');
    if (!exists(made)) throw new PatchError('not-patched', '', log);
    // Whatever it says: when `apktool` fails it signs the one of before, and says that it went well.
    const folder = `lib/${abi}/`;
    const inside = async (name: string) => sha256InZip(made, folder + name, signal).catch(() => null);
    if ((await inside('libfrida-gadget.so')) !== sum || (await inside('libfrida-gadget.config.so')) !== (await sha256Of(config))) {
      throw new PatchError('not-patched', '', log);
    }
    const signed = await run(join(room, 'bin', 'apksigner'), ['verify', made], { cwd: room, env, signal }, () => undefined);
    signal.throwIfAborted();
    if (together && (await lookAtApk(tools.tools.aapt ?? '', made, env, signal)).processes) {
      throw new PatchError('processes-stay', '', log);
    }
    if (signed.code !== 0) throw new PatchError('signature', '', `${log}\n${signed.log}`);
    return made;
  }

  /** One thing at a time. */
  #run(work: (signal: AbortSignal) => Promise<PatchWork>): Promise<void> {
    if (this.#job) return this.#job.over;
    this.#whole = null;
    this.#since = Date.now();
    const given = new AbortController();
    const over = (async () => {
      let after: PatchWork;
      try {
        after = await work(given.signal);
        if (given.signal.aborted) after = { state: 'off' };
      } catch (e) {
        after = given.signal.aborted ? { state: 'off' } : failed(e);
      }
      this.#job = null;
      if (this.#plan) this.#planned(this.#plan.problem, after);
      else this.#say(after);
    })();
    // Unless it is over already: nothing in it may wait.
    this.#job = { given, over };
    return over;
  }

  /** What there is now, of what was looked at. */
  #planned(problem: PatchPlan['problem'], work: PatchWork = this.#work): void {
    const { apk, look, arch } = this.#seen ?? { apk: '', look: null, arch: null };
    const version = this.#deps.version();
    const abis = look && !problem ? abisOf(look) : [];
    this.#plan = {
      name: basename(apk),
      missing: this.#tools().missing,
      problem,
      internet: look?.internet ?? false,
      processes: look?.processes ?? false,
      choices: abis.map((abi): PatchChoice => {
        const gadget = this.#gadget(abi);
        const arch = archOf(abi);
        return {
          abi,
          gadget: gadget && { version: gadget.version, from: gadget.from },
          offer:
            version !== null && arch !== null && isRelease(version)
              ? { version, megabytes: megabytesOf(arch, 'gadget') }
              : null,
        };
      }),
      suggested: suggestedOf(abis, arch),
    };
    this.#say(work);
  }

  #tools(): PatchTools {
    return findPatchTools(this.#deps.env, this.#deps.home);
  }

  /** The one that Forja keeps, or else the one that `objection` had got. */
  #gadget(abi: string): Gadget | null {
    const here = this.#deps.version();
    // Frida only talks to one of its same major version.
    const fits = (version: string | null) => version === null || here === null || major(version) === major(here);
    const kept = this.#deps.files.find(abi);
    if (kept && fits(kept.version)) return { ...kept, from: 'forja' };
    const folder = join(this.#deps.home, '.objection');
    try {
      const versions = JSON.parse(readFileSync(join(folder, 'gadget_versions'), 'utf8')) as Record<string, unknown>;
      const version = versions[`android_${abi}`];
      const path = join(folder, 'android', abi, 'libfrida-gadget.so');
      if (typeof version !== 'string' || !isRelease(version) || !fits(version)) return null;
      return machineOf(path) === MACHINES[abi] && !isProgram(path) ? { path, version, from: 'objection' } : null;
    } catch {
      return null;
    }
  }

  #step(step: PatchStep, done = 0, total = 0): void {
    if (this.#whole !== null) this.#whole = Math.max(this.#whole, wholeOf(step, NOTHING_SEEN));
    const whole = step === 'download' && total > 0 ? done / total : this.#whole;
    this.#say({ state: 'busy', step, done, total, whole, since: this.#since });
  }

  /** How far it is, by what there is in its folder: it never goes back. */
  async #tell(room: string, size: number, signal: AbortSignal): Promise<void> {
    const seen = await lookAt(room, size);
    const work = this.#work;
    if (signal.aborted || work.state !== 'busy' || this.#whole === null) return;
    const whole = wholeOf(work.step, seen);
    if (whole < this.#whole + 0.005) return;
    this.#whole = whole;
    this.#say({ ...work, whole });
  }

  #say(work: PatchWork): void {
    this.#work = work;
    for (const listener of this.#listeners) listener();
  }
}

/** Android only looks in one folder of libraries: a gadget in another would leave the app without its own. */
function abisOf({ abis }: ApkLook): string[] {
  const known = Object.keys(MACHINES);
  return abis.length === 0 ? known : known.filter((abi) => abis.includes(abi));
}

/** That of the device, or the one of 32 bits that most of 64 also run. */
function suggestedOf(abis: readonly string[], arch: string | null): string | null {
  const also: Readonly<Record<string, string>> = { 'arm64-v8a': 'armeabi-v7a', x86_64: 'x86' };
  const best = [arch, arch && also[arch]].find((abi) => abi && abis.includes(abi));
  return best ?? abis[0] ?? null;
}

function failed(e: unknown): PatchWork {
  const [why, log] =
    e instanceof PatchError ? [e.why, e.log] : e instanceof ServerError ? [e.why, ''] : (['objection', ''] as const);
  return { state: 'failed', why, detail: printable(messageOf(e)).trim().slice(0, 500), log };
}

/** Whole or not at all, and without touching anything else that is there. */
async function leave(made: string, to: string): Promise<void> {
  let beside: string | undefined;
  try {
    beside = await mkdtemp(join(dirname(to), '.forja-'));
    const part = join(beside, 'patched.apk');
    await copyFile(made, part, constants.COPYFILE_FICLONE);
    await rename(part, to);
  } catch (e) {
    throw new PatchError('file', messageOf(e));
  } finally {
    if (beside !== undefined) await rm(beside, GONE).catch(() => undefined);
  }
}

function exists(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The same file, however it is written. */
function isSame(a: string, b: string): boolean {
  try {
    const [one, other] = [statSync(a), statSync(b)];
    return one.ino === other.ino && one.dev === other.dev;
  } catch {
    return false;
  }
}

/** As `objection` writes a date: 291226 14:29:18. */
function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [date.getDate(), date.getMonth() + 1, date.getFullYear() % 100].map(two).join('');
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')}`;
}

/** Resolves once there is nothing left of a group, or after a while. */
async function groupGone(pid: number | undefined): Promise<void> {
  for (let i = 0; pid !== undefined && i < 60; i++) {
    try {
      process.kill(-pid, 0);
    } catch {
      return;
    }
    await new Promise((done) => setTimeout(done, 50));
  }
}

/** Runs it with all that it runs in a group: given up, none of it goes on. */
function run(
  command: string,
  args: readonly string[],
  { cwd, env, signal }: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly signal: AbortSignal },
  onLine: (line: string) => void,
): Promise<{ code: number | null; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: 'pipe' });
    let log = '';
    let rest = '';
    const hear = (chunk: Buffer) => {
      const lines = (rest + chunk.toString('utf8')).split('\n');
      rest = (lines.pop() ?? '').slice(-10_000);
      for (const raw of lines) {
        // Its colours are not text.
        // eslint-disable-next-line no-control-regex
        const line = printable(raw.replace(/\u001b\[[\d;]*m|\r/g, ''));
        log = `${log}${line}\n`.slice(-MAX_LOG);
        onLine(line);
      }
    };
    const kill = () => {
      try {
        if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // It had ended.
      }
    };
    signal.addEventListener('abort', kill);
    child.stdout.on('data', hear);
    child.stderr.on('data', hear);
    child.on('error', (e) => {
      log += `${messageOf(e)}\n`;
      signal.removeEventListener('abort', kill);
      resolve({ code: null, log });
    });
    child.on('close', (code, ended) => {
      signal.removeEventListener('abort', kill);
      hear(Buffer.from('\n'));
      // Ended by the system, for memory say, is not that it could not be run.
      const answer = { code: ended ? -1 : code, log: log.trimEnd() };
      // What it ran may take a little more to go than it did.
      void groupGone(child.pid).then(() => {
        resolve(answer);
      });
    });
    // It may ask whether to replace the network configuration: the answer is yes.
    child.stdin.on('error', () => undefined);
    child.stdin.end('\n\n');
  });
}
