// Instala el binario de Electron de forma explícita (.npmrc desactiva los scripts de npm).
//
// 1. Instalador oficial (`electron/install.js`): descarga, verifica checksums y descomprime.
// 2. Respaldo solo en Linux: el extractor del instalador es un módulo nativo que cae con
//    SIGILL en CPUs sin AVX2 (riesgo R-11, spike S1-03). Se descarga igual con @electron/get,
//    que verifica el zip contra `electron/checksums.json`, y se descomprime con `unzip`.
//
// Con ELECTRON_SKIP_BINARY_DOWNLOAD=1 no hace nada (jobs de CI que no ejecutan Electron).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) {
  console.log('ensure-electron: ELECTRON_SKIP_BINARY_DOWNLOAD definido, no instalo nada.');
  process.exit(0);
}

const require = createRequire(import.meta.url);
const electronDir = dirname(require.resolve('electron/package.json'));
const official = spawnSync(process.execPath, [join(electronDir, 'install.js')], { stdio: 'inherit' });
if (official.status === 0) process.exit(0);

const why = official.signal ?? `código ${official.status}`;
if (process.platform !== 'linux') {
  console.error(`ensure-electron: el instalador oficial falló (${why}).`);
  process.exit(1);
}
console.warn(`ensure-electron: el instalador oficial falló (${why}); uso el respaldo con unzip.`);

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
  console.error('ensure-electron: no se pudo descomprimir; ¿está instalado `unzip`?');
  process.exit(1);
}
const types = join(dist, 'electron.d.ts');
if (existsSync(types)) renameSync(types, join(electronDir, 'electron.d.ts'));
writeFileSync(join(electronDir, 'path.txt'), 'electron');
console.log(`ensure-electron: Electron ${version} instalado con el respaldo.`);
