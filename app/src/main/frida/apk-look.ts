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
  /**
   * Its first screens have names of classes. `objection` makes a path of one: `/opt/x.Main` would be a
   * file outside of its folder.
   */
  readonly named: boolean;
  readonly internet: boolean;
  /** Something of it runs in a process that its Manifest names. */
  readonly processes: boolean;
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

/** Of Java, whole. */
const CLASS = /^[\p{L}\p{N}_$.-]+$/u;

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
      /^[ \t]*A: (?:android:)?isSplitRequired\(.*0xffffffff/m.test(manifest) ||
      /^[ \t]*A: (?:android:)?requiredSplitTypes\(/m.test(manifest) ||
      manifest.includes('"com.android.vending.splits.required"'),
    launcher: starting('launchable-activity: ').length > 0 || manifest.includes('"android.intent.category.LAUNCHER"'),
    named:
      starting('launchable-activity: ').every((l) => CLASS.test(/^launchable-activity: name='([^']*)'/.exec(l)?.[1] ?? '')) &&
      // Where `objection` looks if there is none. By its number: the name may be another in the APK, and
      // `apktool` writes the one of Android. A blank or a colon goes before its name, not in a link that
      // another attribute has.
      manifest
        .split('\n')
        .filter((l) => /\(0x01010202\)|[\s:]targetActivity[(=]/.test(l))
        .every((l) => CLASS.test(/^[^"]*"([^"]*)"(?: \(Raw: "[^"]*"\))?[ \t\r]*$/.exec(l)?.[1] ?? '')),
    internet: lines.some((l) => l.startsWith(`uses-permission: name='android.permission.INTERNET'`)),
    processes: hasProcesses(manifest),
    abis: natives.flatMap((l) => [...l.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '')),
  };
}

/** By the number of the attribute, whatever its name says: Android goes by it. And only where it counts. */
function hasProcesses(manifest: string): boolean {
  let component = false;
  for (const line of manifest.split('\n')) {
    const element = /^[ \t]*E: (\S+)/.exec(line)?.[1];
    if (element !== undefined) component = /^(?:application|activity|activity-alias|service|receiver|provider)$/.test(element);
    else if (component && /^[^"]*\(0x01010011\)/.test(line)) return true;
  }
  return false;
}

const lastLine = (text: string): string => printable(text.trim().split('\n').at(-1) ?? '').slice(0, 300);
