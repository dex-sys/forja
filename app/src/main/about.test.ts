import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHROMIUM_ID, Licences, parseLicenceArgs } from './about';

let dir: string;
const at = (...path: string[]) => join(dir, ...path);
const write = (path: string, text: string) => {
  mkdirSync(at(path, '..'), { recursive: true });
  writeFileSync(at(path), text);
};
const component = (id: string, file: string, from = 0, to = 100) => ({
  id,
  group: 'app',
  name: id,
  version: '1',
  licence: 'MIT',
  parts: [{ file, from, to }],
});
const index = (...components: unknown[]) => {
  write('licenses/index.json', JSON.stringify({ format: 1, components }));
};
const licences = () =>
  new Licences(
    {
      licenses: at('licenses'),
      jreLegal: at('jre'),
      electron: at('electron'),
      electronLicence: 'LICENSE',
    },
    { electron: '45', chromium: '150' },
  );

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'forja-about-'));
  write('secret', 'not a licence');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the licence inventory', () => {
  it('lists the index, the JRE’s files and Electron’s, and gives each text', async () => {
    write('licenses/all.txt', 'aaaa|bbbb');
    write('jre/java.base/LICENSE', 'the JRE licence');
    mkdirSync(at('jre/java.xml'));
    symlinkSync('../java.base/LICENSE', at('jre/java.xml/LICENSE'));
    write('electron/LICENSE', 'the Electron licence');
    write('electron/LICENSES.chromium.html', '<html>');
    index(component('app:a', 'all.txt', 5, 9), {
      ...component('app:b', 'all.txt'),
      parts: [
        { file: 'all.txt', from: 0, to: 4 },
        { file: 'all.txt', from: 5, to: 9 },
      ],
    });
    const found = licences();
    expect((await found.list())?.map((c) => c.id)).toEqual([
      'app:a',
      'app:b',
      'jre:java.base/LICENSE',
      'jre:java.xml/LICENSE',
      'electron:electron',
      CHROMIUM_ID,
    ]);
    expect(await found.text('app:a')).toBe('bbbb');
    expect(await found.text('app:b')).toMatch(/^aaaa\n\n-+\n\nbbbb$/);
    expect(await found.text('jre:java.xml/LICENSE')).toBe('the JRE licence');
    expect(await found.text('electron:electron')).toBe('the Electron licence');
    // Chromium's is named, not read; it is the only one shown in its folder.
    await expect(found.text(CHROMIUM_ID)).rejects.toThrow('No such licence');
    expect(await found.shippedFile(CHROMIUM_ID)).toBe(at('electron/LICENSES.chromium.html'));
    await expect(found.shippedFile('electron:electron')).rejects.toThrow('No such file');
    await expect(found.shippedFile('app:a')).rejects.toThrow('No such file');
  });

  it('reads nothing but what it lists', async () => {
    write('licenses/all.txt', 'text');
    index(component('app:a', 'all.txt'));
    const found = licences();
    for (const id of ['nope', '../secret', at('secret'), 'jre:../secret', '__proto__']) {
      await expect(found.text(id), id).rejects.toThrow('No such licence');
    }
  });

  it('does not follow an index or a link out of its folder', async () => {
    write('licenses/all.txt', 'text');
    symlinkSync(at('secret'), at('licenses/link.txt'));
    mkdirSync(at('jre/java.base'), { recursive: true });
    symlinkSync(at('secret'), at('jre/java.base/LICENSE'));
    index(component('app:up', '../secret'), component('app:link', 'link.txt'));
    const found = licences();
    await expect(found.text('app:up')).rejects.toThrow('Cannot read');
    await expect(found.text('app:link')).rejects.toThrow('Cannot read');
    expect((await found.list())?.map((c) => c.id)).toEqual(['app:up', 'app:link']);
  });

  it('gives no more than 1 MB', async () => {
    write('licenses/big.txt', 'x'.repeat(1024 * 1024 + 1));
    write('licenses/half.txt', 'x'.repeat(600 * 1024));
    const twice = { file: 'half.txt', from: 0, to: 600 * 1024 };
    index(component('app:big', 'big.txt'), { ...component('app:two', 'half.txt'), parts: [twice, twice] });
    await expect(licences().text('app:big')).rejects.toThrow('Cannot read');
    await expect(licences().text('app:two')).rejects.toThrow('too large');
  });

  it('is null with no folder, an unreadable index or another format', async () => {
    expect(await licences().list()).toBeNull();
    write('licenses/index.json', 'not JSON');
    expect(await licences().list()).toBeNull();
    write('licenses/index.json', '{"format":2,"components":[]}');
    expect(await licences().list()).toBeNull();
  });

  it('leaves out an entry that is not sound, and takes a JRE that is not there', async () => {
    index(component('app:a', 'a.txt'), { id: 'app:bad' }, component('app:neg', 'a.txt', -1, 2), null);
    expect((await licences().list())?.map((c) => c.id)).toEqual(['app:a']);
  });
});

describe('the arguments', () => {
  it('are one id', () => {
    expect(parseLicenceArgs(['app:a@1'])).toEqual(['app:a@1']);
    for (const args of [[], [1], [''], ['a', 'b'], ['a\0b'], ['x'.repeat(301)]]) {
      expect(() => parseLicenceArgs(args)).toThrow();
    }
  });
});
