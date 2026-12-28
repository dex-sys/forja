import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  engineComponents,
  joinEntries,
  jreOrigin,
  jreSourceNotice,
  licenceAllowed,
  missingFromIndex,
  RULE,
  unaccounted,
} from '../../scripts/licences.mjs';

const app = join(__dirname, '..', '..');
const repo = join(app, '..');
const read = (path: string) => readFileSync(path, 'utf8');

describe('the licence check', () => {
  it('allows the licences of the list, and no other', () => {
    for (const ok of ['MIT', 'ISC', '0BSD', 'Apache-2.0', 'OFL-1.1', 'BlueOak-1.0.0']) {
      expect(licenceAllowed(ok), ok).toBe(true);
    }
    for (const no of ['GPL-3.0', 'AGPL-3.0-only', 'UNLICENSED', 'SEE LICENSE IN LICENSE', 'mit', '']) {
      expect(licenceAllowed(no), no).toBe(false);
    }
  });

  it('takes one side of an OR and both of an AND', () => {
    expect(licenceAllowed('GPL-3.0 OR MIT')).toBe(true);
    expect(licenceAllowed('(MIT OR GPL-3.0)')).toBe(true);
    expect(licenceAllowed('GPL-3.0 OR LGPL-3.0')).toBe(false);
    expect(licenceAllowed('MIT AND ISC')).toBe(true);
    expect(licenceAllowed('MIT AND GPL-3.0')).toBe(false);
    expect(licenceAllowed('(GPL-3.0 OR MIT) AND Zlib')).toBe(true);
    expect(licenceAllowed('GPL-3.0 AND MIT OR ISC')).toBe(true);
    expect(licenceAllowed('GPL-3.0 AND (MIT OR ISC)')).toBe(false);
  });

  it('refuses a missing licence and a broken expression', () => {
    expect(licenceAllowed(undefined)).toBe(false);
    expect(licenceAllowed({ type: 'MIT' })).toBe(false);
    expect(licenceAllowed('(MIT')).toBe(false);
    expect(licenceAllowed('MIT MIT')).toBe(false);
    expect(licenceAllowed('Apache-2.0 WITH LLVM-exception')).toBe(false);
  });
});

describe('the offsets of a joined file', () => {
  it('give each text back exactly', () => {
    const entries = ['one\n', 'two, with ñ and 𝄞\n\nand more\n', ''];
    const { text, spans } = joinEntries('header\n', entries);
    expect(spans.map((s) => text.slice(s.from, s.to))).toEqual(entries);
    expect(text).toBe(['header\n', ...entries].join(RULE));
  });
});

describe('the engine rows', () => {
  const notices = read(join(repo, 'engine', 'licenses', 'THIRD-PARTY-NOTICES.txt'));
  const licence = read(join(repo, 'LICENSE'));
  const jadxNotice = read(join(repo, 'engine', 'licenses', 'jadx-NOTICE.txt'));
  const lengths = { licence: licence.length, jadxNotice: jadxNotice.length };
  const files: Record<string, string> = {
    LICENSE: licence,
    'engine/jadx-NOTICE.txt': jadxNotice,
    'engine/THIRD-PARTY-NOTICES.txt': notices,
  };
  const rows = engineComponents(notices, lengths);
  const textOf = (name: string) =>
    rows
      .find((r) => r.name === name)
      ?.parts.map((p) => files[p.file]?.slice(p.from, p.to))
      .join('\n') ?? '';

  it('are the 22 libraries of the table, each with its text', () => {
    expect(rows).toHaveLength(22);
    for (const row of rows) expect(textOf(row.name).length, row.name).toBeGreaterThan(200);
    expect(textOf('jadx-core')).toContain('Apache License');
    expect(textOf('jadx-core')).toContain('Copyright 2015, Skylot');
    expect(textOf('gson')).toBe(licence);
    expect(textOf('raung-common')).toMatch(/^raung \(MIT\)/);
    expect(textOf('smali-util')).toMatch(/^smali/);
    expect(textOf('asm')).toContain('INRIA');
    expect(textOf('org.eclipse.lsp4j.jsonrpc')).toContain('Eclipse Public License');
    expect(textOf('slf4j-api')).toContain('QOS.ch');
    expect(rows.find((r) => r.name === 'org.eclipse.lsp4j.jsonrpc')).toMatchObject({
      version: '1.0.0',
      licence: 'EPL-2.0 OR BSD-3-Clause (EDL-1.0)',
    });
  });

  it('fail for a library whose text cannot be found, and for a line it cannot read', () => {
    const table = (line: string) => `title\n\n${line}\n${RULE}raung (MIT)\n\ntext\n`;
    expect(() => engineComponents(table('a:b:1  MIT (other)'), lengths)).toThrow('a:b:1');
    expect(() => engineComponents(table('a:b:1  MIT'), lengths)).toThrow('a:b:1');
    expect(() => engineComponents(table('a:b:1 MIT (raung)'), lengths)).toThrow('Cannot read');
  });
});

describe('the source of the bundled JRE', () => {
  const release = (build: string) =>
    `JAVA_VERSION="25.0.5.1"\nMODULES="java.base"\nIMPLEMENTOR_VERSION="${build}"\n` +
    'SOURCE=".:git:1513e3f76ff3"\nSOURCE_REPO="https://github.com/adoptium/jdk25u.git"\n';

  it('is the archive of that very build', () => {
    const origin = jreOrigin(release('Temurin-25.0.5.1+2'));
    expect(origin).toEqual({
      version: '25.0.5.1+2',
      file: 'OpenJDK25U-jdk-sources_25.0.5.1_2.tar.gz',
      url:
        'https://github.com/adoptium/temurin25-binaries/releases/download/jdk-25.0.5.1%2B2/' +
        'OpenJDK25U-jdk-sources_25.0.5.1_2.tar.gz',
      repository: 'https://github.com/adoptium/jdk25u.git',
      commit: '1513e3f76ff3',
    });
    const notice = origin && jreSourceNotice(origin, '9.8.7');
    expect(notice).toContain('Eclipse Temurin 25.0.5.1+2\n');
    expect(notice).toContain('/dex-sys/forja/releases/tag/v9.8.7\n');
    expect(notice).toContain('commit 1513e3f76ff3 of');
  });

  it('is not known for another Java', () => {
    expect(jreOrigin('JAVA_VERSION="25.0.5.1"\nIMPLEMENTOR="Debian"\n')).toBeNull();
    expect(jreOrigin(release('Zulu25+1'))).toBeNull();
  });
});

describe('what the AppImage carries', () => {
  const app = ['forja', 'libffmpeg.so', 'resources/app.asar', 'resources/engine/jre/lib/server/libjvm.so'];
  const own = ['AppRun', '.DirIcon', 'forja.desktop', 'usr/share/icons/hicolor/512x512/apps/forja.png'];
  const binaries = ['forja', 'libffmpeg.so', 'resources/engine/jre/lib/server/libjvm.so'];
  const electron = ['electron', 'libffmpeg.so'];

  it('is the app, Electron, the JRE and what starts it', () => {
    expect(unaccounted({ files: [...app, ...own], binaries, app, electron })).toEqual([]);
  });

  it('is told when electron-builder or the app brings another library', () => {
    const lib = 'usr/lib/libindicator.so.7';
    const files = [...app, ...own, lib];
    expect(unaccounted({ files, binaries: [...binaries, lib], app, electron })).toEqual([lib]);
    const native = 'resources/addon.node';
    expect(
      unaccounted({ files: [...app, native], binaries: [...binaries, native], app: [...app, native], electron }),
    ).toEqual([native]);
  });
});

describe('the inventory', () => {
  it('knows which bundled package it lacks', () => {
    const listed = [{ id: 'app:a@1', group: 'app' }];
    const packages = [
      { name: 'a', version: '1' },
      { name: '@s/b', version: '2' },
    ];
    expect(missingFromIndex(packages, listed)).toEqual(['app:@s/b@2']);
  });

  // What `npm run build && npm run notices` left, if they ran.
  const index = join(app, 'build', 'licenses', 'index.json');
  const bundled = ['main', 'preload', 'renderer'].map((t) => join(app, 'build', 'bundled', `${t}.json`));
  it.skipIf(![index, ...bundled].every((f) => existsSync(f)))('lists every bundled package', () => {
    const dirs = bundled.flatMap((f) => JSON.parse(read(f)) as string[]);
    const packages = dirs.map(
      (dir) => JSON.parse(read(join(app, dir, 'package.json'))) as { name: string; version: string },
    );
    const { components } = JSON.parse(read(index)) as {
      components: { id: string; group: string }[];
    };
    expect(packages.length).toBeGreaterThan(5);
    expect(missingFromIndex(packages, components)).toEqual([]);
  });
});
