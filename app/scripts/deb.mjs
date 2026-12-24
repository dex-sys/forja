// Builds release/forja_<version>_amd64.deb from release/linux-unpacked, the folder the AppImage
// is made of (S3-09). Our own, not electron-builder's `deb` target, which downloads fpm while it
// builds and makes chrome-sandbox SUID root. Needs dpkg-deb; downloads nothing.
//
// `npm run dist` runs it after electron-builder. SOURCE_DATE_EPOCH sets the package's date.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  PACKAGE,
  controlFile,
  debFile,
  debVersion,
  debianChangelog,
  fileMode,
  installedSize,
  md5sumsFile,
  metainfo,
} from './deb-control.mjs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(app, 'release');
const unpacked = join(release, 'linux-unpacked');
const packaging = join(app, 'packaging');
const sources = join(packaging, 'deb');

if (!existsSync(join(unpacked, PACKAGE))) {
  throw new Error('release/linux-unpacked is missing: build it first (npm run dist)');
}

const { version: npmVersion, homepage } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
const version = debVersion(npmVersion);
const epoch = process.env.SOURCE_DATE_EPOCH;
const date = epoch ? new Date(Number(epoch) * 1000) : new Date();

const root = mkdtempSync(join(release, 'deb-'));
try {
  const at = (path) => join(root, path);
  const dir = (path) => {
    if (path === '.' || existsSync(at(path))) return;
    dir(dirname(path));
    mkdirSync(at(path));
    chmodSync(at(path), 0o755); // Whatever the umask.
  };
  const put = (path, content, mode = 0o644) => {
    dir(dirname(path));
    writeFileSync(at(path), content);
    chmodSync(at(path), mode);
  };
  const copy = (from, path) => {
    const stat = lstatSync(from);
    if (stat.isDirectory()) {
      dir(path);
      for (const name of readdirSync(from)) copy(join(from, name), join(path, name));
    } else if (stat.isSymbolicLink()) {
      dir(dirname(path));
      symlinkSync(readlinkSync(from), at(path));
    } else {
      dir(dirname(path));
      copyFileSync(from, at(path));
      chmodSync(at(path), fileMode(stat.mode));
    }
  };
  const source = (name) => readFileSync(join(sources, name), 'utf8');

  chmodSync(root, 0o755); // mkdtemp makes it 700, and it is the package's `./`.
  copy(unpacked, 'opt/Forja');
  dir('usr/bin');
  symlinkSync('/opt/Forja/forja', at('usr/bin/forja'));
  put('usr/share/applications/forja.desktop', source('forja.desktop'));
  copy(join(packaging, 'icon.png'), 'usr/share/icons/hicolor/512x512/apps/forja.png');
  copy(join(packaging, 'icon.svg'), 'usr/share/icons/hicolor/scalable/apps/forja.svg');
  put(
    'usr/share/metainfo/io.github.dex_sys.forja.metainfo.xml',
    metainfo(source('io.github.dex_sys.forja.metainfo.xml'), { version, date }),
  );
  put('usr/share/forja/apparmor-profile', source('apparmor-profile'));
  put('usr/share/doc/forja/copyright', source('copyright'));
  // Level 9 and no name nor time in the header, as `gzip -9n`.
  put('usr/share/doc/forja/changelog.gz', gzipSync(debianChangelog({ version, date, homepage }), { level: 9 }));

  const entries = readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    const type = entry.isFile() ? 'file' : 'other';
    return { type, path: relative(root, path), size: lstatSync(path).size };
  });
  const files = entries
    .filter((e) => e.type === 'file')
    .map((e) => ({ path: e.path, md5: createHash('md5').update(readFileSync(at(e.path))).digest('hex') }));

  put('DEBIAN/control', controlFile({ version, size: installedSize(entries), homepage }));
  put('DEBIAN/md5sums', md5sumsFile(files));
  for (const script of ['postinst', 'prerm', 'postrm']) put(`DEBIAN/${script}`, source(script), 0o755);
  put('DEBIAN/triggers', source('triggers'));

  const deb = join(release, debFile(npmVersion));
  // xz: every dpkg reads it. root:root without being root.
  execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '--build', root, deb], { stdio: 'inherit' });
} finally {
  rmSync(root, { recursive: true, force: true });
}
