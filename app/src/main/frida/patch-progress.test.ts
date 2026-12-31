import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APKTOOL_SAYS, lookAt, wholeOf } from './patch-progress';

/** What each says, in its order. */
const THREE = ['Baksmaling classes.dex...', 'Loading resource table...', 'Baksmaling classes2.dex...', 'Decoding value resources...', 'Decoding file resources...', 'Generating values XMLs...', 'Decoding AndroidManifest.xml with resources...', 'Copying original files...', 'Copying lib...'];
const TWO = ['Loading resource table...', 'Decoding file-resources...', 'Decoding values */* XMLs...', 'Decoding AndroidManifest.xml with resources...', 'Baksmaling classes.dex...', 'Copying assets and libs...'];
const seen = { said: '', built: 0, written: 0, size: 1000 };

describe('how far a patch is', () => {
  it.each([[THREE], [TWO]])('goes on with what apktool says as it takes the APK apart', (lines) => {
    let said = '';
    let last = wholeOf('copy', seen);
    for (const line of lines) {
      said += `I: ${line}\n`;
      const now = wholeOf('unpack', { ...seen, said });
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(last).toBeGreaterThan(0.1);
    expect(last).toBeLessThan(wholeOf('build', seen));
  });

  it('counts the files of code put together, and then what is written', () => {
    const said = `I: ${THREE.join('\nI: ')}\n`;
    const [none, one, two] = [0, 1, 2].map((built) => wholeOf('build', { ...seen, said, built })) as [number, number, number];
    expect(one - none).toBeCloseTo(two - one);
    // One kept among the assets is not looked for.
    expect(wholeOf('build', { ...seen, said: `${said}I: Baksmaling assets/plugin.dex...\n`, built: 2 })).toBe(two);
    const writing = (written: number) => wholeOf('build', { ...seen, said: `${said}I: Building apk file...\n`, built: 2, written });
    expect(writing(0)).toBeCloseTo(two);
    expect(writing(500)).toBeGreaterThan(two);
    // It may be larger than the original: the gadget is in it.
    expect(writing(5000)).toBe(writing(1000));
    expect(writing(5000)).toBeLessThanOrEqual(wholeOf('sign', seen));
    expect(wholeOf('sign', seen)).toBeLessThan(wholeOf('check', seen));
    expect(wholeOf('check', seen)).toBeLessThan(1);
  });

  describe('in its folder', () => {
    let room = '';
    beforeEach(() => {
      room = mkdtempSync(join(tmpdir(), 'forja-progress-'));
    });
    afterEach(() => {
      rmSync(room, { recursive: true, force: true });
    });

    it('sees nothing in an empty one, and what there is in one under way', async () => {
      expect(await lookAt(room, 7)).toEqual({ said: '', built: 0, written: 0, size: 7 });
      writeFileSync(join(room, APKTOOL_SAYS), 'I: x\n');
      const code = join(room, 'tmp', 'tmpab.apktemp', 'build', 'apk');
      mkdirSync(code, { recursive: true });
      for (const name of ['classes.dex', 'classes2.dex', 'resources.arsc']) writeFileSync(join(code, name), '');
      writeFileSync(join(room, 'tmp', 'tmpab.apktemp.objection.apk'), '12345');
      expect(await lookAt(room, 7)).toEqual({ said: 'I: x\n', built: 2, written: 5, size: 7 });
    });
  });
});
