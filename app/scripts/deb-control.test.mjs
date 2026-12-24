import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEPENDS,
  controlFile,
  debFile,
  debVersion,
  debianChangelog,
  fileMode,
  installedSize,
  md5sumsFile,
  metainfo,
} from './deb-control.mjs';

const read = (name) => readFileSync(new URL(`../packaging/deb/${name}`, import.meta.url), 'utf8');
const homepage = 'https://github.com/dex-sys/forja';

describe('the .deb', () => {
  it('gives a pre-release a version that sorts before the release', () => {
    expect(debVersion('0.3.0')).toBe('0.3.0');
    expect(debVersion('0.3.0-beta.1')).toBe('0.3.0~beta.1');
    expect(debVersion('1.0.0-rc-2')).toBe('1.0.0~rc.2');
    for (const bad of ['', 'v1.0.0', '1.0', '1.0.0+build', '1.0.0\nDepends: x']) {
      expect(() => debVersion(bad)).toThrow();
    }
  });

  it('names the file as GitHub keeps it in a release', () => {
    expect(debFile('0.3.0')).toBe('forja_0.3.0_amd64.deb');
    expect(debFile('0.3.0-beta.1')).toBe('forja_0.3.0-beta.1_amd64.deb');
    expect(() => debFile('0.3.0/../x')).toThrow();
  });

  it('has an AppArmor profile of its own name, not one the user may have written', () => {
    const own = '/etc/apparmor.d/io.github.dex-sys.forja';
    for (const script of ['postinst', 'prerm', 'postrm']) {
      const paths = read(script).match(/\/etc\/apparmor\.d\/[\w.-]+/g) ?? [];
      expect(new Set(paths.filter((p) => !p.endsWith('/abi')))).toEqual(new Set([own]));
    }
    expect(read('apparmor-profile')).toContain('\nprofile io.github.dex-sys.forja /opt/Forja/forja ');
  });

  it('never keeps SUID, SGID or write access for others', () => {
    expect(fileMode(0o104755)).toBe(0o755);
    expect(fileMode(0o102711)).toBe(0o755);
    expect(fileMode(0o100775)).toBe(0o755);
    expect(fileMode(0o100666)).toBe(0o644);
  });

  it('counts the installed size in KiB', () => {
    const entries = [
      { type: 'file', size: 1 },
      { type: 'file', size: 2048 },
      { type: 'file', size: 0 },
      { type: 'other', size: 4096 },
    ];
    expect(installedSize(entries)).toBe(4);
  });

  it('writes the control file, without personal data', () => {
    const control = controlFile({ version: '0.3.0~beta.1', size: 123, homepage });
    expect(control).toContain('Package: forja\nVersion: 0.3.0~beta.1\nArchitecture: amd64\n');
    expect(control).toContain('Maintainer: The Forja Authors <noreply@github.com>\n');
    expect(control).toContain('Installed-Size: 123\n');
    expect(control).toContain(`Depends: ${DEPENDS.join(', ')}\n`);
    expect(control.endsWith('\n')).toBe(true);
    // A blank line would end the paragraph: none but the final newline.
    expect(control.slice(0, -1).split('\n')).not.toContain('');
  });

  it('asks for the time_t names first, and for what Electron links to', () => {
    for (const dep of DEPENDS.filter((d) => d.includes('t64'))) {
      expect(dep).toMatch(/^(\S+)t64 \| \1$/);
    }
    for (const name of ['libgtk-3-0t64', 'libnss3', 'libasound2t64', 'libgbm1']) {
      expect(DEPENDS.some((d) => d.startsWith(name))).toBe(true);
    }
  });

  it('lists the md5sums in order', () => {
    expect(
      md5sumsFile([
        { path: 'usr/b', md5: 'bb' },
        { path: 'opt/Forja/a b', md5: 'aa' },
      ]),
    ).toBe('aa  opt/Forja/a b\nbb  usr/b\n');
  });

  it('dates the changelog and the metainfo', () => {
    const date = new Date('2026-12-24T10:30:00Z');
    expect(debianChangelog({ version: '0.3.0', date, homepage })).toContain(
      ' -- The Forja Authors <noreply@github.com>  Thu, 24 Dec 2026 10:30:00 +0000\n',
    );
    const xml = metainfo(read('io.github.dex_sys.forja.metainfo.xml'), { version: '0.3.0', date });
    expect(xml).toContain('<release version="0.3.0" date="2026-12-24"/>');
    expect(xml).not.toContain('@');
  });

  it('opens APKs from the menus, with one file and the sandbox on', () => {
    const entry = read('forja.desktop');
    expect(entry).toContain('\nExec=/opt/Forja/forja %f\n');
    expect(entry).toContain('\nMimeType=application/vnd.android.package-archive;\n');
    expect(entry).not.toContain('--no-sandbox');
  });

  it('keeps the maintainer scripts from making anything SUID or default', () => {
    for (const script of ['postinst', 'prerm', 'postrm']) {
      expect(read(script)).not.toMatch(/chmod|xdg-mime|no-sandbox|sysctl/);
    }
  });
});
