// Installs the Electron binary explicitly (.npmrc disables npm lifecycle scripts).
//
// 1. Official installer (`electron/install.js`): downloads, verifies checksums and unzips.
// 2. Linux-only fallback: the installer's extractor is a native module that dies with SIGILL
//    on CPUs without AVX2 (risk R-11, spike S1-03). The same zip is downloaded with
//    @electron/get, verified against `electron/checksums.json` and unzipped with `unzip`.
//
// Does nothing with ELECTRON_SKIP_BINARY_DOWNLOAD=1 (CI jobs that do not run Electron).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) {
  console.log('ensure-electron: ELECTRON_SKIP_BINARY_DOWNLOAD is set, nothing to install.');
  process.exit(0);
}

const require = createRequire(import.meta.url);
const electronDir = dirname(require.resolve('electron/package.json'));
const official = spawnSync(process.execPath, [join(electronDir, 'install.js')], { stdio: 'inherit' });
if (official.status === 0) process.exit(0);

const why = official.signal ?? `exit code ${official.status}`;
if (process.platform !== 'linux') {
  console.error(`ensure-electron: the official installer failed (${why}).`);
  process.exit(1);
}
console.warn(`ensure-electron: the official installer failed (${why}); using the unzip fallback.`);

const { downloadArtifact } = await import('@electron/get');
const { version } = require('electron/package.json');
const zip = await downloadArtifact({
  version,
  artifactName: 'electron',
  platform: 'linux',
  arch: process.arch,
  checksums: require('electron/checksums.json'),
});

const dist = join(electronDir, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
const unzip = spawnSync('unzip', ['-q', '-o', zip, '-d', dist], { stdio: 'inherit' });
if (unzip.error || unzip.status !== 0) {
  console.error('ensure-electron: could not unzip Electron; is `unzip` installed?');
  process.exit(1);
}
const types = join(dist, 'electron.d.ts');
if (existsSync(types)) renameSync(types, join(electronDir, 'electron.d.ts'));
writeFileSync(join(electronDir, 'path.txt'), 'electron');
console.log(`ensure-electron: Electron ${version} installed with the fallback.`);
