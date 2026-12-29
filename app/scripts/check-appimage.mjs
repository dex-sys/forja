// Fails if the AppImage carries something the licence notices do not cover (RNF-19, #170):
// electron-builder adds files of its own to it. The .deb is made from linux-unpacked alone, whose
// binaries are checked here too. `npm run dist` runs it.
//
// Usage: node scripts/check-appimage.mjs [file.AppImage]
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unaccounted } from './licences.mjs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(app, 'release');
const { version } = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
const appimage = resolve(process.argv[2] ?? join(release, `Forja-${version}-x86_64.AppImage`));

/** Every file and link in `root`, by its path there. */
const walk = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => ({ path: relative(root, join(entry.parentPath, entry.name)), file: entry.isFile() }));

function isElf(path) {
  const start = Buffer.alloc(4);
  const fd = openSync(path);
  try {
    readSync(fd, start, 0, 4, 0);
  } finally {
    closeSync(fd);
  }
  return start.equals(Buffer.from('\x7fELF'));
}

// The runtime at its start, whose notices name this version (third-party-notices.mjs).
const RUNTIME = 'effcebc';
const said = spawnSync(appimage, ['--appimage-version'], { encoding: 'utf8' });
if (said.error) throw said.error;
if (!`${said.stdout}${said.stderr}`.includes(RUNTIME)) {
  throw new Error(`The AppImage's runtime is not ${RUNTIME}: check its licences and packaging/appimage.`);
}

const work = mkdtempSync(join(release, 'check-'));
try {
  execFileSync(appimage, ['--appimage-extract'], { cwd: work, stdio: 'ignore' });
  const root = join(work, 'squashfs-root');
  const found = walk(root);
  const binaries = found.filter((f) => f.file && isElf(join(root, f.path))).map((f) => f.path);
  if (!binaries.includes('forja')) throw new Error(`No app in ${appimage}`);
  for (const file of ['forja-frida.py', 'forja-talk.js']) {
    if (!found.some((f) => f.path === `resources/bridge/${file}`)) throw new Error(`No ${file} in ${appimage}`);
  }
  const left = unaccounted({
    files: found.map((f) => f.path),
    binaries,
    app: walk(join(release, 'linux-unpacked')).map((f) => f.path),
    electron: walk(join(app, 'node_modules', 'electron', 'dist')).map((f) => f.path),
  });
  if (left.length > 0) {
    throw new Error(`Not in the licence notices, and in the AppImage: ${left.join(', ')}`);
  }
  console.log(`check-appimage: ${String(found.length)} files, ${String(binaries.length)} binaries, all accounted for`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
