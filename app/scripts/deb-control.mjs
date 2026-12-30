// The pure part of deb.mjs: the text of the package's generated files.

/** What the app is called in the package: its name, its folder in /opt and its command. */
export const PACKAGE = 'forja';

// Worked out by hand from `objdump -p <binary> | grep NEEDED` over Electron's binaries and the
// bundled JRE, each library mapped to its package with `dpkg -S` (dpkg-shlibdeps is not on every
// machine). After an Electron or JDK upgrade, do it again: CI installs the package on a clean
// Debian 13 (scripts/release/verify-deb-in-debian.sh). The JRE's AWT and sound libraries (X11,
// fonts, images) are left out: the engine is headless and never loads them.
// `a | b`: the 64-bit time_t name of Debian 13 and Ubuntu 24.04, then the older one.
export const DEPENDS = [
  'libc6 (>= 2.25)', // libc.so.6, libm.so.6, libdl.so.2, libpthread.so.0, ld-linux
  'libgcc-s1', // libgcc_s.so.1
  'libstdc++6', // libstdc++.so.6 (JRE: libjvm.so)
  'zlib1g', // libz.so.1 (JRE: libjli.so, libzip.so)
  'libasound2t64 | libasound2', // libasound.so.2
  'libatk-bridge2.0-0t64 | libatk-bridge2.0-0', // libatk-bridge-2.0.so.0
  'libatk1.0-0t64 | libatk1.0-0', // libatk-1.0.so.0
  'libatspi2.0-0t64 | libatspi2.0-0', // libatspi.so.0
  'libcairo2', // libcairo.so.2
  'libcups2t64 | libcups2', // libcups.so.2
  'libdbus-1-3', // libdbus-1.so.3
  'libexpat1', // libexpat.so.1
  'libgbm1', // libgbm.so.1
  'libglib2.0-0t64 | libglib2.0-0', // libglib-2.0, libgobject-2.0, libgio-2.0
  'libgtk-3-0t64 | libgtk-3-0', // libgtk-3.so.0
  'libnspr4', // libnspr4.so
  'libnss3', // libnss3.so, libnssutil3.so, libsmime3.so
  'libpango-1.0-0', // libpango-1.0.so.0
  'libudev1', // libudev.so.1
  'libx11-6', // libX11.so.6
  'libxcb1', // libxcb.so.1
  'libxcomposite1', // libXcomposite.so.1
  'libxdamage1', // libXdamage.so.1
  'libxext6', // libXext.so.6
  'libxfixes3', // libXfixes.so.3
  'libxkbcommon0', // libxkbcommon.so.0
  'libxrandr2', // libXrandr.so.2
];

/** The npm version as a Debian one: a pre-release sorts before its release with `~`. */
export function debVersion(version) {
  const match = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) throw new Error(`Not a version this package can be given: ${version}`);
  const [, release, pre] = match;
  // A `-` would start a Debian revision, which a native package does not have.
  return pre === undefined ? release : `${release}~${pre.replaceAll('-', '.')}`;
}

/**
 * The package's file, by the npm version: GitHub changes a `~` in the name of a release's file, and
 * SHA256SUMS would no longer name it.
 */
export function debFile(version) {
  debVersion(version);
  return `${PACKAGE}_${version}_amd64.deb`;
}

/** The mode in the package of a file that had `mode`: never SUID, SGID nor writable by others. */
export function fileMode(mode) {
  return mode & 0o111 ? 0o755 : 0o644;
}

/** Installed-Size in KiB (Debian policy 5.6.20): files rounded up, 1 for anything else. */
export function installedSize(entries) {
  return entries.reduce((sum, e) => sum + (e.type === 'file' ? Math.ceil(e.size / 1024) : 1), 0);
}

export function controlFile({ version, size, homepage }) {
  return [
    `Package: ${PACKAGE}`,
    `Version: ${version}`,
    'Architecture: amd64',
    'Maintainer: The Forja Authors <noreply@github.com>',
    `Installed-Size: ${size}`,
    `Depends: ${DEPENDS.join(', ')}`,
    'Section: devel',
    'Priority: optional',
    `Homepage: ${homepage}`,
    'Description: Desktop frontend for the jadx decompiler',
    ' Forja reads Android apps decompiled by jadx: class tree, Java and smali,',
    ' definitions, usages, search and resources, all usable from the keyboard.',
    ' It brings its own Java runtime, has no telemetry, and downloads nothing',
    ' unless you ask.',
    '',
  ].join('\n');
}

/** DEBIAN/md5sums of the regular files, `path` relative to the root of the package. */
export function md5sumsFile(files) {
  return [...files]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map(({ md5, path }) => `${md5}  ${path}\n`)
    .join('');
}

/** A one-entry Debian changelog; the whole story is in CHANGELOG.md. */
export function debianChangelog({ version, date, homepage }) {
  // RFC 5322, as Debian wants it: toUTCString() but for the zone's name.
  const when = date.toUTCString().replace('GMT', '+0000');
  return [
    `${PACKAGE} (${version}) unstable; urgency=medium`,
    '',
    `  * Forja ${version}. See ${homepage}/blob/main/CHANGELOG.md`,
    '',
    ` -- The Forja Authors <noreply@github.com>  ${when}`,
    '',
  ].join('\n');
}

export function metainfo(template, { version, date }) {
  return template.replaceAll('@VERSION@', version).replaceAll('@DATE@', date.toISOString().slice(0, 10));
}
