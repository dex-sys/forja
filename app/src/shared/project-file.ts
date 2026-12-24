// The project file (`.forja.json`, ADR-0004): its shape, its strict parser and its writer. A file
// may come from someone else, so everything in it is checked and limited; fields this version does
// not know are kept, and written back as they were.

export const PROJECT_FORMAT = 'forja-project';
export const FORMAT_VERSION = 1;
export const PROJECT_SUFFIX = '.forja.json';
export const MAX_PROJECT_BYTES = 20 * 1024 * 1024;
export const MAX_TABS = 200;
/** Of an id, a name, a path or a version. */
export const MAX_TEXT = 4096;
const MAX_POSITION = 1_000_000_000;
const MAX_DEPTH = 64;

export const TAB_KINDS = ['class', 'interface', 'enum', 'annotation', 'record', 'file'] as const;
export type TabKind = (typeof TAB_KINDS)[number];

export interface TabWork {
  /** The top-level class whose code the tab shows, or the file of the APK. */
  readonly node: string;
  readonly kind: TabKind;
  readonly name: string;
  readonly view: 'java' | 'smali';
  readonly fixed: boolean;
  /** Where the caret was, both from 1. */
  readonly line?: number;
  readonly column?: number;
}

export interface UiWork {
  readonly tabs: readonly TabWork[];
  /** Index in `tabs`. */
  readonly active: number | null;
}

export interface ProjectInput {
  /** Absolute, or relative to the project file's folder. */
  readonly path: string;
  readonly sha256: string;
  readonly size: number;
}

export interface CreatedWith {
  readonly app: string;
  readonly jadx: string;
  readonly protocol: string;
}

export interface ProjectFile {
  readonly format: typeof PROJECT_FORMAT;
  readonly formatVersion: number;
  readonly createdWith: CreatedWith;
  /** The first one is the APK. */
  readonly inputs: readonly [ProjectInput, ...unknown[]];
  readonly renames: readonly unknown[];
  readonly notes: readonly unknown[];
  readonly bookmarks: readonly unknown[];
  readonly ui: UiWork;
  readonly [unknownField: string]: unknown;
}

export type Refusal = 'damaged' | 'newer' | 'notAProject';

export type ParsedProject =
  | { readonly file: ProjectFile }
  | { readonly refused: Refusal; readonly detail: string };

/** From version N to N + 1; none yet. */
export type Migrations = Readonly<
  Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>
>;
export const MIGRATIONS: Migrations = {};

export const isProjectPath = (path: string): boolean => path.toLowerCase().endsWith(PROJECT_SUFFIX);

class Damaged extends Error {}

type Raw = Record<string, unknown>;

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

function object(v: unknown, what: string): Raw {
  if (!isObject(v)) throw new Damaged(`${what} is not an object`);
  return v;
}

function list(v: unknown, what: string, max = Number.MAX_SAFE_INTEGER): unknown[] {
  if (!Array.isArray(v)) throw new Damaged(`${what} is not a list`);
  if (v.length > max) throw new Damaged(`${what} has more than ${String(max)} entries`);
  return v as unknown[];
}

function text(v: unknown, what: string, min = 0): string {
  if (typeof v !== 'string' || v.length < min || v.length > MAX_TEXT || v.includes('\0')) {
    throw new Damaged(`${what} is not a valid text`);
  }
  return v;
}

function count(v: unknown, what: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) {
    throw new Damaged(`${what} is not a valid number`);
  }
  return v;
}

/** No key that could reach a prototype, and nothing nested without end. */
function checkTree(value: unknown): void {
  const pending: [unknown, number][] = [[value, 0]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [v, depth] = next;
    if (typeof v !== 'object' || v === null) continue;
    if (depth > MAX_DEPTH) throw new Damaged('it is nested too deeply');
    for (const [key, child] of Object.entries(v)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Damaged(`it has a field called ${key}`);
      }
      pending.push([child, depth + 1]);
    }
  }
}

function tabOf(v: unknown): TabWork {
  const raw = object(v, 'a tab');
  const kind = TAB_KINDS.find((k) => k === raw.kind);
  if (!kind) throw new Damaged('a tab is of no known kind');
  if (raw.view !== 'java' && raw.view !== 'smali') throw new Damaged('a tab has no known view');
  if (typeof raw.fixed !== 'boolean') throw new Damaged('a tab does not say if it is fixed');
  return {
    ...raw,
    node: text(raw.node, "a tab's node", 1),
    kind,
    name: text(raw.name, "a tab's name"),
    view: raw.view,
    fixed: raw.fixed,
    ...(raw.line !== undefined && { line: count(raw.line, 'a line', 1, MAX_POSITION) }),
    ...(raw.column !== undefined && { column: count(raw.column, 'a column', 1, MAX_POSITION) }),
  };
}

function uiOf(v: unknown): UiWork {
  const raw = object(v, 'ui');
  const tabs = list(raw.tabs, 'tabs', MAX_TABS).map(tabOf);
  const active =
    raw.active === null || raw.active === undefined
      ? null
      : count(raw.active, 'the active tab', 0, tabs.length - 1);
  return { ...raw, tabs, active };
}

const TAB_FIELDS = ['node', 'kind', 'name', 'view', 'fixed', 'line', 'column'];

/**
 * The `ui` the renderer sends: the same limits, and nothing but the fields it knows. `null` if it
 * is not one.
 */
export function parseUiWork(value: unknown): UiWork | null {
  try {
    const ui = uiOf(value);
    const only = (o: object, fields: readonly string[]) =>
      Object.keys(o).every((k) => fields.includes(k));
    if (!only(ui, ['tabs', 'active']) || !ui.tabs.every((t) => only(t, TAB_FIELDS))) return null;
    return ui;
  } catch (e) {
    if (e instanceof Damaged) return null;
    throw e;
  }
}

function inputOf(v: unknown): ProjectInput {
  const raw = object(v, 'the input');
  const sha256 = text(raw.sha256, 'its SHA-256');
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Damaged('its SHA-256 is not one');
  return { ...raw, path: text(raw.path, 'its path', 1), sha256, size: count(raw.size, 'its size') };
}

function fileOf(raw: Raw): ProjectFile {
  const [first, ...others] = list(raw.inputs, 'inputs');
  if (first === undefined) throw new Damaged('it names no APK');
  const made = object(raw.createdWith ?? {}, 'createdWith');
  return {
    ...raw,
    format: PROJECT_FORMAT,
    formatVersion: FORMAT_VERSION,
    createdWith: {
      ...made,
      app: text(made.app ?? '', 'createdWith.app'),
      jadx: text(made.jadx ?? '', 'createdWith.jadx'),
      protocol: text(made.protocol ?? '', 'createdWith.protocol'),
    },
    inputs: [inputOf(first), ...others],
    renames: list(raw.renames ?? [], 'renames'),
    notes: list(raw.notes ?? [], 'notes'),
    bookmarks: list(raw.bookmarks ?? [], 'bookmarks'),
    ui: uiOf(raw.ui ?? { tabs: [], active: null }),
  };
}

export function parseProjectFile(
  content: string,
  { version = FORMAT_VERSION, migrations = MIGRATIONS } = {},
): ParsedProject {
  if (content.length > MAX_PROJECT_BYTES) {
    return { refused: 'damaged', detail: 'it is larger than 20 MB' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch {
    return { refused: 'damaged', detail: 'it is not complete JSON' };
  }
  if (!isObject(raw) || raw.format !== PROJECT_FORMAT) {
    return { refused: 'notAProject', detail: '' };
  }
  const from = raw.formatVersion;
  if (typeof from !== 'number' || !Number.isSafeInteger(from) || from < 1) {
    return { refused: 'damaged', detail: 'it has no format version' };
  }
  if (from > version) return { refused: 'newer', detail: String(from) };
  try {
    checkTree(raw);
    let migrated = raw;
    for (let v = from; v < version; v++) {
      const migrate = migrations[v];
      if (!migrate) throw new Damaged(`there is no way from format ${String(v)}`);
      migrated = migrate(migrated);
    }
    return { file: fileOf(migrated) };
  } catch (e) {
    return { refused: 'damaged', detail: e instanceof Error ? e.message : String(e) };
  }
}

/** `value` with the known keys first, in this order, and the rest after them by name. */
function ordered(value: object, known: readonly string[]): Raw {
  const rank = (key: string) => {
    const at = known.indexOf(key);
    return at < 0 ? known.length : at;
  };
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : 1)),
  );
}

export function orderedUi(ui: UiWork): Raw {
  return ordered({ ...ui, tabs: ui.tabs.map((t) => ordered(t, TAB_FIELDS)) }, ['tabs', 'active']);
}

/** The text of the file: it goes to git, so the same project is always written the same way. */
export function serializeProject(file: ProjectFile): string {
  const [input, ...others] = file.inputs;
  const out = ordered(
    {
      ...file,
      createdWith: ordered(file.createdWith, ['app', 'jadx', 'protocol']),
      inputs: [ordered(input, ['path', 'sha256', 'size']), ...others],
      ui: orderedUi(file.ui),
    },
    [
      'format',
      'formatVersion',
      'createdWith',
      'inputs',
      'jadxOptions',
      'renames',
      'notes',
      'bookmarks',
      'ui',
    ],
  );
  return `${JSON.stringify(out, null, 2)}\n`;
}

export function newProject(input: ProjectInput, createdWith: CreatedWith): ProjectFile {
  return {
    format: PROJECT_FORMAT,
    formatVersion: FORMAT_VERSION,
    createdWith,
    inputs: [input],
    renames: [],
    notes: [],
    bookmarks: [],
    ui: { tabs: [], active: null },
  };
}

/** `now`, with the tabs of `kept` that it does not have before its own. */
export function joinUi(kept: UiWork, now: UiWork): UiWork {
  const open = new Set(now.tabs.map((t) => t.node));
  const room = Math.max(0, MAX_TABS - now.tabs.length);
  const before = kept.tabs.filter((t) => !open.has(t.node)).slice(0, room);
  return {
    ...kept,
    tabs: [...before, ...now.tabs],
    active: now.active === null ? null : now.active + before.length,
  };
}

/** `next` from the renderer, over what the file had: the fields only the file knows stay. */
export function mergeUi(old: UiWork, next: UiWork): UiWork {
  const before = new Map(old.tabs.map((t) => [t.node, t]));
  return {
    ...old,
    active: next.active,
    tabs: next.tabs.map((t) => {
      const kept: Raw = { ...before.get(t.node) };
      delete kept.line;
      delete kept.column;
      return { ...kept, ...t };
    }),
  };
}
