// The JSON of a project (ADR-0004), inside a `.forja` (ADR-0011) or alone: its shape, its strict parser and its writer. A file
// may come from someone else, so everything in it is checked and limited; fields this version does
// not know are kept, and written back as they were.

import { nameProblem } from './java-name';
import { MAX_RENAMES } from './protocol';
import { MAX_FILTER_QUERY } from './tree';

export const PROJECT_FORMAT = 'forja-project';
/** The last one this version reads. It writes 2 only for a project with something of Frida's. */
export const FORMAT_VERSION = 2;
/** A project the user saves: one file with all of it (ADR-0011). */
export const PROJECT_SUFFIX = '.forja';
/** Its JSON alone, with a folder beside it: those of the profile, and those saved before 1.0.0. */
export const JSON_SUFFIX = '.forja.json';
export const MAX_PROJECT_BYTES = 20 * 1024 * 1024;
export const MAX_TABS = 200;
/** Of the tree nodes kept expanded: with thousands of rows, each step of bringing them back is felt. */
export const MAX_EXPANDED = 500;
/** Of an id, a name, a path or a version. */
export const MAX_TEXT = 4096;
/**
 * Of what a note, a bookmark or a name is on. Longer than any other text, for the methods with
 * many types; the same as the engine's for renames (`ProjectService.MAX_NODE_ID`).
 */
export const MAX_MARK_NODE = 70_000;
export const MAX_NOTES = 10_000;
export const MAX_NOTE_TEXT = 4000;
export const MAX_BOOKMARKS = 10_000;
export const MAX_BOOKMARK_NAME = 200;
/** Scripts of a project, and the bytes and name of one (ADR-0009). */
export const MAX_SCRIPTS = 500;
export const MAX_SCRIPT_BYTES = 1024 * 1024;
export const MAX_SCRIPT_NAME = 100;
const MAX_POSITION = 1_000_000_000;
/** The engine reads an offset as a Java `int`: one past it would fail the request of every mark. */
const MAX_OFFSET = 2_147_483_647;
const MAX_DEPTH = 64;
const MAX_VALUES = 1_000_000;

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
  /** The first line in sight, from 1 (S3-03). */
  readonly top?: number;
}

/** The class tree as it was left (S3-03). */
export interface TreeWork {
  /** Ids of the expanded nodes, parents before their children. */
  readonly expanded: readonly string[];
  readonly selected?: string;
  readonly filter?: string;
}

export interface UiWork {
  readonly tabs: readonly TabWork[];
  /** Index in `tabs`. */
  readonly active: number | null;
  readonly tree?: TreeWork;
}

/** A note on a symbol, or on an instruction of a method (S3-05). */
export interface Note {
  readonly id: string;
  /** The raw id of a class, a method or a field. */
  readonly node: string;
  /** The address of an instruction of the method; absent for the declaration. */
  readonly offset?: number;
  readonly text: string;
  /** ISO 8601, in UTC. */
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** A name the user gave a symbol (S3-01). */
export interface Rename {
  /** The raw id of a class, a method or a field, or the `renameId` of a parameter or variable. */
  readonly node: string;
  readonly name: string;
  /** The jadx that made the id of a `#var:` variable: another one may number them otherwise. */
  readonly jadx?: string;
}

/** What changed in the notes: those added or edited, whole, and the ids of those deleted. */
export interface NoteChange {
  readonly set: readonly Note[];
  readonly remove: readonly string[];
}

/** A bookmark on a symbol, or on an instruction of a method (S3-04): a note without words. */
export interface Bookmark {
  readonly id: string;
  readonly node: string;
  readonly offset?: number;
  readonly name?: string;
  readonly createdAt: string;
}

export interface BookmarkChange {
  readonly set: readonly Bookmark[];
  readonly remove: readonly string[];
}

/** A Frida script: a file of the project (ADR-0011). */
export interface Script {
  readonly id: string;
  /** Its name, with no folder. */
  readonly file: string;
  readonly enabled: boolean;
  readonly createdAt: string;
}

/** What the project has for Frida. It is there only if there is something in it. */
export interface FridaWork {
  readonly scripts: readonly unknown[];
  readonly [unknownField: string]: unknown;
}

/** What the window changed of the notes and bookmarks. */
export interface MarkChange {
  readonly notes?: NoteChange;
  readonly bookmarks?: BookmarkChange;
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
  readonly frida?: FridaWork;
  readonly ui: UiWork;
  readonly [unknownField: string]: unknown;
}

export type Refusal = 'damaged' | 'newer' | 'notAProject';

export type ParsedProject =
  | { readonly file: ProjectFile }
  | { readonly refused: Refusal; readonly detail: string };

/** From version N to N + 1. */
export type Migrations = Readonly<
  Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>
>;
export const MIGRATIONS: Migrations = {
  // Version 2 only adds `frida`: with it a Forja that would not know its scripts refuses the file.
  1: (raw) => raw,
};

export const isArchivePath = (path: string): boolean => path.toLowerCase().endsWith(PROJECT_SUFFIX);
export const isProjectPath = (path: string): boolean =>
  isArchivePath(path) || path.toLowerCase().endsWith(JSON_SUFFIX);

class Damaged extends Error {}

type Raw = Record<string, unknown>;

export const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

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

/**
 * No key that could reach a prototype, nothing nested without end, and no more values than a
 * project can need: a list of nothing but zeros has ten million in 20 MB.
 */
export function checkTree(value: unknown): void {
  const pending: [unknown, number][] = [[value, 0]];
  let left = MAX_VALUES;
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [v, depth] = next;
    if (typeof v !== 'object' || v === null) continue;
    if (depth > MAX_DEPTH) throw new Damaged('it is nested too deeply');
    const keys = Array.isArray(v) ? null : Object.keys(v);
    left -= keys ? keys.length : (v as unknown[]).length;
    if (left < 0) throw new Damaged('it has too many values');
    for (const key of keys ?? []) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Damaged(`it has a field called ${key}`);
      }
    }
    for (const child of keys ? Object.values(v) : (v as unknown[])) {
      if (typeof child === 'object' && child !== null) pending.push([child, depth + 1]);
    }
  }
}

export const isText = (v: unknown, max = MAX_TEXT): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max && !v.includes('\0');

/** What a note, a bookmark or a name can be kept on. */
export const isMarkNode = (v: unknown): v is string => isText(v, MAX_MARK_NODE);

/** An optional field: what is wrong in it is left out, and never costs the rest of the file. */
function treeOf(v: unknown): TreeWork | undefined {
  if (!isObject(v)) return undefined;
  const { expanded, selected, filter, ...unknown } = v;
  const ids = new Set<string>();
  for (const id of Array.isArray(expanded) ? (expanded as unknown[]) : []) {
    if (ids.size === MAX_EXPANDED) break;
    if (isText(id)) ids.add(id);
  }
  return {
    ...unknown,
    expanded: [...ids],
    ...(isText(selected) && { selected }),
    ...(isText(filter, MAX_FILTER_QUERY) && { filter }),
  };
}

const isLine = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= MAX_POSITION;

function tabOf(v: unknown): TabWork {
  const { top, ...raw } = object(v, 'a tab');
  const kind = TAB_KINDS.find((k) => k === raw.kind);
  if (!kind) throw new Damaged('a tab is of no known kind');
  if (raw.view !== 'java' && raw.view !== 'smali') throw new Damaged('a tab has no known view');
  if (typeof raw.fixed !== 'boolean') throw new Damaged('a tab does not say if it is fixed');
  return {
    ...raw,
    ...(isLine(top) && { top }),
    node: text(raw.node, "a tab's node", 1),
    kind,
    name: text(raw.name, "a tab's name"),
    view: raw.view,
    fixed: raw.fixed,
    ...(raw.line !== undefined && { line: count(raw.line, 'a line', 1, MAX_POSITION) }),
    ...(raw.column !== undefined && { column: count(raw.column, 'a column', 1, MAX_POSITION) }),
  };
}

/** Of a kind or with a view that only a later version has: left out, it does not cost the project. */
function isLaterTab(v: unknown): boolean {
  if (!isObject(v)) return false;
  const { kind, view } = v;
  return (
    (isText(kind) && !(TAB_KINDS as readonly string[]).includes(kind)) ||
    (isText(view) && view !== 'java' && view !== 'smali')
  );
}

function uiOfFile(v: unknown): UiWork {
  const raw = object(v, 'ui');
  const all = list(raw.tabs, 'tabs', MAX_TABS);
  const tabs = all.filter((tab) => !isLaterTab(tab));
  if (tabs.length === all.length) return uiOf(raw);
  if (raw.active === null || raw.active === undefined) return uiOf({ ...raw, tabs });
  // The same one, or the one that takes its place.
  const at = count(raw.active, 'the active tab', 0, all.length - 1);
  const before = all.slice(0, at).filter((tab) => !isLaterTab(tab)).length;
  return uiOf({ ...raw, tabs, active: tabs.length === 0 ? null : Math.min(before, tabs.length - 1) });
}

function uiOf(v: unknown): UiWork {
  const { tree: kept, ...raw } = object(v, 'ui');
  const tabs = list(raw.tabs, 'tabs', MAX_TABS).map(tabOf);
  const active =
    raw.active === null || raw.active === undefined
      ? null
      : count(raw.active, 'the active tab', 0, tabs.length - 1);
  const tree = treeOf(kept);
  return { ...raw, tabs, active, ...(tree && { tree }) };
}

const TAB_FIELDS = ['node', 'kind', 'name', 'view', 'fixed', 'line', 'column', 'top'];
const TREE_FIELDS = ['expanded', 'selected', 'filter'];

/**
 * The `ui` the renderer sends: the same limits, and nothing but the fields it knows. `null` if it
 * is not one.
 */
export function parseUiWork(value: unknown): UiWork | null {
  try {
    const ui = uiOf(value);
    const only = (o: object, fields: readonly string[]) =>
      Object.keys(o).every((k) => fields.includes(k));
    if (!only(ui, ['tabs', 'active', 'tree']) || !ui.tabs.every((t) => only(t, TAB_FIELDS))) {
      return null;
    }
    if (ui.tree && !only(ui.tree, TREE_FIELDS)) return null;
    return ui;
  } catch (e) {
    if (e instanceof Damaged) return null;
    throw e;
  }
}

const NOTE_FIELDS = ['id', 'node', 'offset', 'text', 'createdAt', 'updatedAt'];
const UTC_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

const isTime = (v: unknown): v is string =>
  isText(v) && UTC_TIME.test(v) && !Number.isNaN(Date.parse(v));

const isOffset = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_OFFSET;

// These answer without throwing: a file can have thousands of entries that are not one.

/** The fields this version knows of a note, or `null` if `v` is not one. */
export function noteOf(v: unknown): Note | null {
  if (!isObject(v)) return null;
  const { id, node, offset, text: body, createdAt, updatedAt } = v;
  if (!isText(id) || !isMarkNode(node) || !isText(body, MAX_NOTE_TEXT)) return null;
  if (offset !== undefined && !isOffset(offset)) return null;
  if (!isTime(createdAt) || !isTime(updatedAt)) return null;
  return { id, node, ...(offset !== undefined && { offset }), text: body, createdAt, updatedAt };
}

const BOOKMARK_FIELDS = ['id', 'node', 'offset', 'name', 'createdAt'];

/** The fields this version knows of a bookmark, or `null` if `v` is not one. */
export function bookmarkOf(v: unknown): Bookmark | null {
  if (!isObject(v)) return null;
  const { id, node, offset, name, createdAt } = v;
  if (!isText(id) || !isMarkNode(node) || !isTime(createdAt)) return null;
  if (offset !== undefined && !isOffset(offset)) return null;
  if (name !== undefined && !isText(name, MAX_BOOKMARK_NAME)) return null;
  return {
    id,
    node,
    ...(offset !== undefined && { offset }),
    ...(name !== undefined && { name }),
    createdAt,
  };
}

const RENAME_FIELDS = ['node', 'name', 'jadx'];

/** The fields this version knows of a rename, or `null` if `v` is not one. */
export function renameOf(v: unknown): Rename | null {
  if (!isObject(v)) return null;
  const { node, name, jadx } = v;
  if (!isMarkNode(node) || typeof name !== 'string' || nameProblem(name) !== null) return null;
  if (jadx !== undefined && !isText(jadx)) return null;
  return { node, name, ...(jadx !== undefined && { jadx }) };
}

const SCRIPT_FIELDS = ['id', 'file', 'enabled', 'createdAt'];
const FRIDA_FIELDS = ['scripts', 'target', 'patched'];

/** A plain name ending in `.js`, good for any system: no folder, nothing hidden nor invisible. */
export const isScriptFile = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= MAX_SCRIPT_NAME &&
  /^[^\p{C}\p{Z}./\\:*?"<>|][^\p{C}\p{Zl}\p{Zp}/\\:*?"<>|]*\.js$/u.test(v);

/** Two names with the same key are one file in some systems. */
export const scriptKey = (file: string): string => file.normalize('NFC').toLowerCase();

/** The fields this version knows of a script, or `null` if `v` is not one. */
export function scriptOf(v: unknown): Script | null {
  if (!isObject(v)) return null;
  const { id, file, enabled, createdAt } = v;
  if (!isText(id) || !isScriptFile(file) || typeof enabled !== 'boolean') return null;
  return isTime(createdAt) ? { id, file, enabled, createdAt } : null;
}

/** What the file knows of one kind of mark: notes, bookmarks, renames or scripts. */
interface Kind<T> {
  readonly of: (v: unknown) => T | null;
  readonly fields: readonly string[];
  readonly max: number;
  /** There is one entry of each. */
  readonly key: (mark: T) => string;
  /** Nor two of these. */
  readonly also?: (mark: T) => string;
}
const byId = (mark: { readonly id: string }) => mark.id;
const NOTES: Kind<Note> = { of: noteOf, fields: NOTE_FIELDS, max: MAX_NOTES, key: byId };
const BOOKMARKS: Kind<Bookmark> = {
  of: bookmarkOf,
  fields: BOOKMARK_FIELDS,
  max: MAX_BOOKMARKS,
  key: byId,
};
const RENAMES: Kind<Rename> = {
  of: renameOf,
  fields: RENAME_FIELDS,
  max: MAX_RENAMES,
  key: (r) => r.node,
};
const SCRIPTS: Kind<Script> = {
  of: scriptOf,
  fields: SCRIPT_FIELDS,
  max: MAX_SCRIPTS,
  key: byId,
  also: (s) => scriptKey(s.file),
};

interface Mark {
  readonly id: string;
  readonly node: string;
  readonly offset?: number;
}

/** The marks of a list of the file, and the entries that are not one: the file keeps those. */
function readMarks<T>(entries: readonly unknown[], kind: Kind<T>) {
  const marks: { mark: T; raw: object }[] = [];
  const unread: unknown[] = [];
  const ids = new Set<string>();
  const others = new Set<string>();
  for (const raw of entries) {
    const mark = marks.length < kind.max ? kind.of(raw) : null;
    const other = mark && kind.also?.(mark);
    if (!mark || ids.has(kind.key(mark)) || (other != null && others.has(other))) unread.push(raw);
    else {
      if (other != null) others.add(other);
      ids.add(kind.key(mark));
      marks.push({ mark, raw: raw as object });
    }
  }
  return { marks, unread };
}

/** `marks` as the list of the file, each with the fields only the file knows; unread ones stay. */
function writeMarks<T extends object>(
  entries: readonly unknown[],
  marks: readonly T[],
  kind: Kind<T>,
): unknown[] {
  const { marks: before, unread } = readMarks(entries, kind);
  const raws = new Map(before.map((m) => [kind.key(m.mark), m.raw]));
  const written = marks.map((mark) => {
    // What this version knows and the mark no longer has, goes from the file too.
    const unknown = Object.entries(raws.get(kind.key(mark)) ?? {}).filter(
      ([key]) => !kind.fields.includes(key),
    );
    return ordered({ ...Object.fromEntries(unknown), ...mark }, kind.fields);
  });
  return [...written, ...unread];
}

const marksIn = <T>(entries: readonly unknown[], kind: Kind<T>): T[] =>
  readMarks(entries, kind).marks.map((m) => m.mark);

export function notesOf(file: ProjectFile): { notes: Note[]; unread: number } {
  const { marks, unread } = readMarks(file.notes, NOTES);
  return { notes: marks.map((m) => m.mark), unread: unread.length };
}

export function bookmarksOf(file: ProjectFile): { bookmarks: Bookmark[]; unread: number } {
  const { marks, unread } = readMarks(file.bookmarks, BOOKMARKS);
  return { bookmarks: marks.map((m) => m.mark), unread: unread.length };
}

export const withNotes = (file: ProjectFile, notes: readonly Note[]): ProjectFile => ({
  ...file,
  notes: writeMarks(file.notes, notes, NOTES),
});

export const withBookmarks = (
  file: ProjectFile,
  bookmarks: readonly Bookmark[],
): ProjectFile => ({ ...file, bookmarks: writeMarks(file.bookmarks, bookmarks, BOOKMARKS) });

export function scriptsOf(file: ProjectFile): { scripts: Script[]; unread: number } {
  const { marks, unread } = readMarks(file.frida?.scripts ?? [], SCRIPTS);
  return { scripts: marks.map((m) => m.mark), unread: unread.length };
}

/** An empty list says no more than none. */
const saysSomething = (frida: object) =>
  Object.values(frida).some((v) => (Array.isArray(v) ? v.length > 0 : v !== undefined));

/** With `frida` if it says something: the version of the format goes with it. */
function withFrida(file: ProjectFile, frida: FridaWork | undefined): ProjectFile {
  const next: { frida?: FridaWork | undefined } & Raw = { ...file, formatVersion: 1 };
  delete next.frida;
  if (frida && saysSomething(frida)) Object.assign(next, { formatVersion: 2, frida });
  return next as ProjectFile;
}

export function withScripts(file: ProjectFile, scripts: readonly Script[]): ProjectFile {
  const before = file.frida ?? { scripts: [] };
  return withFrida(file, { ...before, scripts: writeMarks(before.scripts, scripts, SCRIPTS) });
}

export function renamesOf(file: ProjectFile): { renames: Rename[]; unread: number } {
  const { marks, unread } = readMarks(file.renames, RENAMES);
  return { renames: marks.map((m) => m.mark), unread: unread.length };
}

/**
 * `file` with `node` called `name`, or with its name taken back (null). The engine renames a whole
 * family at once, so there is one entry for it: those of `family` go. `before` is the name the
 * file had for it, for undo.
 */
export function applyRename(
  file: ProjectFile,
  node: string,
  family: readonly string[],
  name: string | null,
  jadx: string,
): { readonly file: ProjectFile; readonly before: string | null } {
  const ids = new Set([node, ...family]);
  const { marks } = readMarks(file.renames, RENAMES);
  const mine = marks.filter((m) => ids.has(m.mark.node));
  const before = (mine.find((m) => m.mark.node === node) ?? mine[0])?.mark.name ?? null;
  // Every entry of theirs goes, a second one too; what is not an entry stays as it is.
  const renames: unknown[] = file.renames.filter((raw) => {
    const entry = renameOf(raw);
    return !entry || !ids.has(entry.node);
  });
  if (name !== null) {
    const old = mine.find((m) => m.mark.node === node)?.raw;
    const entry = { ...old, node, name, ...(node.includes('#var:') && { jadx }) };
    renames.push(ordered(entry, RENAME_FIELDS));
  }
  return { file: { ...file, renames }, before };
}

/** Those edited stay where they were, new ones go last. */
function changed<T extends Mark>(
  marks: readonly T[],
  { set, remove }: { readonly set: readonly T[]; readonly remove: readonly string[] },
): T[] {
  const byId = new Map(marks.map((m) => [m.id, m]));
  for (const id of remove) byId.delete(id);
  for (const mark of set) byId.set(mark.id, mark);
  return [...byId.values()];
}

/** `file` with a change of its notes, its bookmarks or both. */
export function applyMarks(file: ProjectFile, { notes, bookmarks }: MarkChange): ProjectFile {
  let next = file;
  if (notes) next = withNotes(next, changed(marksIn(next.notes, NOTES), notes));
  if (bookmarks) {
    next = withBookmarks(next, changed(marksIn(next.bookmarks, BOOKMARKS), bookmarks));
  }
  return next;
}

const sameAnchor = (a: Mark, b: Mark) => a.node === b.node && a.offset === b.offset;

/** Of two on the same place, the one `wins` says stays; no other is lost. */
function joined<T extends Mark>(
  kept: readonly T[],
  meanwhile: readonly T[],
  wins: (there: T, mine: T) => boolean,
): T[] {
  let marks = [...kept];
  for (const mark of meanwhile) {
    if (marks.some((m) => sameAnchor(m, mark) && wins(m, mark))) continue;
    marks = [...marks.filter((m) => !sameAnchor(m, mark) && m.id !== mark.id), mark];
  }
  return marks;
}

const newer = (a: string, b: string) => Date.parse(a) > Date.parse(b);

/**
 * `file` with the notes and bookmarks written while it could not be read. Of two on the same
 * place the newer one stays, though a bookmark with a name goes before one without.
 */
export function joinMarks(
  file: ProjectFile,
  meanwhile: {
    readonly notes: readonly Note[];
    readonly bookmarks: readonly Bookmark[];
    readonly renames?: readonly Rename[];
  },
): ProjectFile {
  let next = file;
  // Those made meanwhile go last: of two of one family, the engine keeps the later one.
  if (meanwhile.renames?.length) {
    const again = new Set(meanwhile.renames.map((r) => r.node));
    const kept = marksIn(file.renames, RENAMES).filter((r) => !again.has(r.node));
    next = { ...next, renames: writeMarks(file.renames, [...kept, ...meanwhile.renames], RENAMES) };
  }
  if (meanwhile.notes.length) {
    const notes = joined(marksIn(file.notes, NOTES), meanwhile.notes, (there, mine) =>
      newer(there.updatedAt, mine.updatedAt),
    );
    next = withNotes(next, notes);
  }
  if (meanwhile.bookmarks.length) {
    const bookmarks = joined(
      marksIn(file.bookmarks, BOOKMARKS),
      meanwhile.bookmarks,
      (there, mine) =>
        !there.name === !mine.name ? newer(there.createdAt, mine.createdAt) : !!there.name,
    );
    next = withBookmarks(next, bookmarks);
  }
  return next;
}

function changeOf<T>(value: unknown, kind: Kind<T>): { set: T[]; remove: string[] } | null {
  const only = (o: unknown, fields: readonly string[]) =>
    isObject(o) && Object.keys(o).every((k) => fields.includes(k));
  if (!isObject(value) || !only(value, ['set', 'remove'])) return null;
  const { set, remove } = value;
  if (!Array.isArray(set) || !Array.isArray(remove)) return null;
  if (set.length > kind.max || remove.length > kind.max) return null;
  if (!remove.every((id) => typeof id === 'string' && id.length <= MAX_TEXT)) return null;
  const marks: T[] = [];
  for (const raw of set) {
    const mark = only(raw, kind.fields) ? kind.of(raw) : null;
    if (!mark) return null;
    marks.push(mark);
  }
  return { set: marks, remove: remove as string[] };
}

/** The change the renderer sends: the same limits, and nothing else. `null` if it is not one. */
export function parseMarkChange(value: unknown): MarkChange | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (keys.length === 0 || !keys.every((k) => k === 'notes' || k === 'bookmarks')) return null;
  const notes = value.notes === undefined ? undefined : changeOf(value.notes, NOTES);
  const bookmarks =
    value.bookmarks === undefined ? undefined : changeOf(value.bookmarks, BOOKMARKS);
  if (notes === null || bookmarks === null) return null;
  return { ...(notes && { notes }), ...(bookmarks && { bookmarks }) };
}

function inputOf(v: unknown): ProjectInput {
  const raw = object(v, 'the input');
  const sha256 = text(raw.sha256, 'its SHA-256');
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Damaged('its SHA-256 is not one');
  return { ...raw, path: text(raw.path, 'its path', 1), sha256, size: count(raw.size, 'its size') };
}

/**
 * The most entries in the list of a kind of mark. Forja reads `max` and keeps the rest, so there is
 * room for twice as many that are not one, however many are added.
 */
const entries = (max: number): number => 3 * max;

/** Why `file` is more than Forja would open again, or null: it is not to be written. */
export function tooMuch(file: ProjectFile): string | null {
  const most = { renames: MAX_RENAMES, notes: MAX_NOTES, bookmarks: MAX_BOOKMARKS };
  for (const [kind, max] of Object.entries(most) as [keyof typeof most, number][]) {
    if (file[kind].length > entries(max)) return `It would have too many ${kind}.`;
  }
  if ((file.frida?.scripts.length ?? 0) > entries(MAX_SCRIPTS)) {
    return 'It would have too many scripts.';
  }
  try {
    checkTree(file);
    return null;
  } catch (e) {
    if (e instanceof Damaged) return 'It would have too many values.';
    throw e;
  }
}

function fileOf(raw: Raw): ProjectFile {
  const [first, ...others] = list(raw.inputs, 'inputs');
  if (first === undefined) throw new Damaged('it names no APK');
  const made = object(raw.createdWith ?? {}, 'createdWith');
  const frida = raw.frida === undefined ? undefined : object(raw.frida, 'frida');
  const file = {
    ...raw,
    format: PROJECT_FORMAT,
    formatVersion: 1,
    createdWith: {
      ...made,
      app: text(made.app ?? '', 'createdWith.app'),
      jadx: text(made.jadx ?? '', 'createdWith.jadx'),
      protocol: text(made.protocol ?? '', 'createdWith.protocol'),
    },
    inputs: [inputOf(first), ...others],
    renames: list(raw.renames ?? [], 'renames', entries(MAX_RENAMES)),
    notes: list(raw.notes ?? [], 'notes', entries(MAX_NOTES)),
    bookmarks: list(raw.bookmarks ?? [], 'bookmarks', entries(MAX_BOOKMARKS)),
    ui: uiOfFile(raw.ui ?? { tabs: [], active: null }),
  } as const;
  return withFrida(
    file,
    frida && { ...frida, scripts: list(frida.scripts ?? [], 'scripts', entries(MAX_SCRIPTS)) },
  );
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
  return ordered(
    {
      ...ui,
      tabs: ui.tabs.map((t) => ordered(t, TAB_FIELDS)),
      ...(ui.tree && { tree: ordered(ui.tree, TREE_FIELDS) }),
    },
    ['tabs', 'active', 'tree'],
  );
}

/** The text of the file: it goes to git, so the same project is always written the same way. */
export function serializeProject(file: ProjectFile): string {
  const [input, ...others] = file.inputs;
  const out = ordered(
    {
      ...file,
      createdWith: ordered(file.createdWith, ['app', 'jadx', 'protocol']),
      inputs: [ordered(input, ['path', 'sha256', 'size']), ...others],
      ...(file.frida && { frida: ordered(file.frida, FRIDA_FIELDS) }),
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
      'frida',
      'ui',
    ],
  );
  return `${JSON.stringify(out, null, 2)}\n`;
}

export function newProject(input: ProjectInput, createdWith: CreatedWith): ProjectFile {
  return {
    format: PROJECT_FORMAT,
    formatVersion: 1,
    createdWith,
    inputs: [input],
    renames: [],
    notes: [],
    bookmarks: [],
    ui: { tabs: [], active: null },
  };
}

/** Both trees: what is expanded in either, and the selection and filter of `now` if it has them. */
function joinTree(kept: TreeWork, now: TreeWork): TreeWork {
  const expanded = [...new Set([...now.expanded, ...kept.expanded])].slice(0, MAX_EXPANDED);
  return { ...kept, ...now, expanded };
}

/** `now`, with the tabs of `kept` that it does not have before its own, and both trees. */
export function joinUi(kept: UiWork, now: UiWork): UiWork {
  const open = new Set(now.tabs.map((t) => t.node));
  const room = Math.max(0, MAX_TABS - now.tabs.length);
  const before = kept.tabs.filter((t) => !open.has(t.node)).slice(0, room);
  return {
    ...kept,
    tabs: [...before, ...now.tabs],
    ...(now.tree && { tree: kept.tree ? joinTree(kept.tree, now.tree) : now.tree }),
    active: now.active === null ? null : now.active + before.length,
  };
}

/** `next` from the renderer, over what the file had: the fields only the file knows stay. */
export function mergeUi(old: UiWork, next: UiWork): UiWork {
  const before = new Map(old.tabs.map((t) => [t.node, t]));
  const unknown = Object.entries(old.tree ?? {}).filter(([key]) => !TREE_FIELDS.includes(key));
  return {
    ...old,
    ...(next.tree && { tree: { ...Object.fromEntries(unknown), ...next.tree } }),
    active: next.active,
    tabs: next.tabs.map((t) => {
      const kept: Raw = { ...before.get(t.node) };
      delete kept.line;
      delete kept.column;
      delete kept.top;
      return { ...kept, ...t };
    }),
  };
}
