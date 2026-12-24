// Assembles build/licenses/, which the package ships as resources/licenses (S1-12):
//
// - LICENSE and NOTICE: Forja's own.
// - THIRD-PARTY-NOTICES.txt: the npm packages bundled in the app's JavaScript, each with its
//   licence text, then the fonts. The packages come from build/bundled/*.json, written by the
//   bundledPackages plugin of electron.vite.config.ts: what ships, nothing more, nothing less.
// - engine/: the engine's notices (engine/licenses), jadx's NOTICE among them.
// - index.json: what the app's "About" lists (S3-10): each component, and where its licence
//   text is in the files above.
//
// Run it after `npm run build`. It is also the licence check (RNF-19): it fails if a bundled
// package is under a licence that is not allowed (licences.mjs), if it has no licence text
// (unless it is listed below with the reason), or if an engine library has none.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineComponents, joinEntries, licenceAllowed, missingFromIndex } from './licences.mjs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(app, '..');
const out = join(app, 'build', 'licenses');

/** Packages that ship without a licence file, and why nothing of theirs needs one. */
const WITHOUT_LICENCE_FILE = {
  'client-only': 'a marker package: its index.js, the only file bundled, is empty',
};

const OFL = 'SIL Open Font License 1.1';
const FONTS = [
  ['JetBrains Mono', OFL, 'OFL-JetBrains-Mono.txt', 'OFL-1.1'],
  ['IBM Plex Sans', OFL, 'OFL-IBM-Plex.txt', 'OFL-1.1'],
  [
    'DejaVu Sans Mono',
    'Bitstream Vera licence; DejaVu changes in the public domain',
    'LICENSE-DejaVu.txt',
    'Bitstream-Vera',
  ],
];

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
  if (!licenceAllowed(meta.license)) {
    throw new Error(
      `${meta.name} ${meta.version}: licence ${JSON.stringify(meta.license ?? null)} is not allowed.`,
    );
  }
  const head = `${meta.name} ${meta.version} (${meta.license})`;
  const component = {
    id: `app:${meta.name}@${meta.version}`,
    group: 'app',
    name: meta.name,
    version: meta.version,
    licence: meta.license,
  };
  if (licence.length === 0) {
    const why = WITHOUT_LICENCE_FILE[meta.name];
    if (!why) throw new Error(`${meta.name} ${meta.version} has no licence file: check it by hand.`);
    return { component, text: `${head}\nNo licence file in the package: ${why}.\n` };
  }
  const texts = [...licence, ...notice].map((f) => readFileSync(join(app, dir, f), 'utf8').trim());
  return { component, text: `${head}\n\n${texts.join('\n\n')}\n` };
}

const packages = bundledPackages().map(packageNotice);
const fonts = FONTS.map(([name, licence, file, spdx]) => {
  const text = readFileSync(join(app, 'src/renderer/src/assets/fonts', file), 'utf8').trim();
  return {
    component: { id: `font:${name}`, group: 'font', name, version: null, licence: spdx },
    text: `${name} (${licence})\n\n${text}\n`,
  };
});

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'engine'), { recursive: true });
copyFileSync(join(repo, 'LICENSE'), join(out, 'LICENSE'));
copyFileSync(join(repo, 'NOTICE'), join(out, 'NOTICE'));
for (const f of readdirSync(join(repo, 'engine', 'licenses'))) {
  if (f.endsWith('.txt')) copyFileSync(join(repo, 'engine', 'licenses', f), join(out, 'engine', f));
}

const header =
  `Forja: third-party software in the app\n${'='.repeat(38)}\n\n` +
  'The app bundles, in its JavaScript, the npm packages below, each followed by its licence;\n' +
  'then the fonts it ships. The engine\'s libraries are in engine/THIRD-PARTY-NOTICES.txt,\n' +
  'the JRE\'s licences in the engine/jre/legal folder of the app, and Electron\'s and\n' +
  'Chromium\'s in LICENSE.electron.txt and LICENSES.chromium.html beside its executable.\n';
const entries = [...packages, ...fonts];
const { text, spans } = joinEntries(header, entries.map((e) => e.text));
writeFileSync(join(out, 'THIRD-PARTY-NOTICES.txt'), text);

const read = (file) => readFileSync(join(out, file), 'utf8');
const whole = (file) => ({ file, from: 0, to: read(file).length });
const components = [
  ...['LICENSE', 'NOTICE'].map((name) => ({
    id: `forja:${name}`,
    group: 'forja',
    name,
    version: null,
    licence: 'Apache-2.0',
    parts: [whole(name)],
  })),
  ...entries.map((e, i) => ({
    ...e.component,
    parts: [{ file: 'THIRD-PARTY-NOTICES.txt', ...spans[i] }],
  })),
  ...engineComponents(read('engine/THIRD-PARTY-NOTICES.txt'), {
    licence: read('LICENSE').length,
    jadxNotice: read('engine/jadx-NOTICE.txt').length,
  }),
];
// Two copies of one version are one row.
const listed = [...new Map(components.map((c) => [c.id, c])).values()];
const missing = missingFromIndex(packages.map((p) => p.component), listed);
if (missing.length > 0) throw new Error(`Missing from the licence index: ${missing.join(', ')}`);
writeFileSync(join(out, 'index.json'), `${JSON.stringify({ format: 1, components: listed }, null, 2)}\n`);
console.log(
  `third-party-notices: ${String(packages.length)} packages, ${String(fonts.length)} fonts, ` +
    `${String(listed.length)} components → ${out}`,
);
