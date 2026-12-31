import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { delimiter, join } from 'node:path';
import type { PanelDevice } from '@shared/frida';
import { messageOf, printable, settlesWithin } from '../child';
import { find } from './locate';

export interface Phone {
  readonly id: string;
  readonly link: PanelDevice['link'];
}

export interface ShellAnswer {
  readonly ok: boolean;
  readonly out: string;
  /** It took too long, and was cut. */
  readonly late?: boolean;
}

export interface Watch {
  stop(): void;
}

/** What the panel needs of adb. */
export interface AdbTool {
  /** False if there is no adb on this computer. */
  readonly there: boolean;
  /** Says which phones there are now, and each time that changes, until it is stopped or ends. */
  watch(onPhones: (phones: Phone[]) => void, onEnd: (why: string) => void): Watch;
  /** Runs a command of ours on the phone: nothing of the APK or the phone goes in it unchecked. */
  shell(id: string, command: string, options?: ShellOptions): Promise<ShellAnswer>;
  /** Copies a file of this computer to the phone. */
  push(id: string, from: string, to: string, signal: AbortSignal): Promise<ShellAnswer>;
  /** Puts an app in the phone, over the same one if it is there. The path has to end in `.apk`. */
  install(id: string, apk: string, signal: AbortSignal): Promise<ShellAnswer>;
  /** Takes an app out of the phone, with its data. The name has to be checked. */
  uninstall(id: string, name: string): Promise<ShellAnswer>;
  /** Runs a command that goes on until its input ends: with `stop`, or with this process gone. */
  hold(id: string, command: string, onText: (text: string) => void, onEnd: () => void): Held;
}

export interface ShellOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface Held {
  /** Ends its input, and resolves once it is over; after `ms` it is cut. */
  stop(ms: number): Promise<void>;
}

/** Beside the PATH: where Android's own tools leave it. */
export function findAdb(env: NodeJS.ProcessEnv, home: string): string | undefined {
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(home, 'Android', 'Sdk')];
  return find('adb', [
    ...(env.PATH ?? '').split(delimiter),
    ...sdks.flatMap((sdk) => (sdk ? [join(sdk, 'platform-tools')] : [])),
  ]);
}

const SHELL_TIMEOUT_MS = 5_000;
/** A server takes 100 MB, and a cable may be slow. */
const PUSH_TIMEOUT_MS = 5 * 60_000;
/** The phone may ask its owner first, or check the app for long. */
const INSTALL_TIMEOUT_MS = 10 * 60_000;
const UNINSTALL_TIMEOUT_MS = 2 * 60_000;
const MAX_ANSWER = 256 * 1024;

/**
 * Runs `track-devices` in place of this shell, and leaves one waiting for the input to end: that is
 * Forja stopping it, or gone, killed too. adb itself does not notice, and would stay for ever (#237).
 * If adb ended first, that shell has another parent, and the number may be of another process.
 */
const WATCH = `exec 3<&0
{
  read -r _
  read -r _ _ _ parent _ </proc/self/stat
  [ "$parent" = $$ ] && kill $$
} <&3 >/dev/null 2>&1 &
exec "$0" track-devices 3<&- </dev/null`;

export class Adb implements AdbTool {
  readonly #path: string | undefined;

  constructor(path: string | undefined) {
    this.#path = path;
  }

  get there(): boolean {
    return this.#path !== undefined;
  }

  watch(onPhones: (phones: Phone[]) => void, onEnd: (why: string) => void): Watch {
    let live = true;
    const end = (why: string) => {
      if (live) onEnd(why);
      live = false;
    };
    // It waits for adb to say something: nobody asks it again and again.
    const child: ChildProcessWithoutNullStreams = spawn(
      '/bin/sh',
      ['-c', WATCH, this.#path ?? ''],
      { stdio: 'pipe' },
    );
    const read = phoneReader(
      (phones) => {
        if (live) onPhones(phones);
      },
      () => {
        end('adb said something that is not a list of devices.');
        child.kill();
      },
    );
    let said = '';
    child.stdin.on('error', () => undefined);
    child.stdout.on('data', read);
    child.stderr.on('data', (chunk: Buffer) => {
      said = (said + chunk.toString('utf8')).slice(-2_000);
    });
    child.on('error', (e) => {
      end(messageOf(e));
    });
    child.on('close', (code) => {
      // The shell's own: it could not run it.
      if (code === 126 || code === 127) end('adb could not be run.');
      else end(printable(said.trim().split('\n').at(-1) ?? '') || 'adb stopped.');
    });
    return {
      stop: () => {
        live = false;
        child.kill();
      },
    };
  }

  shell(id: string, command: string, options: ShellOptions = {}): Promise<ShellAnswer> {
    return this.#run(['-s', id, 'shell', command], { timeoutMs: SHELL_TIMEOUT_MS, ...options });
  }

  push(id: string, from: string, to: string, signal: AbortSignal): Promise<ShellAnswer> {
    return this.#run(['-s', id, 'push', from, to], { timeoutMs: PUSH_TIMEOUT_MS, signal });
  }

  install(id: string, apk: string, signal: AbortSignal): Promise<ShellAnswer> {
    // `-t`: also one made only for testing, as those that Android Studio leaves.
    return this.#run(['-s', id, 'install', '-r', '-t', apk], { timeoutMs: INSTALL_TIMEOUT_MS, signal });
  }

  uninstall(id: string, name: string): Promise<ShellAnswer> {
    return this.#run(['-s', id, 'uninstall', name], { timeoutMs: UNINSTALL_TIMEOUT_MS });
  }

  hold(id: string, command: string, onText: (text: string) => void, onEnd: () => void): Held {
    const child = spawn(this.#path ?? '', ['-s', id, 'shell', command], { stdio: 'pipe' });
    const { promise: over, resolve: markOver } = Promise.withResolvers<undefined>();
    const hear = (chunk: Buffer) => {
      onText(chunk.toString('utf8'));
    };
    child.stdin.on('error', () => undefined);
    child.stdout.on('data', hear);
    child.stderr.on('data', hear);
    child.on('error', (e) => {
      onText(messageOf(e));
    });
    child.on('close', () => {
      markOver(undefined);
      onEnd();
    });
    return {
      stop: async (ms) => {
        // A line, too: an old adb does not say that the input has ended.
        child.stdin.end('\n');
        if (await settlesWithin(over, ms)) return;
        child.kill('SIGKILL');
        await over;
      },
    };
  }

  #run(args: string[], { timeoutMs, signal }: ShellOptions): Promise<ShellAnswer> {
    return new Promise((resolve) => {
      execFile(
        this.#path ?? '',
        args,
        { timeout: timeoutMs, signal, maxBuffer: MAX_ANSWER, encoding: 'utf8' },
        (error, out, err) => {
          const late = error?.killed === true && signal?.aborted !== true;
          resolve({ ok: error === null, out: out + err, ...(late && { late }) });
        },
      ).stdin?.end();
    });
  }
}

const MAX_LIST = 0xffff;
const MAX_PHONES = 100;

/** Reads what `adb track-devices` writes: four hexadecimal digits with a length, and the list. */
export function phoneReader(
  onPhones: (phones: Phone[]) => void,
  onWrong: () => void,
): (chunk: Buffer) => void {
  let kept = Buffer.alloc(0);
  let wrong = false;
  return (chunk) => {
    if (wrong) return;
    kept = Buffer.concat([kept, chunk]);
    while (kept.length >= 4) {
      const digits = kept.toString('latin1', 0, 4);
      if (!/^[\da-f]{4}$/i.test(digits)) {
        wrong = true;
        onWrong();
        return;
      }
      const end = 4 + Math.min(Number.parseInt(digits, 16), MAX_LIST);
      if (kept.length < end) return;
      onPhones(phonesIn(kept.toString('utf8', 4, end)));
      kept = kept.subarray(end);
    }
  };
}

function phonesIn(list: string): Phone[] {
  const phones = new Map<string, Phone>();
  for (const line of list.split('\n')) {
    const [id = '', state] = line.split('\t');
    if (state === undefined) continue;
    // Shown, and given to adb as an argument of its own, never through a shell. Some are odd:
    // `????????????` without permission, `adb-XX (2)._adb-tls-connect._tcp` by Wi-Fi.
    if (!/^[^\p{C}\p{Zl}\p{Zp}]{1,200}$/u.test(id) || id.startsWith('-')) continue;
    phones.set(id, { id, link: linkOf(state) });
    if (phones.size === MAX_PHONES) break;
  }
  return [...phones.values()];
}

function linkOf(state: string): PanelDevice['link'] {
  if (state === 'device') return 'ready';
  if (state === 'unauthorized') return 'unauthorized';
  if (state.startsWith('no permissions')) return 'forbidden';
  return 'offline'; // also one that is starting, or in recovery
}
