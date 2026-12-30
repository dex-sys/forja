// Installs an APK in a device with adb, and opens it (S5-09, ADR-0010). Nothing is uninstalled
// unless Android has refused the new one for it, and the user has said yes.
import { constants } from 'node:fs';
import { copyFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  GADGET,
  type InstallApk,
  type InstallProblem,
  type InstallState,
  type InstallStep,
  type InstallWork,
  type PanelDevice,
} from '@shared/frida';
import { messageOf, printable, settlesWithin } from '../child';
import type { AdbTool } from './adb';
import { lookAtApk } from './apk-look';
import { isPackage } from './package-name';
import { roomIn } from './server-file';

export interface ApkInstallerDeps {
  readonly adb: () => Pick<AdbTool, 'there' | 'shell' | 'install' | 'uninstall'>;
  /** Android's tool that tells what an APK is, if it is here. */
  readonly aapt: () => string | undefined;
  /** Where it keeps the copy that it installs. */
  readonly folder: string;
  readonly env: NodeJS.ProcessEnv;
  /** Asks the device again what there is of Frida in it; undefined if it is not there. */
  readonly look: (device: string) => Promise<PanelDevice | undefined>;
  readonly wait?: (ms: number) => Promise<void>;
}

class InstallError extends Error {
  constructor(
    readonly why: InstallProblem,
    detail = '',
    readonly replace = false,
  ) {
    super(detail);
  }
}

/** How often, and how many times, an app just opened is looked at: some 20 s. */
const LOOK_EVERY_MS = 700;
const LOOKS = 13;
/** An app that ends itself does it soon; before, it may not have begun. */
const LOOKS_TO_BEGIN = 4;

/** An uninstall is not cut, and whoever quits does not wait for a phone that does not answer. */
const CLOSE_MS = 3_000;

const NOTHING: InstallState = { looking: false, apk: null, problem: null, work: { state: 'off' } };

interface Copy {
  readonly room: string;
  readonly path: string;
}

export class ApkInstaller {
  readonly #deps: ApkInstallerDeps;
  readonly #listeners = new Set<() => void>();
  #state = NOTHING;
  #copy: Copy | null = null;
  #looking: AbortController | null = null;
  #job: { readonly given: AbortController; readonly over: Promise<void> } | null = null;

  constructor(deps: ApkInstallerDeps) {
    this.#deps = deps;
  }

  get state(): InstallState {
    return this.#state;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** What that APK is. What is installed is a copy made now: the one that was seen. */
  async look(file: string | null): Promise<void> {
    if (this.#job) return;
    this.#looking?.abort();
    const given = new AbortController();
    this.#looking = given;
    const over = () => given.signal.aborted;
    const before = this.#copy;
    this.#copy = null;
    this.#say({ ...NOTHING, looking: file !== null });
    if (before) await drop(before.room);
    if (file === null || over()) return;
    let room: string | undefined;
    let kept = false;
    try {
      const aapt = this.#deps.aapt();
      if (!aapt) throw new InstallError('aapt');
      let path: string;
      try {
        room = roomIn(this.#deps.folder);
        // adb wants that ending, and the name is not of the user: nothing in it can be an option.
        path = join(room, 'app.apk');
        await copyFile(file, path, constants.COPYFILE_FICLONE);
      } catch (e) {
        throw new InstallError('file', messageOf(e));
      }
      const look = await lookAtApk(aapt, path, this.#deps.env, given.signal).catch((e: unknown) => {
        throw new InstallError('unreadable', messageOf(e));
      });
      if (over()) return;
      if (!isPackage(look.id)) throw new InstallError('unreadable');
      const apk: InstallApk = {
        file: basename(file),
        id: look.id,
        name: printable(look.label).trim().slice(0, 100),
        version: printable(look.version).trim().slice(0, 60),
      };
      if (look.split) {
        this.#say({ ...NOTHING, apk, problem: { why: 'split', detail: '' } });
        return;
      }
      this.#copy = { room, path };
      kept = true;
      this.#say({ ...NOTHING, apk });
    } catch (e) {
      if (!over()) this.#say({ ...NOTHING, problem: problemOf(e) });
    } finally {
      if (room !== undefined && !kept) await drop(room);
      if (this.#looking === given) this.#looking = null;
    }
  }

  install(device: string): Promise<void> {
    return this.#run(device, false, (tool, copy, _apk, signal) => this.#put(tool, device, copy, signal));
  }

  /** Android has just refused this APK in that device because of the one there. */
  canReplace(device: string): boolean {
    const { work } = this.#state;
    return work.state === 'failed' && work.replace && work.device === device;
  }

  /**
   * Uninstalls the one that is in the way, with its data, and then installs. Only where Android has
   * just refused this APK because of it.
   */
  replace(device: string): Promise<void> {
    const { work } = this.#state;
    if (work.state !== 'failed' || !work.replace || work.device !== device) return Promise.resolve();
    return this.#run(device, work.removed, async (tool, copy, { id }, signal, removed) => {
      this.#step(device, 'uninstall');
      // It is not cut half way: nobody would know how it ended.
      const { ok, out, late } = await tool.uninstall(device, id);
      if (!ok || !SUCCESS.test(out)) {
        if (late) throw new InstallError('unsure');
        if (isGone(out)) throw new InstallError('gone');
        throw new InstallError('kept', saidBy(out));
      }
      removed();
      signal.throwIfAborted();
      return this.#put(tool, device, copy, signal);
    });
  }

  /** Opens what was installed, and waits until Frida can go into it. */
  open(device: string): Promise<void> {
    const { work } = this.#state;
    const can = work.state === 'installed' || (work.state === 'failed' && work.installed);
    if (!can || work.device !== device) return Promise.resolve();
    return this.#run(device, false, async (tool, _copy, { id }, signal) => {
      this.#step(device, 'open');
      /** Null: the device does not say. */
      const running = async () => {
        const out = (await tool.shell(device, `pidof ${id}`)).out.trim();
        return out === '' ? false : /^\d+(?:\s+\d+)*$/.test(out) || null;
      };
      const frida = (await this.#deps.look(device))?.frida;
      if (!frida) throw new InstallError('gone');
      // Nothing could be attached to: the panel says what is missing.
      if (frida.state !== 'server' && frida.state !== 'gadget' && frida.state !== 'none') {
        throw new InstallError('not-ready');
      }
      // With a server it is Frida that opens it: the scripts are in it from the start.
      if (frida.state === 'server') return { state: 'open', device, app: id, how: 'open' };
      const joined = { state: 'open', device, app: GADGET, how: 'attach' } as const;
      if (frida.state === 'gadget') {
        // All of them listen in the same port: only one can be reached.
        if ((await running()) === true) return joined;
        throw new InstallError('other-gadget');
      }
      await start(tool, device, id);
      const wait = this.#deps.wait ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
      for (let i = 0; i < LOOKS; i++) {
        await wait(LOOK_EVERY_MS);
        signal.throwIfAborted();
        const now = await this.#deps.look(device);
        signal.throwIfAborted();
        if (!now) throw new InstallError('gone');
        if (now.frida.state === 'gadget') return joined;
        if (i >= LOOKS_TO_BEGIN && (await running()) === false) throw new InstallError('closed');
      }
      throw new InstallError('no-frida');
    });
  }

  /** Resolves once nothing of it is left running. */
  async cancel(): Promise<void> {
    this.#job?.given.abort();
    await this.#job?.over;
  }

  /** Nobody is looking at it any more. */
  async close(): Promise<void> {
    this.#looking?.abort();
    if (await settlesWithin(this.cancel(), CLOSE_MS)) await this.look(null);
  }

  async #put(tool: Tool, device: string, copy: Copy, signal: AbortSignal): Promise<InstallWork> {
    this.#step(device, 'install');
    const { ok, out, late } = await tool.install(device, copy.path, signal);
    // Android had already said so: giving up came too late.
    if (ok && SUCCESS.test(out)) return { state: 'installed', device };
    signal.throwIfAborted();
    if (late) throw new InstallError('slow');
    throw whyNot(out, this.#state.apk?.id ?? '');
  }

  /** One thing at a time. */
  #run(
    device: string,
    wasRemoved: boolean,
    work: (tool: Tool, copy: Copy, apk: InstallApk, signal: AbortSignal, removed: () => void) => Promise<InstallWork>,
  ): Promise<void> {
    const { apk } = this.#state;
    const copy = this.#copy;
    if (this.#job) return this.#job.over;
    if (!apk || !copy) return Promise.resolve();
    const given = new AbortController();
    const { promise: over, resolve } = Promise.withResolvers<undefined>();
    this.#job = { given, over };
    let removed = wasRemoved;
    void (async () => {
      let after: InstallWork;
      try {
        const tool = this.#deps.adb();
        if (!tool.there) throw new InstallError('gone');
        after = await work(tool, copy, apk, given.signal, () => {
          removed = true;
        });
      } catch (e) {
        const { why, detail } = given.signal.aborted ? { why: 'cancelled' as const, detail: '' } : problemOf(e);
        // What failed was to open it: it is installed.
        const { work: at } = this.#state;
        const installed = at.state === 'busy' && at.step === 'open';
        const replace = e instanceof InstallError && e.replace;
        after =
          installed && why === 'cancelled'
            ? { state: 'installed', device }
            : { state: 'failed', device, why, detail, replace, removed, installed };
      }
      this.#job = null;
      this.#say({ ...this.#state, work: after });
      resolve(undefined);
    })();
    return over;
  }

  #step(device: string, step: InstallStep): void {
    this.#say({ ...this.#state, work: { state: 'busy', device, step } });
  }

  #say(state: InstallState): void {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }
}

type Tool = ReturnType<ApkInstallerDeps['adb']>;

const drop = (room: string): Promise<void> => rm(room, { recursive: true, force: true }).catch(() => undefined);
/** An old adb ends well whatever happens: it has to say it, too. */
const SUCCESS = /^Success\s*$/m;
const isGone = (out: string): boolean =>
  /^(?:adb: |error: )*(?:device (?:'.*' not found|offline|still authorizing|unauthorized)|no devices)/m.test(out);
/** What Android gives as its reason. */
const reasonOf = (out: string): string => /Failure \[([^\n]*)\]/.exec(out)?.[1] ?? '';
/** Without one, the line that says what broke: after it comes where, which is of no use. */
function saidBy(out: string): string {
  const lines = out.trim().split('\n');
  return reasonOf(out) || (lines.find((line) => /\w(?:Exception|Error): /.test(line)) ?? lines.at(-1) ?? '').trim();
}

const WHY: readonly (readonly [RegExp, InstallProblem])[] = [
  // The other one that speaks of certificates is of an APK that is badly signed itself.
  [/^INSTALL_FAILED_UPDATE_INCOMPATIBLE|^INSTALL_PARSE_FAILED_INCONSISTENT_CERTIFICATES.*[Pp]ackage \S+ signatures/, 'signature'],
  [/^INSTALL_FAILED_VERSION_DOWNGRADE/, 'older'],
  [/^INSTALL_FAILED_INSUFFICIENT_STORAGE|not enough space/i, 'space'],
  [
    /^INSTALL_FAILED_(?:USER_RESTRICTED|VERIFICATION_|ABORTED|REJECTED|INTERNAL_ERROR: Permission)|^INSTALL_CANCELED_BY_USER/,
    'blocked',
  ],
  [/^INSTALL_FAILED_(?:OLDER_SDK|NEWER_SDK|DEPRECATED_SDK_VERSION|MISSING_FEATURE|MISSING_SHARED_LIBRARY)/, 'system'],
  [/^INSTALL_FAILED_(?:NO_MATCHING_ABIS|CPU_ABI_INCOMPATIBLE)/, 'processors'],
  [/^INSTALL_FAILED_(?:CONFLICTING_PROVIDER|DUPLICATE_PERMISSION|SHARED_USER_INCOMPATIBLE)/, 'clash'],
  [/^INSTALL_FAILED_MISSING_SPLIT/, 'split'],
];

function whyNot(out: string, id: string): InstallError {
  const reason = saidBy(out);
  if (reasonOf(out) === '' && isGone(out)) return new InstallError('gone');
  const why = WHY.find(([said]) => said.test(reasonOf(out) || out))?.[1] ?? 'refused';
  // If the one in the way were another, uninstalling this one would be of no use, and lose its data.
  const other = /[Pp]ackage (\S+) signatures/.exec(reason)?.[1];
  return new InstallError(why, reason, (why === 'signature' && (other ?? id) === id) || why === 'older');
}

/** `am` does not find by itself the screen that opens an app: Android is asked, and what it says checked. */
async function start(tool: Tool, device: string, id: string): Promise<void> {
  const asked = 'cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER';
  const { out } = await tool.shell(device, `${asked} ${id}`);
  // Whatever the name of a screen has, between those quotes the shell of the device reads as it is.
  const screen = out
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith(`${id}/`) && /^[^'\s\p{C}]{1,600}$/u.test(line));
  if (screen === undefined) throw isGone(out) ? new InstallError('gone') : new InstallError('no-screen');
  const { ok, out: said } = await tool.shell(device, `am start -n '${screen}'`, { timeoutMs: 20_000 });
  const wrong = said.split('\n').findLast((line) => line.startsWith('Error'));
  if (ok && wrong === undefined) return;
  throw isGone(said) ? new InstallError('gone') : new InstallError('not-opened', wrong ?? saidBy(said));
}

function problemOf(e: unknown): { readonly why: InstallProblem; readonly detail: string } {
  const detail = printable(messageOf(e)).trim().slice(0, 500);
  return { why: e instanceof InstallError ? e.why : 'refused', detail };
}
