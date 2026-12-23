// Assembles build/licenses/, which the package ships as resources/licenses (S1-12):
//
// - LICENSE and NOTICE: Forja's own.
// - THIRD-PARTY-NOTICES.txt: the npm packages bundled in the app's JavaScript, each with its
//   licence text, then the fonts. The packages come from build/bundled/*.json, written by the
//   bundledPackages plugin of electron.vite.config.ts: what ships, nothing more, nothing less.
// - engine/: the engine's notices (engine/licenses), jadx's NOTICE among them.
//
// Run it after `npm run build`. It fails if a bundled package has no licence text, unless it is
// listed below with the reason.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(app, '..');
const out = join(app, 'build', 'licenses');

/** Packages that ship without a licence file, and why nothing of theirs needs one. */
const WITHOUT_LICENCE_FILE = {
  'client-only': 'a marker package: its index.js, the only file bundled, is empty',
};

const OFL = 'SIL Open Font License 1.1';
const FONTS = [
  ['JetBrains Mono', OFL, 'OFL-JetBrains-Mono.txt'],
  ['IBM Plex Sans', OFL, 'OFL-IBM-Plex.txt'],
  ['DejaVu Sans Mono', 'Bitstream Vera licence; DejaVu changes in the public domain', 'LICENSE-DejaVu.txt'],
];

const rule = `\n${'-'.repeat(78)}\n\n`;

function bundledPackages() {
  const dirs = new Set();
  for (const target of ['main', 'preload', 'renderer']) {
    const file = join(app, 'build', 'bundled', `${target}.json`);
    if (!existsSync(file)) throw new Error(`${file} is missing: run npm run build first.`);
    for (const dir of JSON.parse(readFileSync(file, 'utf8'))) dirs.add(dir);
  }
  return [...dirs].sort();
}

function packageNotice(dir) {
  const meta = JSON.parse(readFileSync(join(app, dir, 'package.json'), 'utf8'));
  const files = readdirSync(join(app, dir)).sort();
  const licence = files.filter((f) => /^(licen[cs]e|copying)(\..*)?$/i.test(f));
  const notice = files.filter((f) => /^notice(\..*)?$/i.test(f));
  const head = `${meta.name} ${meta.version} (${meta.license ?? 'no licence declared'})`;
  if (licence.length === 0) {
    const why = WITHOUT_LICENCE_FILE[meta.name];
    if (!why) throw new Error(`${meta.name} ${meta.version} has no licence file: check it by hand.`);
    return `${head}\nNo licence file in the package: ${why}.\n`;
  }
  const texts = [...licence, ...notice].map((f) => readFileSync(join(app, dir, f), 'utf8').trim());
  return `${head}\n\n${texts.join('\n\n')}\n`;
}

const packages = bundledPackages();
const fonts = FONTS.map(([name, licence, file]) => {
  const text = readFileSync(join(app, 'src/renderer/src/assets/fonts', file), 'utf8').trim();
  return `${name} (${licence})\n\n${text}\n`;
});

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'engine'), { recursive: true });
copyFileSync(join(repo, 'LICENSE'), join(out, 'LICENSE'));
copyFileSync(join(repo, 'NOTICE'), join(out, 'NOTICE'));
for (const f of readdirSync(join(repo, 'engine', 'licenses'))) {
  if (f.endsWith('.txt')) copyFileSync(join(repo, 'engine', 'licenses', f), join(out, 'engine', f));
}
writeFileSync(
  join(out, 'THIRD-PARTY-NOTICES.txt'),
  [
    `Forja: third-party software in the app\n${'='.repeat(38)}\n\n` +
      'The app bundles, in its JavaScript, the npm packages below, each followed by its licence;\n' +
      'then the fonts it ships. The engine\'s libraries are in engine/THIRD-PARTY-NOTICES.txt,\n' +
      'the JRE\'s licences in the engine/jre/legal folder of the app, and Electron\'s and\n' +
      'Chromium\'s in LICENSE.electron.txt and LICENSES.chromium.html beside its executable.\n',
    ...packages.map(packageNotice),
    ...fonts,
  ].join(rule),
);
console.log(`third-party-notices: ${String(packages.length)} packages, ${String(fonts.length)} fonts → ${out}`);
