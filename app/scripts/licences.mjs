// The pure pieces of the licence inventory (S3-10, RF-52, RNF-19), used by
// third-party-notices.mjs and tested by src/main/licences.test.ts.

/** The licences an npm package may ship under. A new one is a decision, not a default. */
export const ALLOWED_LICENCES = [
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'Apache-2.0',
  'OFL-1.1',
  'Zlib',
  'CC0-1.0',
  'Unlicense',
  'BlueOak-1.0.0',
  'Python-2.0',
];

/**
 * Whether an SPDX expression is allowed: one side of an OR is enough, an AND needs both.
 * Anything else (WITH, "SEE LICENSE IN", a missing field) is not.
 */
export function licenceAllowed(expression) {
  if (typeof expression !== 'string') return false;
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  let broken = false;
  const either = () => {
    let ok = both();
    while (tokens[at] === 'OR') {
      at++;
      ok = both() || ok;
    }
    return ok;
  };
  const both = () => {
    let ok = one();
    while (tokens[at] === 'AND') {
      at++;
      ok = one() && ok;
    }
    return ok;
  };
  const one = () => {
    const token = tokens[at++];
    if (token === '(') {
      const ok = either();
      if (tokens[at++] !== ')') broken = true;
      return ok;
    }
    return ALLOWED_LICENCES.includes(token);
  };
  const ok = either();
  return ok && !broken && at === tokens.length;
}

export const RULE = `\n${'-'.repeat(78)}\n\n`;

/** `header` and the entries as one file, and where each entry is in it. */
export function joinEntries(header, entries) {
  let text = header;
  const spans = entries.map((entry) => {
    text += RULE;
    const from = text.length;
    text += entry;
    return { from, to: text.length };
  });
  return { text, spans };
}

/** The sections of a notices file between its rules, each with where it is. */
function sections(text) {
  const found = [];
  let from = 0;
  for (const part of text.split(RULE)) {
    found.push({ title: part.split('\n', 1)[0], from, to: from + part.length });
    from += part.length + RULE.length;
  }
  // The first is the table itself.
  return found.slice(1);
}

const COORDINATES = /^([\w.-]+):([\w.-]+):([\w.+-]+)\s{2,}(\S.*)$/;

/**
 * The engine's libraries, from the table of engine/licenses/THIRD-PARTY-NOTICES.txt: one
 * component per line, with where its licence text is. Throws for a library whose text cannot be
 * found. `lengths` are those of LICENSE and jadx-NOTICE.txt, taken whole.
 */
export function engineComponents(notices, lengths) {
  const table = notices.split(RULE, 1)[0];
  const texts = sections(notices);
  return table.split('\n').flatMap((line) => {
    // A line that looks like coordinates and is not read must not be left out in silence.
    if (!/^[\w.-]+:[\w.-]+:/.test(line)) return [];
    const match = COORDINATES.exec(line);
    if (!match) throw new Error(`Cannot read the engine's notices line: ${line}`);
    const [, group, name, version, column] = match;
    let licence;
    let parts;
    if (column === 'Apache-2.0' || column.startsWith("Apache-2.0, with jadx's NOTICE")) {
      licence = 'Apache-2.0';
      parts = [{ file: 'LICENSE', from: 0, to: lengths.licence }];
      if (column !== 'Apache-2.0') {
        parts.push({ file: 'engine/jadx-NOTICE.txt', from: 0, to: lengths.jadxNotice });
      }
    } else {
      // `MIT (raung)`: the licence, then the name that starts the title of its section.
      const named = /^(.*) \(([^()]+)\)$/.exec(column);
      const section =
        named && texts.find((s) => s.title.startsWith(named[2]) && /^\W/.test(s.title.slice(named[2].length)));
      if (!section) throw new Error(`No licence text for ${group}:${name}:${version} (${column})`);
      licence = named[1];
      parts = [{ file: 'engine/THIRD-PARTY-NOTICES.txt', from: section.from, to: section.to }];
    }
    return [{ id: `engine:${group}:${name}:${version}`, group: 'engine', name, version, licence, parts }];
  });
}

/** The bundled packages (`name` and `version`) that the index does not list. */
export function missingFromIndex(packages, components) {
  const listed = new Set(components.filter((c) => c.group === 'app').map((c) => c.id));
  return packages.map((p) => `app:${p.name}@${p.version}`).filter((id) => !listed.has(id));
}

/**
 * The JRE that ships and its source, from the `release` file of engine/server/build/jre: GPLv2
 * asks for the source of the very build that is distributed. Null if it is not Eclipse Temurin,
 * whose source we know where to find: such a build is for this computer only.
 */
export function jreOrigin(release) {
  const value = (key) => new RegExp(`^${key}="(.*)"$`, 'm').exec(release)?.[1] ?? null;
  const build = /^Temurin-((\d+)[\d.]*)\+(\d+)$/.exec(value('IMPLEMENTOR_VERSION') ?? '');
  if (!build) return null;
  const [, number, feature, count] = build;
  const version = `${number}+${count}`;
  const file = `OpenJDK${feature}U-jdk-sources_${number}_${count}.tar.gz`;
  const tag = encodeURIComponent(`jdk-${version}`);
  return {
    version,
    file,
    url: `https://github.com/adoptium/temurin${feature}-binaries/releases/download/${tag}/${file}`,
    repository: value('SOURCE_REPO'),
    commit: /git:([0-9a-f]+)/.exec(value('SOURCE') ?? '')?.[1] ?? null,
  };
}

/** The text that ships beside the JRE's licences: which build it is and where its source is. */
export function jreSourceNotice(origin, forja) {
  return (
    `Eclipse Temurin ${origin.version}\n\n` +
    'Forja includes a Java runtime made with jlink from this build of Eclipse Temurin (OpenJDK),\n' +
    'with no change to its code. It is under the GNU General Public License, version 2, with the Classpath\n' +
    'Exception; its licences are in the engine/jre/legal folder of the app.\n\n' +
    'Its complete source code is published with Forja, in the same place as its packages:\n\n' +
    `  https://github.com/dex-sys/forja/releases/tag/v${forja}\n` +
    `  ${origin.file}\n\n` +
    'Eclipse Adoptium publishes the same file:\n\n' +
    `  ${origin.url}\n` +
    (origin.repository && origin.commit
      ? `\nIt was built from commit ${origin.commit} of ${origin.repository}\n`
      : '')
  );
}

/** What electron-builder adds to the app's folder to make the AppImage. */
const APPIMAGE_OWN = [/^AppRun$/, /^\.DirIcon$/, /^forja\.(desktop|png|svg)$/, /^usr\/share\/icons\/[^.]+\/forja\.(png|svg)$/];

/**
 * What an AppImage carries that the notices do not cover: a file that is neither the app's nor one
 * of the few electron-builder adds, or a native binary that is neither Electron's nor the JRE's.
 * `files` are the paths in the AppImage, `binaries` those of them that are ELF, `app` the paths in
 * linux-unpacked and `electron` those in Electron's own folder.
 */
export function unaccounted({ files, binaries, app, electron }) {
  const ours = new Set(app);
  const theirs = new Set(electron);
  const known = (path) =>
    path === 'forja' || theirs.has(path) || path.startsWith('resources/engine/jre/');
  const extra = files.filter((path) => !ours.has(path) && !APPIMAGE_OWN.some((own) => own.test(path)));
  return [...new Set([...extra, ...binaries.filter((path) => !known(path))])].sort();
}
