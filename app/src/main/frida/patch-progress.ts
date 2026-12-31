// How far a patch is (#262). `objection` says little, so it is read from what `apktool` says and
// from the files it leaves. Each part weighs what it takes: measured with apps of 7 to 74 MB.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { PatchStep } from '@shared/frida';

/** In the folder of the patch: what `apktool` says, as it says it. */
export const APKTOOL_SAYS = 'apktool.txt';

/** Where each step ends, of 1. */
const UNPACK = 0.03;
const BUILD = 0.2;
const WRITE = 0.67;
const SIGN = 0.78;
const CHECK = 0.94;

/** How far taking it apart is once `apktool` says each: versions 2 and 3 do not say all the same. */
const UNPACKING: readonly (readonly [RegExp, number])[] = [
  [/Baksmaling|Loading resource table/, 0.05],
  [/Decoding values?\b/, 0.25],
  [/Decoding file/, 0.35],
  [/Generating values/, 0.45],
  [/Decoding AndroidManifest/, 0.55],
  [/Copying/, 0.9],
];

export interface Seen {
  /** All that `apktool` has said. */
  readonly said: string;
  /** Files of code already put together. */
  readonly built: number;
  /** Bytes there are of the new APK. */
  readonly written: number;
  /** Of the original. */
  readonly size: number;
}

/** From 0 to 1. */
export function wholeOf(step: PatchStep, { said, built, written, size }: Seen): number {
  switch (step) {
    case 'unpack': {
      const at = Math.max(0, ...UNPACKING.flatMap(([line, to]) => (line.test(said) ? [to] : [])));
      return UNPACK + at * (BUILD - UNPACK);
    }
    case 'build': {
      if (/Building apk file/i.test(said)) return WRITE + Math.min(1, written / Math.max(1, size)) * (SIGN - WRITE);
      // Only those of the root, which are the ones `lookAt` finds put together.
      const files = new Set(said.match(/Baksmaling [^\s/]+\.dex/g)).size;
      return BUILD + Math.min(1, built / Math.max(1, files)) * (WRITE - BUILD);
    }
    case 'sign':
      return SIGN;
    case 'check':
      return CHECK;
    default:
      return 0;
  }
}

/** What there is now in the folder of a patch. */
export async function lookAt(room: string, size: number): Promise<Seen> {
  const names = async (folder: string) => readdir(folder).catch((): string[] => []);
  const said = await readFile(join(room, APKTOOL_SAYS), 'utf8').catch(() => '');
  const temporary = join(room, 'tmp');
  const there = await names(temporary);
  const apart = there.find((name) => name.endsWith('.apktemp'));
  const code = apart === undefined ? [] : await names(join(temporary, apart, 'build', 'apk'));
  const made = there.find((name) => name.endsWith('.apktemp.objection.apk'));
  const written = made === undefined ? 0 : await stat(join(temporary, made)).then((s) => s.size, () => 0);
  return { said, built: code.filter((name) => name.endsWith('.dex')).length, written, size };
}
