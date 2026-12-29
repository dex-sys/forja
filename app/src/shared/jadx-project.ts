// A project of jadx-gui (`.jadx`, RF-45): the names and comments in it, and what of them goes into
// Forja's file. It may come from someone else, so each field is checked, and the paths in it are
// only compared by name: nothing here or in the main process opens them.
//
// Its `codeData` is jadx's JadxCodeData as Gson writes it (1.5.6): `renames` and `comments`, each
// with a `nodeRef` {refType, declClass, shortId} and maybe a `codeRef` {attachType, index}.
import { nameProblem } from './java-name';
import {
  checkTree,
  isObject,
  isMarkNode,
  isText,
  joinMarks,
  MAX_NOTE_TEXT,
  MAX_NOTES,
  notesOf,
  renameOf,
  renamesOf,
  withNotes,
  type Note,
  type ProjectFile,
  type Rename,
} from './project-file';
import { MAX_RENAMES, type RenameCheck } from './protocol';

export const isJadxPath = (path: string): boolean => path.toLowerCase().endsWith('.jadx');

/** Something of the file that is not imported. */
export interface Left {
  readonly what: string;
  readonly why: string;
  /** How many it stands for, if not one. */
  readonly count?: number;
}

export interface JadxName {
  readonly node: string;
  readonly name: string;
}

export interface JadxComment {
  readonly node: string;
  readonly offset?: number;
  readonly text: string;
}

export interface JadxProject {
  readonly renames: readonly JadxName[];
  readonly comments: readonly JadxComment[];
  /** The names, without their folders, of the files it was made for. */
  readonly files: readonly string[];
  readonly left: readonly Left[];
}

const MAX_LIST = 10_000;
const MAX_FILES = 100;
const MAX_INDEX = 2_147_483_647;

const WHY = {
  invalid: 'not a valid entry',
  name: 'not a valid name',
  package: 'Forja does not rename packages',
  cannot: 'Forja cannot rename it',
  noNote: 'Forja has no notes there',
  gone: 'not in this APK',
  named: 'you already named it',
  otherJadx: 'you named it with another version of jadx',
  noted: 'you already have a note there',
  twice: 'the file gives it another name too',
  long: `longer than ${MAX_NOTE_TEXT.toLocaleString('en')} characters`,
  limit: `over the limit of ${MAX_LIST.toLocaleString('en')}`,
} as const;

/** What no name of a class or member has in a dex file, and Forja's ids use as marks. */
const NOT_IN_A_CLASS = /[#;<>/()[\]]/;

interface Ref {
  /** The id of the class, method or field, or the name of the package. */
  readonly node: string;
  readonly kind: 'CLASS' | 'METHOD' | 'FIELD' | 'PKG';
  /** The part of a method it is on, if not its declaration. */
  readonly part?: { readonly at: 'MTH_ARG' | 'VAR' | 'CATCH' | 'INSN'; readonly index: number };
}

const PARTS = ['MTH_ARG', 'VAR', 'CATCH', 'INSN'] as const;

function refOf(entry: Record<string, unknown>): Ref | null {
  const { nodeRef, codeRef } = entry;
  if (!isObject(nodeRef)) return null;
  const { refType, declClass, shortId } = nodeRef;
  if (!isMarkNode(declClass) || NOT_IN_A_CLASS.test(declClass)) return null;
  const classId = `L${declClass.replaceAll('.', '/')};`;
  let node: string;
  if (refType === 'PKG') node = declClass;
  else if (refType === 'CLASS') node = classId;
  else if (refType === 'METHOD' || refType === 'FIELD') {
    if (!isMarkNode(shortId) || shortId.includes('#') || shortId.includes('->')) return null;
    const shape = refType === 'METHOD' ? /^[^()]+\([^()]*\)[^()]+$/ : /^[^():]+:[^():]+$/;
    if (!shape.test(shortId)) return null;
    node = `${classId}->${shortId}`;
  } else return null;
  if (!isMarkNode(node)) return null;
  if (codeRef === undefined || codeRef === null) return { node, kind: refType };
  if (refType !== 'METHOD' || !isObject(codeRef)) return null;
  const at = PARTS.find((p) => p === codeRef.attachType);
  const { index } = codeRef;
  if (!at || typeof index !== 'number' || !Number.isInteger(index)) return null;
  if (index < 0 || index > MAX_INDEX) return null;
  return { node, kind: refType, part: { at, index } };
}

const label = ({ node, part }: Ref) =>
  part ? `${node} ${part.at.toLowerCase()} ${String(part.index)}` : node;

/** The id of what a name is for, or why it has none. */
function namedBy(ref: Ref): { readonly id: string } | { readonly why: string } {
  if (ref.kind === 'PKG') return { why: WHY.package };
  if (!ref.part) return { id: ref.node };
  const { at, index } = ref.part;
  if (at === 'MTH_ARG') return { id: `${ref.node}#arg:${String(index)}` };
  if (at === 'VAR') {
    // As JadxCodeRef.forVar packs them.
    return { id: `${ref.node}#var:${String(index >>> 16)}:${String(index & 0xffff)}` };
  }
  return { why: WHY.cannot };
}

/** The entries of a list of `codeData`: the first ones, and how many more there are. */
function entriesOf(value: unknown): { entries: unknown[]; over: number } | null {
  if (value === undefined || value === null) return { entries: [], over: 0 };
  if (!Array.isArray(value)) return null;
  const all = value as unknown[];
  return { entries: all.slice(0, MAX_LIST), over: Math.max(0, all.length - MAX_LIST) };
}

const baseName = (path: string) => path.split(/[/\\]/).at(-1) ?? '';

export function parseJadxProject(
  content: string,
): JadxProject | { readonly refused: 'notAProject' | 'damaged' } {
  let raw: unknown;
  try {
    raw = JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch {
    return { refused: 'damaged' };
  }
  if (!isObject(raw) || (!Array.isArray(raw.files) && !isObject(raw.codeData))) {
    return { refused: 'notAProject' };
  }
  try {
    checkTree(raw);
  } catch {
    return { refused: 'damaged' };
  }
  const data = raw.codeData ?? {};
  if (!isObject(data)) return { refused: 'damaged' };
  const names = entriesOf(data.renames);
  const comments = entriesOf(data.comments);
  if (!names || !comments) return { refused: 'damaged' };

  const left: Left[] = [];
  const out: { renames: JadxName[]; comments: JadxComment[] } = { renames: [], comments: [] };
  names.entries.forEach((entry, i) => {
    const ref = isObject(entry) ? refOf(entry) : null;
    if (!ref || !isObject(entry) || typeof entry.newName !== 'string') {
      left.push({ what: `Name ${String(i + 1)}`, why: WHY.invalid });
      return;
    }
    const named = namedBy(ref);
    if ('why' in named) left.push({ what: label(ref), why: named.why });
    else if (!isMarkNode(named.id)) left.push({ what: label(ref), why: WHY.invalid });
    else if (nameProblem(entry.newName, ref.kind === 'CLASS') !== null) {
      left.push({ what: label(ref), why: WHY.name });
    } else out.renames.push({ node: named.id, name: entry.newName });
  });
  comments.entries.forEach((entry, i) => {
    const ref = isObject(entry) ? refOf(entry) : null;
    const text = isObject(entry) ? entry.comment : undefined;
    if (!ref || typeof text !== 'string' || !text.trim() || text.includes('\0')) {
      left.push({ what: `Comment ${String(i + 1)}`, why: WHY.invalid });
    } else if (ref.kind === 'PKG' || (ref.part && ref.part.at !== 'INSN')) {
      left.push({ what: `Comment on ${label(ref)}`, why: WHY.noNote });
    } else {
      out.comments.push({ node: ref.node, ...(ref.part && { offset: ref.part.index }), text });
    }
  });
  if (names.over) left.push({ what: `${String(names.over)} more names`, why: WHY.limit, count: names.over });
  if (comments.over) {
    left.push({ what: `${String(comments.over)} more comments`, why: WHY.limit, count: comments.over });
  }
  const files = (Array.isArray(raw.files) ? (raw.files as unknown[]) : [])
    .slice(0, MAX_FILES)
    .filter((f) => isText(f))
    .map(baseName)
    .filter(Boolean);
  return { ...out, files, left };
}

/** What the engine says of the file's names and nodes. */
export interface JadxChecked {
  /** One for each of `renames`, in their order. */
  readonly names: readonly RenameCheck[];
  /** The nodes with comments that the APK has. */
  readonly nodes: ReadonlySet<string>;
  readonly jadx: string;
}

/** What goes into the project's file. */
export interface Imported {
  readonly renames: readonly Rename[];
  readonly notes: readonly Note[];
}

/** The imported names go last: of two that clash, the engine takes back the later one. */
export const withImported = (file: ProjectFile, { renames, notes }: Imported): ProjectFile =>
  withNotes(joinMarks(file, { notes: [], bookmarks: [], renames }), [
    ...notesOf(file).notes,
    ...notes,
  ]);

/** `file` with what was imported taken out again. */
export function withoutImported(file: ProjectFile, { renames, notes }: Imported): ProjectFile {
  const ids = new Set(notes.map((n) => n.id));
  const names = new Map(renames.map((r) => [r.node, r.name]));
  return {
    ...file,
    renames: file.renames.filter((raw) => {
      const rename = renameOf(raw);
      return !rename || names.get(rename.node) !== rename.name;
    }),
    notes: file.notes.filter((raw) => !isObject(raw) || !ids.has(String(raw.id))),
  };
}

export interface ImportPlan {
  readonly added: Imported;
  /** How many go in. */
  readonly names: number;
  readonly notes: number;
  /** Of `names`, those of local variables that are not parameters. */
  readonly locals: number;
  /** What the project already has just as it is. */
  readonly same: number;
  readonly left: readonly Left[];
}

/** The names and comments of `parsed` that `file` has nothing in place of: the user's stay. */
export function planImport(
  file: ProjectFile,
  parsed: JadxProject,
  checked: JadxChecked,
  now: { readonly time: string; readonly newId: () => string },
): ImportPlan {
  const left = [...parsed.left];
  let same = 0;

  const mine = renamesOf(file).renames;
  const given = new Map(mine.map((r) => [r.node, r.name]));
  /** Variables another jadx numbered: their names are kept, and not applied. */
  const held = new Set(
    mine
      .filter((r) => r.node.includes('#var:') && r.jadx !== undefined && r.jadx !== checked.jadx)
      .map((r) => r.node),
  );
  const coming = new Map<string, string>();
  const renames: Rename[] = [];
  parsed.renames.forEach(({ node: asked, name }, i) => {
    const what = `${asked} as ${name}`;
    const check = checked.names[i];
    if (!check || check.reason) {
      const reason = check?.reason ?? 'unknown';
      const badName = reason === 'notAnIdentifier' || reason === 'reservedWord';
      left.push({ what, why: reason === 'unknown' ? WHY.gone : badName ? WHY.name : WHY.cannot });
      return;
    }
    // One name for a method and those it overrides, whichever the user gave it to.
    const ids = [check.node, ...check.family];
    const inFile = (names: ReadonlyMap<string, string>) =>
      ids.map((id) => names.get(id)).find((n) => n !== undefined);
    const has = inFile(given);
    const again = inFile(coming);
    if (held.has(check.node)) left.push({ what, why: WHY.otherJadx });
    else if (has !== undefined) {
      if (has === name) same++;
      else left.push({ what, why: WHY.named });
    } else if (again !== undefined) {
      if (again !== name) left.push({ what, why: WHY.twice });
    } else if (mine.length + renames.length >= MAX_RENAMES) left.push({ what, why: WHY.limit });
    else {
      for (const id of ids) coming.set(id, name);
      const local = check.node.includes('#var:');
      renames.push({ node: check.node, name, ...(local && { jadx: checked.jadx }) });
    }
  });

  const kept = notesOf(file).notes;
  const place = (node: string, offset?: number) => `${node} ${offset === undefined ? '' : String(offset)}`;
  const there = new Map(kept.map((n) => [place(n.node, n.offset), n.text]));
  const byPlace = new Map<string, { at: JadxComment; texts: string[] }>();
  for (const at of parsed.comments) {
    const key = place(at.node, at.offset);
    const one = byPlace.get(key);
    if (one) one.texts.push(at.text);
    else byPlace.set(key, { at, texts: [at.text] });
  }
  const notes: Note[] = [];
  for (const [key, { at, texts }] of byPlace) {
    const text = texts.join('\n');
    const line = at.offset === undefined ? '' : ` at ${String(at.offset)}`;
    const what = `Comment on ${at.node}${line}`;
    const has = there.get(key);
    let why: string | undefined;
    if (!checked.nodes.has(at.node)) why = WHY.gone;
    else if (has === text) {
      same++;
      continue;
    } else if (has !== undefined) why = WHY.noted;
    else if (text.length > MAX_NOTE_TEXT) why = WHY.long;
    else if (kept.length + notes.length >= MAX_NOTES) why = WHY.limit;
    if (why !== undefined) {
      left.push({ what, why });
      continue;
    }
    notes.push({
      id: now.newId(),
      node: at.node,
      ...(at.offset !== undefined && { offset: at.offset }),
      text,
      createdAt: now.time,
      updatedAt: now.time,
    });
  }

  return {
    added: { renames, notes },
    names: renames.length,
    notes: notes.length,
    locals: renames.filter((r) => r.node.includes('#var:')).length,
    same,
    left,
  };
}
