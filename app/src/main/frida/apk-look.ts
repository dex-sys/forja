// What has to be known of an APK before it is patched (S5-08), as `aapt` tells it.
import { execFile } from 'node:child_process';
import { printable } from '../child';

export interface ApkLook {
  /** Its package, as it is written there: nobody has checked it. */
  readonly id: string;
  readonly label: string;
  readonly version: string;
  /** It is only a part of an app: the rest is in other APKs. */
  readonly split: boolean;
  /** It has a screen to open it by: `objection` puts the gadget there. */
  readonly launcher: boolean;
  readonly internet: boolean;
  /** The processors it has libraries for. */
  readonly abis: readonly string[];
}

const LOOK_MS = 60_000;
const MAX_SAID = 64 * 1024 * 1024;

function say(aapt: string, args: readonly string[], env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(aapt, args, { timeout: LOOK_MS, signal, env, maxBuffer: MAX_SAID, encoding: 'utf8' }, (error, out, err) => {
      // `badging` fails after telling what is needed when only an icon is missing, for one.
      if (error && (error.killed || !out.startsWith('package: '))) reject(new Error(lastLine(err) || error.message));
      else resolve(out);
    });
  });
}

export async function lookAtApk(
  aapt: string,
  apk: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
): Promise<ApkLook> {
  const badging = await say(aapt, ['dump', 'badging', apk], env, signal);
  const manifest = await say(aapt, ['dump', 'xmltree', apk, 'AndroidManifest.xml'], env, signal);
  return readLook(badging, manifest);
}

export function readLook(badging: string, manifest: string): ApkLook {
  const lines = badging.split('\n');
  const starting = (start: string) => lines.filter((l) => l.startsWith(start));
  const natives = [...starting('native-code: '), ...starting('alt-native-code: ')];
  /** Without what `aapt` puts before a quote. */
  const plain = (text = '') => text.replace(/\\(['"\\])/g, '$1');
  const told = (name: string) =>
    plain(new RegExp(` ${name}='((?:[^'\\\\]|\\\\.)*)'`).exec(lines[0] ?? '')?.[1]);
  return {
    id: told('name'),
    label: plain(/^application-label:'(.*)'$/m.exec(badging)?.[1]),
    version: told('versionName'),
    split:
      / split='[^']/.test(lines[0] ?? '') ||
      /^\s*A: (?:android:)?isSplitRequired\(.*0xffffffff/m.test(manifest) ||
      /^\s*A: (?:android:)?requiredSplitTypes\(/m.test(manifest) ||
      manifest.includes('"com.android.vending.splits.required"'),
    launcher: starting('launchable-activity: ').length > 0 || manifest.includes('"android.intent.category.LAUNCHER"'),
    internet: lines.some((l) => l.startsWith(`uses-permission: name='android.permission.INTERNET'`)),
    abis: natives.flatMap((l) => [...l.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '')),
  };
}

const lastLine = (text: string): string => printable(text.trim().split('\n').at(-1) ?? '').slice(0, 300);
