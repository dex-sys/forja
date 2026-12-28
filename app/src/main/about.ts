// The licence inventory of "About Forja" (S3-10, RF-52): what build/licenses/index.json lists
// (scripts/third-party-notices.mjs; where the JRE's source is, too), plus the JRE's and Electron's
// files, read from fixed folders.
// The renderer names a component by its id, never by a path. Free of Electron, so it is tested.
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { LicenceComponent, LicenceGroup } from '@shared/about';

export interface LicenceFolders {
  /** Forja's licenses folder, with its index.json. */
  readonly licenses: string;
  /** The bundled JRE's `legal` folder. */
  readonly jreLegal: string;
  /** Where Electron's licence files are. */
  readonly electron: string;
  /** Their names there: `LICENSE` or `LICENSE.electron.txt`. */
  readonly electronLicence: string;
}

interface Part {
  readonly file: string;
  readonly from: number;
  readonly to: number;
}

interface Entry {
  readonly component: LicenceComponent;
  /** What to read, each inside `base`; empty for a file that is not shown. */
  readonly base: string;
  readonly parts: readonly (Part | { readonly file: string })[];
}

const CHROMIUM_FILE = 'LICENSES.chromium.html';
export const CHROMIUM_ID = 'electron:chromium';
const MAX_TEXT = 1024 * 1024;
const MAX_ID = 300;
const INDEX_GROUPS: readonly string[] = ['forja', 'app', 'font', 'engine', 'jre'];

/** `about:licence` and `about:show-in-folder` take one component id. */
export function parseLicenceArgs(args: readonly unknown[]): [string] {
  const [id] = args;
  if (args.length !== 1 || typeof id !== 'string') throw new Error('Expected one component id');
  if (id.length === 0 || id.length > MAX_ID || id.includes('\0')) {
    throw new Error('Invalid component id');
  }
  return [id];
}

/** The real path of a regular file of at most `MAX_TEXT` bytes inside `base`, links followed. */
async function fileInside(base: string, file: string): Promise<string | null> {
  try {
    const [root, real] = await Promise.all([realpath(base), realpath(join(base, file))]);
    const info = await stat(real);
    return real.startsWith(root + sep) && info.isFile() && info.size <= MAX_TEXT ? real : null;
  } catch {
    return null;
  }
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function indexEntry(value: unknown, base: string): Entry | null {
  const c = value as Record<string, unknown> | null;
  const version = c?.version;
  if (!c || !isText(c.id) || !isText(c.name) || !isText(c.licence) || !isText(c.group)) return null;
  if (!INDEX_GROUPS.includes(c.group) || (version !== null && !isText(version))) return null;
  if (!Array.isArray(c.parts) || c.parts.length === 0) return null;
  const parts = c.parts as readonly Part[];
  const sound = parts.every(
    (p) => isText(p.file) && Number.isInteger(p.from) && Number.isInteger(p.to) && p.from >= 0 && p.to >= p.from,
  );
  if (!sound) return null;
  const { id, name, licence } = c;
  const group = c.group as LicenceGroup;
  return { component: { id, group, name, version, licence }, base, parts };
}

/** The components of the index, or null if there is none that can be read. */
async function fromIndex(base: string): Promise<Entry[] | null> {
  const path = await fileInside(base, 'index.json');
  if (path === null) return null;
  try {
    const index = JSON.parse(await readFile(path, 'utf8')) as { format?: unknown; components?: unknown };
    if (index.format !== 1 || !Array.isArray(index.components)) return null;
    return index.components.flatMap((c) => indexEntry(c, base) ?? []);
  } catch {
    return null;
  }
}

/** One per file of jre/legal/<module>. jlink links equal files between modules. */
async function fromJre(base: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  const modules = await readdir(base, { withFileTypes: true }).catch(() => []);
  for (const module of modules.filter((m) => m.isDirectory()).map((m) => m.name).sort()) {
    const files = await readdir(join(base, module)).catch(() => []);
    for (const file of files.sort()) {
      if ((await fileInside(base, join(module, file))) === null) continue;
      entries.push({
        component: {
          id: `jre:${module}/${file}`,
          group: 'jre',
          name: `${module}/${file}`,
          version: null,
          licence: null,
        },
        base,
        parts: [{ file: join(module, file) }],
      });
    }
  }
  return entries;
}

export class Licences {
  constructor(
    private readonly folders: LicenceFolders,
    private readonly versions: { readonly electron: string; readonly chromium: string },
  ) {}

  private entries: Promise<Map<string, Entry> | null> | undefined;

  private load(): Promise<Map<string, Entry> | null> {
    // Kept once found: a missing inventory may be built while the app runs.
    this.entries ??= this.read().then((found) => {
      if (found === null) this.entries = undefined;
      return found;
    });
    return this.entries;
  }

  private async read(): Promise<Map<string, Entry> | null> {
    const { licenses, jreLegal, electron, electronLicence } = this.folders;
    const own = await fromIndex(licenses);
    if (own === null) return null;
    const all = [...own, ...(await fromJre(jreLegal))];
    if ((await fileInside(electron, electronLicence)) !== null) {
      all.push({
        component: {
          id: 'electron:electron',
          group: 'electron',
          name: 'Electron',
          version: this.versions.electron,
          licence: null,
        },
        base: electron,
        parts: [{ file: electronLicence }],
      });
    }
    // Chromium's is several megabytes of HTML: named, not read.
    if ((await this.chromiumFile()) !== null) {
      all.push({
        component: {
          id: CHROMIUM_ID,
          group: 'electron',
          name: 'Chromium',
          version: this.versions.chromium,
          licence: null,
          shippedAs: CHROMIUM_FILE,
        },
        base: electron,
        parts: [],
      });
    }
    return new Map(all.map((e) => [e.component.id, e]));
  }

  private async chromiumFile(): Promise<string | null> {
    const path = join(this.folders.electron, CHROMIUM_FILE);
    const info = await stat(path).catch(() => null);
    return info?.isFile() ? path : null;
  }

  /** The components, without their texts; null in a build with no inventory. */
  async list(): Promise<readonly LicenceComponent[] | null> {
    const entries = await this.load();
    return entries && [...entries.values()].map((e) => e.component);
  }

  /** The version of a library of the engine, as the inventory has it. */
  async engineVersion(name: string): Promise<string | null> {
    const all = await this.list();
    return all?.find((c) => c.group === 'engine' && c.name === name)?.version ?? null;
  }

  async text(id: string): Promise<string> {
    const entry = (await this.load())?.get(id);
    if (!entry || entry.parts.length === 0) throw new Error('No such licence text');
    const texts: string[] = [];
    for (const part of entry.parts) {
      const path = await fileInside(entry.base, part.file);
      if (path === null) throw new Error(`Cannot read the licence text of ${entry.component.name}`);
      const whole = await readFile(path, 'utf8');
      texts.push('from' in part ? whole.slice(part.from, part.to) : whole);
    }
    const text = texts.join(`\n\n${'-'.repeat(78)}\n\n`);
    if (text.length > MAX_TEXT) throw new Error('The licence text is too large to show');
    return text;
  }

  /** The one file the app shows in its folder: Chromium's. */
  async shippedFile(id: string): Promise<string> {
    const path = id === CHROMIUM_ID ? await this.chromiumFile() : null;
    if (path === null) throw new Error('No such file');
    return path;
  }
}
