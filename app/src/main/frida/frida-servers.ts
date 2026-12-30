// Starts frida-server in a device with root, and stops it (S5-07). It lives as long as the connection
// that holds it: with "Stop", with Forja closed or dead, or with the cable pulled, it ends there.
import type { DeviceServer, OwnServer, PanelDevice, ServerStep } from '@shared/frida';
import { messageOf, printable, settlesWithin } from '../child';
import type { AdbTool, Held, ShellAnswer, ShellOptions } from './adb';
import { archOf, isRelease, megabytesOf, ServerError, sha256Of, type ServerFile, type ServerFiles } from './server-file';
import { versionIn } from './version';

export interface FridaServersDeps {
  readonly adb: () => AdbTool;
  readonly files: Pick<ServerFiles, 'find' | 'take' | 'known' | 'forget' | 'download'>;
  /** The version of Frida of this computer; null while it is not known. */
  readonly version: () => string | null;
  /** Whether Frida gets to a server in the device now. */
  readonly reaches: (device: string) => Promise<boolean>;
  /** What there is of Frida in it has changed: resolves once it is known. */
  readonly look: (device: string) => Promise<void>;
  readonly startMs?: number;
}

/** Only in a folder that no app can write in, and with a name that no one else uses. */
const FOLDER = '/data/local/tmp/';
const NAME = 'forja-frida-server-';
/** Only this phone sees it: `adb` is what gets there from the computer. */
const LISTEN = '127.0.0.1:27042';
/** `su` may ask on the screen of the phone. */
const ROOT_MS = 60_000;
const START_MS = 15_000;
const STOP_MS = 3_000;
const POLL_MS = 250;
const LOOK_MS = 3_000;

type Root = 'is' | 'su -c' | 'su 0';

interface Job {
  readonly given: AbortController;
  held?: Held;
  /** It ended, asked to or not. */
  ended: boolean;
  /** Being stopped, or given up: resolves once there is nothing left. */
  over?: Promise<void>;
}

/** What runs in the phone: the server, and who waits for the connection to end to stop it. */
export function holder(program: string): string {
  return (
    `exec 3<&0; ${program} -l ${LISTEN} </dev/null 2>&1 & p=$!; echo "forja-pid $p"; ` +
    `{ read -r x <&3; kill $p; } & c=$!; wait $p; echo "forja-end $?"; kill $c 2>/dev/null`
  );
}

export class FridaServers {
  readonly #deps: FridaServersDeps;
  readonly #states = new Map<string, OwnServer>();
  readonly #jobs = new Map<string, Job>();
  readonly #listeners = new Set<() => void>();

  constructor(deps: FridaServersDeps) {
    this.#deps = deps;
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** What the panel says of each device. */
  of({ id, arch: abi }: Pick<PanelDevice, 'id' | 'arch'>): DeviceServer {
    const arch = archOf(abi);
    const version = this.#deps.version();
    const file = this.#deps.files.find(abi);
    return {
      id,
      file: file && { version: file.version },
      offer: arch !== null && version !== null && isRelease(version) ? { version, arch, megabytes: megabytesOf(arch) } : null,
      own: this.#states.get(id) ?? { state: 'off' },
    };
  }

  download(id: string, abi: string): Promise<void> {
    return this.#work(id, async (job) => {
      const version = this.#deps.version();
      if (version === null) return;
      this.#say(id, { state: 'busy', step: 'download', done: 0, total: 0 });
      let said = 0;
      await this.#deps.files.download(
        abi,
        version,
        (done, total) => {
          // Not for each piece: the window draws it.
          if (done < total && done - said < total / 100) return;
          said = done;
          if (!job.over) this.#say(id, { state: 'busy', step: 'download', done, total });
        },
        job.given.signal,
      );
    });
  }

  take(id: string, abi: string, from: string): Promise<void> {
    return this.#work(id, async (job) => {
      this.#step(id, 'file');
      await this.#deps.files.take(abi, from, null, job.given.signal);
    });
  }

  start(id: string, abi: string): Promise<void> {
    return this.#work(id, async (job) => {
      const file = this.#deps.files.find(abi);
      if (!file) throw new ServerError('file');
      const adb = this.#deps.adb();
      const { signal } = job.given;
      this.#step(id, 'root');
      const root = await rootOf(adb, id, signal);
      signal.throwIfAborted();
      this.#step(id, 'copy');
      const program = await this.#copy(adb, id, file, signal);
      signal.throwIfAborted();
      const version = await this.#check(adb, id, file, program, signal);
      signal.throwIfAborted();
      this.#step(id, 'start');
      await this.#run(adb, id, job, root, program);
      this.#say(id, { state: 'on', version });
      void this.#deps.look(id);
      return true;
    });
  }

  /** Whether one that Forja started is running there. */
  runs(id: string): boolean {
    return this.#states.get(id)?.state === 'on';
  }

  /** Also gives up what is being done. Resolves once there is nothing of ours left there. */
  async stop(id: string): Promise<void> {
    const job = this.#jobs.get(id);
    if (!job) {
      if (this.#states.delete(id)) this.#changed();
      return;
    }
    await (job.over ??= this.#end(id, job, job.held));
  }

  /** Until it is over, nothing else is done there: a new one would find the port in use. */
  async #end(id: string, job: Job, held: Held | undefined): Promise<void> {
    job.given.abort();
    if (held) {
      this.#step(id, 'stop');
      await held.stop(STOP_MS);
      // Until it is seen that it is gone, the panel would say that it is of somebody else.
      await settlesWithin(this.#deps.look(id), LOOK_MS);
    }
    this.#jobs.delete(id);
    this.#states.delete(id);
    this.#changed();
  }

  async stopAll(): Promise<void> {
    await Promise.all([...new Set([...this.#jobs.keys(), ...this.#states.keys()])].map((id) => this.stop(id)));
  }

  /** One thing at a time in each device. `run` says true if it goes on: the server is there. */
  async #work(id: string, run: (job: Job) => Promise<boolean | undefined>): Promise<void> {
    if (this.#jobs.has(id)) return;
    const job: Job = { given: new AbortController(), ended: false };
    this.#jobs.set(id, job);
    try {
      if ((await run(job)) === true) return;
      if (job.over) return;
      this.#jobs.delete(id);
      this.#states.delete(id);
    } catch (e) {
      // Given up: whoever did it has said it already.
      if (job.over) return;
      if (job.held) await job.held.stop(STOP_MS);
      if (this.#jobs.get(id) !== job) return; // stopped meanwhile
      this.#jobs.delete(id);
      const [why, detail] = e instanceof ServerError ? [e.why, e.message] : (['start', messageOf(e)] as const);
      this.#states.set(id, { state: 'failed', why, detail: printable(detail).trim().slice(0, 500) });
    }
    this.#changed();
  }

  /** The same file, or it is put there; those of before go. */
  async #copy(adb: AdbTool, id: string, file: ServerFile, signal: AbortSignal): Promise<string> {
    // It is going to run as root: it has to be what was looked at.
    if ((await sha256Of(file.path)) !== file.sha256) {
      this.#deps.files.forget(file);
      throw new ServerError('changed');
    }
    const program = `${FOLDER}${NAME}${file.sha256.slice(0, 16)}`;
    const same = async () => (await ask(adb, id, `sha256sum ${program}`, { signal, timeoutMs: 30_000 })).out.startsWith(file.sha256);
    if (!(await same())) {
      signal.throwIfAborted();
      await ask(adb, id, `rm -f ${FOLDER}${NAME}*`, { signal });
      const { ok, out } = await adb.push(id, file.path, program, signal);
      signal.throwIfAborted();
      if (!ok && GONE.test(out)) throw new ServerError('gone');
      if (!ok || !(await same())) {
        await adb.shell(id, `rm -f ${program}`);
        throw new ServerError('copy', lastLine(out));
      }
    }
    await ask(adb, id, `chmod 755 ${program}`, { signal });
    return program;
  }

  /** Frida only talks to a server of its same major version. */
  async #check(adb: AdbTool, id: string, file: ServerFile, program: string, signal: AbortSignal): Promise<string> {
    const { ok, out } = await ask(adb, id, `${program} --version`, { signal, timeoutMs: 20_000 });
    signal.throwIfAborted();
    const version = versionIn(out);
    if (version === null) {
      // Silent: it took too long, and nothing is known of it.
      if (!ok && out.trim() === '') throw new ServerError('start');
      // It is adb that failed: nor here.
      if (!ok && ADB_FAILED.test(out)) throw new ServerError('start', lastLine(out));
      this.#deps.files.forget(file);
      throw new ServerError('not-server', lastLine(out));
    }
    const here = this.#deps.version();
    if (here !== null && here.split('.')[0] !== version.split('.')[0]) {
      // It will never do: without it, the right one is offered.
      this.#deps.files.forget(file);
      throw new ServerError('other-version', version);
    }
    this.#deps.files.known(file, version);
    return version;
  }

  async #run(adb: AdbTool, id: string, job: Job, root: Root, program: string): Promise<void> {
    const command = holder(program);
    let said = '';
    let onEnd: () => void = () => undefined;
    const ended = new Promise<void>((done) => (onEnd = done));
    job.held = adb.hold(
      id,
      root === 'is' ? command : root === 'su -c' ? `su -c '${command}'` : `su 0 sh -c '${command}'`,
      (text) => {
        said = (said + text).slice(-4_000);
      },
      () => {
        job.ended = true;
        onEnd();
        this.#lost(id, job);
      },
    );
    const until = Date.now() + (this.#deps.startMs ?? START_MS);
    while (Date.now() < until && !job.ended) {
      const there = said.includes('forja-pid') && (await this.#deps.reaches(id));
      job.given.signal.throwIfAborted();
      if (there && !this.#gone(job)) return;
      await Promise.race([ended, new Promise((done) => setTimeout(done, POLL_MS))]);
    }
    if (GONE.test(said)) throw new ServerError('gone');
    const why = lastLine(said.replace(/^forja-.*$/gm, ''));
    throw new ServerError(/address already in use/i.test(said) ? 'port' : 'start', why);
  }

  /** Read again: it may have ended while Frida was asked. */
  #gone = (job: Job): boolean => job.ended;

  /** It was running, and nobody stopped it. */
  #lost(id: string, job: Job): void {
    if (job.over || this.#jobs.get(id) !== job || !this.runs(id)) return;
    this.#jobs.delete(id);
    this.#states.set(id, { state: 'failed', why: 'ended', detail: '' });
    this.#changed();
    void this.#deps.look(id);
  }

  #step(id: string, step: ServerStep): void {
    this.#say(id, { state: 'busy', step, done: 0, total: 0 });
  }

  #say(id: string, state: OwnServer): void {
    this.#states.set(id, state);
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}

/** What adb says, not the phone, when there is no phone any more. */
const GONE = /^(?:adb: |error: )+(?:device (?:'[^'\n]*' not found|offline)|no devices|closed)/m;
/** The rest of what adb says of itself. A program of the phone may begin with `error: ` too. */
const ADB_FAILED = /^(?:adb: |error: (?:protocol fault|closed|device |no devices|more than one|(?:cannot|could not|failed to) connect))/m;

async function ask(adb: AdbTool, id: string, command: string, options: ShellOptions): Promise<ShellAnswer> {
  const answer = await adb.shell(id, command, options);
  if (!answer.ok && GONE.test(answer.out)) throw new ServerError('gone');
  return answer;
}

/** How to be root there. Only asked when the user wants to start it: the phone may ask them. */
async function rootOf(adb: AdbTool, id: string, signal: AbortSignal): Promise<Root> {
  const options = { signal, timeoutMs: ROOT_MS };
  if ((await ask(adb, id, 'id -u', options)).out.trim() === '0') return 'is';
  const { out } = await ask(adb, id, `su -c 'id -u'`, options);
  if (lastLine(out) === '0') return 'su -c';
  signal.throwIfAborted();
  // The one of the emulators takes the user first, and nothing else.
  if (/invalid|unknown/i.test(out) && lastLine((await ask(adb, id, 'su 0 id -u', options)).out) === '0') return 'su 0';
  signal.throwIfAborted();
  const none = /not found|inaccessible|no such file/i.test(out);
  throw new ServerError(none ? 'no-root' : 'denied', none ? '' : lastLine(out));
}

const lastLine = (text: string): string => text.trim().split('\n').at(-1)?.trim() ?? '';

