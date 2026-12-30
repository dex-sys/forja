import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION,
  joinUi,
  MAX_EXPANDED,
  MAX_PROJECT_BYTES,
  MAX_TABS,
  MAX_TEXT,
  mergeUi,
  newProject,
  parseProjectFile,
  parseUiWork,
  serializeProject,
  type ProjectFile,
  type TabWork,
  type UiWork,
  applyMarks,
  bookmarkOf,
  bookmarksOf,
  joinMarks,
  MAX_BOOKMARK_NAME,
  MAX_BOOKMARKS,
  type Bookmark,
  type Note,
  noteOf,
  tooMuch,
  notesOf,
  parseMarkChange,
  withNotes,
  applyRename,
  renamesOf,
  isScriptFile,
  scriptsOf,
  withScripts,
} from './project-file';

const SHA = 'a'.repeat(64);
const tab: TabWork = {
  node: 'Lcom/forja/demo/Greeter;',
  kind: 'class',
  name: 'Greeter',
  view: 'java',
  fixed: true,
  line: 4,
  column: 9,
};
const minimal = newProject(
  { path: '../apks/a.apk', sha256: SHA, size: 10 },
  { app: '0.3.0', jadx: '1.5.6', protocol: '1.0' },
);
const full: ProjectFile = {
  ...minimal,
  renames: [{ node: 'La;', name: 'b' }],
  notes: [{ id: 'n1' }],
  bookmarks: [{ id: 'b1' }],
  ui: { tabs: [tab, { ...tab, node: 'res/raw/a.txt', kind: 'file', view: 'smali', fixed: false }], active: 1 },
};

const parsed = (value: unknown) => parseProjectFile(JSON.stringify(value));
const fileOf = (content: string) => {
  const result = parseProjectFile(content);
  if (!('file' in result)) throw new Error(`${result.refused}: ${result.detail}`);
  return result.file;
};
const refusal = (content: string) => {
  const result = parseProjectFile(content);
  return 'refused' in result ? result.refused : null;
};
const withUi = (ui: unknown) => ({ ...full, ui });
const withInput = (change: object) => ({ ...full, inputs: [{ ...full.inputs[0], ...change }] });

const bad: readonly [string, unknown][] = [
  ['more notes than it could have', { ...full, notes: Array(30_001).fill(0) }],
  ['more bookmarks than it could have', { ...full, bookmarks: Array(30_001).fill(0) }],
  ['more renames than it could have', { ...full, renames: Array(30_001).fill(0) }],
  ['no inputs', { ...full, inputs: [] }],
  ['inputs that are not a list', { ...full, inputs: {} }],
  ['a SHA-256 that is not one', withInput({ sha256: 'A'.repeat(64) })],
  ['a size that is not one', withInput({ size: -1 })],
  ['an empty path', withInput({ path: '' })],
  ['a path with a NUL', withInput({ path: 'a\0b' })],
  ['notes that are not a list', { ...full, notes: 'x' }],
  ['a tab of no known kind', withUi({ tabs: [{ ...tab, kind: 3 }], active: 0 })],
  ['a tab with no known view', withUi({ tabs: [{ ...tab, view: null }], active: 0 })],
  ['a tab with line 0', withUi({ tabs: [{ ...tab, line: 0 }], active: 0 })],
  ['a name too long', withUi({ tabs: [{ ...tab, name: 'x'.repeat(MAX_TEXT + 1) }], active: 0 })],
  ['an id too long', withUi({ tabs: [{ ...tab, node: 'x'.repeat(MAX_TEXT + 1) }], active: 0 })],
  ['too many tabs', withUi({ tabs: Array.from({ length: MAX_TABS + 1 }, () => tab), active: 0 })],
];

describe('parseProjectFile', () => {
  it('reads back what serializeProject writes', () => {
    for (const file of [minimal, full]) expect(fileOf(serializeProject(file))).toEqual(file);
    expect(fileOf(`\uFEFF${serializeProject(full)}`)).toEqual(full);
  });

  it('keeps the fields it does not know, at every level it writes again', () => {
    const extra = {
      ...full,
      jadxOptions: { deobfuscation: true },
      later: [1],
      createdWith: { ...full.createdWith, os: 'linux' },
      inputs: [{ ...full.inputs[0], label: 'x' }, { path: 'second.dex' }],
      ui: {
        ...full.ui,
        treeExpanded: ['com.a'],
        tabs: [{ ...tab, pinned: true }],
        active: 0,
      },
    };
    const written = serializeProject(fileOf(JSON.stringify(extra)));
    expect(JSON.parse(written)).toEqual(extra);
    expect(serializeProject(fileOf(written))).toBe(written);
  });

  it('leaves out the tabs that only a later version has, and opens the rest', () => {
    const graph = { ...tab, kind: 'callGraph' };
    const hex = { ...tab, view: 'hex' };
    const other = { ...tab, node: 'Lcom/a/Other;' };
    const uiWith = (tabs: unknown[], active: number | null) => fileOf(JSON.stringify(withUi({ tabs, active }))).ui;
    expect(uiWith([graph, tab, hex, other], 3)).toMatchObject({ tabs: [tab, other], active: 1 });
    expect(uiWith([graph, tab, hex, other], 2)).toMatchObject({ tabs: [tab, other], active: 1 });
    expect(uiWith([tab, graph], 1)).toMatchObject({ tabs: [tab], active: 0 });
    expect(uiWith([graph, tab], null)).toMatchObject({ tabs: [tab], active: null });
    expect(uiWith([graph], 0)).toMatchObject({ tabs: [], active: null });
    expect(refusal(JSON.stringify(withUi({ tabs: [graph, tab], active: 2 })))).toBe('damaged');
    // The window does not send them.
    expect(parseUiWork({ tabs: [graph, tab], active: 1 })).toBeNull();
  });

  it('writes the same project the same way, in a stable order, with a final newline', () => {
    const shuffled = Object.fromEntries(Object.entries(full).reverse()) as unknown as ProjectFile;
    const written = serializeProject(shuffled);
    expect(written).toBe(serializeProject(full));
    expect(written.startsWith('{\n  "format": "forja-project",\n  "formatVersion": 1,\n')).toBe(true);
    expect(written.endsWith('}\n')).toBe(true);
  });

  it('refuses what is damaged, newer or something else, and never throws', () => {
    for (const content of ['', '{"format": "forja-project"', 'x', serializeProject(full).slice(0, 40)]) {
      expect(refusal(content)).toBe('damaged');
    }
    for (const content of ['null', '[]', '{}', '3', '{"format":"forja-link"}']) {
      expect(refusal(content)).toBe('notAProject');
    }
    expect(parsed({ ...full, formatVersion: 3 })).toEqual({ refused: 'newer', detail: '3' });
    for (const version of [0, 1.5, '1', undefined]) {
      expect(refusal(JSON.stringify({ ...full, formatVersion: version }))).toBe('damaged');
    }
    for (const [what, value] of bad) expect(refusal(JSON.stringify(value)), what).toBe('damaged');
    for (const active of [2, -1, 'x']) {
      expect(refusal(JSON.stringify(withUi({ ...full.ui, active })))).toBe('damaged');
    }
    expect(refusal(' '.repeat(MAX_PROJECT_BYTES + 1))).toBe('damaged');
  });

  it('refuses keys that reach a prototype, and nesting without end', () => {
    const base = serializeProject(full);
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      for (const at of ['"format"', '"app"', '"node"']) {
        const content = base.replace(at, `"${key}": {"polluted": true}, ${at}`);
        expect(refusal(content), `${key} before ${at}`).toBe('damaged');
      }
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
    expect(refusal(base.replace('"format"', `"x": ${deep}, "format"`))).toBe('damaged');
  });

  it('chains the migrations from the version of the file to the current one', () => {
    const migrations = {
      1: (raw: Record<string, unknown>) => ({ ...raw, steps: ['1'] }),
      2: (raw: Record<string, unknown>) => ({ ...raw, steps: [...(raw.steps as string[]), '2'] }),
    };
    const options = { version: 3, migrations };
    const old = parseProjectFile(serializeProject(full), options);
    expect('file' in old && old.file.steps).toEqual(['1', '2']);
    const second = parseProjectFile(JSON.stringify({ ...full, formatVersion: 2, steps: [] }), options);
    expect('file' in second && second.file.steps).toEqual(['2']);
    expect(parseProjectFile(serializeProject(full), { version: 3, migrations: {} })).toMatchObject({
      refused: 'damaged',
    });
    expect(FORMAT_VERSION).toBe(2);
  });
});

describe('what the renderer sends', () => {
  it('takes only the fields it knows, with the same limits', () => {
    expect(parseUiWork(full.ui)).toEqual(full.ui);
    for (const ui of [
      null,
      { tabs: [] , active: 0 },
      { ...full.ui, more: 1 },
      { tabs: [{ ...tab, path: '/etc/passwd' }], active: 0 },
      { tabs: [{ ...tab, kind: 'method' }], active: 0 },
      { tabs: Array.from({ length: MAX_TABS + 1 }, () => tab), active: null },
    ]) {
      expect(parseUiWork(ui)).toBeNull();
    }
  });

  it('keeps what only the file knows, but not an old caret', () => {
    const merged = mergeUi(
      { tabs: [{ ...tab, pinned: true } as TabWork], active: 0, ...{ treeExpanded: ['a'] } },
      { tabs: [{ node: tab.node, kind: 'class', name: 'Greeter', view: 'smali', fixed: true }], active: 0 },
    );
    expect(merged).toEqual({
      treeExpanded: ['a'],
      active: 0,
      tabs: [{ node: tab.node, kind: 'class', name: 'Greeter', view: 'smali', fixed: true, pinned: true }],
    });
  });
});

describe('docs/forja-project.schema.json', () => {
  const schema = JSON.parse(
    readFileSync(new URL('../../../docs/forja-project.schema.json', import.meta.url), 'utf8'),
  ) as object;
  const valid = new Ajv().compile(schema);

  it('accepts what the app writes', () => {
    for (const file of [minimal, full]) {
      expect(valid(JSON.parse(serializeProject(file))), JSON.stringify(valid.errors)).toBe(true);
    }
  });

  it('refuses what the app refuses', () => {
    for (const [what, value] of bad) expect(valid(value), what).toBe(false);
    expect(valid({ ...full, formatVersion: 3 })).toBe(false);
    expect(valid({ ...full, ui: undefined })).toBe(false);
  });
});

const note = {
  id: '1b4e28ba-2fa1-4d5b-9f0a-000000000001',
  node: 'La/b;->m(I)V',
  offset: 4,
  text: 'checks the signature',
  createdAt: '2026-12-24T10:00:00.000Z',
  updatedAt: '2026-12-24T10:00:00.000Z',
};
const noted = (...notes: unknown[]): ProjectFile => ({ ...minimal, notes });

describe('the notes of a file', () => {
  const declared = Object.fromEntries(
    Object.entries(note).filter(([k]) => k !== 'offset'),
  ) as unknown as Note;
  const broken: [string, unknown][] = [
    ['no object', 'x'],
    ['no id', { ...note, id: '' }],
    ['no node', { ...note, node: 7 }],
    ['a negative offset', { ...note, offset: -1 }],
    ['an offset past what the engine reads', { ...note, offset: 2 ** 31 }],
    ['no text', { ...note, text: '' }],
    ['a long text', { ...note, text: 'a'.repeat(4001) }],
    ['a NUL', { ...note, text: 'a\0' }],
    ['a local time', { ...note, createdAt: '2026-12-24T10:00:00' }],
    ['no such time', { ...note, updatedAt: '2026-13-24T10:00:00Z' }],
  ];

  it('reads the notes and counts what is not one', () => {
    const file = noted(note, ...broken.map((b) => b[1]), { ...declared, id: 'b' });
    expect(notesOf(file)).toEqual({ notes: [note, { ...declared, id: 'b' }], unread: broken.length });
  });

  it.each(broken)('does not take %s for a note', (_what, value) => {
    expect(noteOf(value)).toBeNull();
    expect(parseMarkChange({ notes: { set: [value], remove: [] } })).toBeNull();
  });

  it('takes a note of 4000 characters, and 10000 notes', () => {
    expect(noteOf({ ...note, text: 'a'.repeat(4000) })).not.toBeNull();
    const many = Array.from({ length: 10_001 }, (_x, i) => ({ ...note, id: String(i) }));
    expect(notesOf(noted(...many))).toMatchObject({ unread: 1 });
    expect(notesOf(noted(...many)).notes).toHaveLength(10_000);
  });

  it('refuses a million values, in one list or in many, and stops counting there', () => {
    const lists: readonly unknown[] = [
      Array(1_000_001).fill(0),
      Array(11).fill(Array(100_000).fill(0)),
    ];
    for (const other of lists) expect(refusal(JSON.stringify({ ...full, other }))).toBe('damaged');
  });

  it('opens again what it adds to a file full of what is not a mark', () => {
    const junk = Array(20_000).fill(0);
    const file = fileOf(JSON.stringify({ ...full, notes: junk, renames: junk }));
    const more = applyRename(withNotes(file, [note]), 'La;', [], 'b', '1.5.6').file;
    expect(tooMuch(more)).toBeNull();
    expect(notesOf(fileOf(serializeProject(more)))).toEqual({ notes: [note], unread: 20_000 });
  });

  it('says when there would be more than it opens', () => {
    expect(tooMuch({ ...full, notes: Array(30_001).fill(0) })).toContain('notes');
    expect(tooMuch({ ...full, other: Array(1_000_001).fill(0) })).toContain('values');
  });

  it('keeps what is not a note up to twice the notes there can be', () => {
    const junk = Array(20_000).fill(0);
    const file = fileOf(JSON.stringify({ ...full, notes: junk, bookmarks: junk, renames: junk }));
    expect(notesOf(file)).toEqual({ notes: [], unread: 20_000 });
    expect(JSON.parse(serializeProject(file))).toMatchObject({ notes: junk });
  });

  it('keeps one of two with the same id', () => {
    expect(notesOf(noted(note, { ...note, text: 'other' }))).toEqual({ notes: [note], unread: 1 });
  });

  it('writes back what only the file knows, and the entries it cannot read', () => {
    const file = noted({ id: 'n1' }, { ...note, colour: 'red' }, 'junk');
    const next = applyMarks(file, {
      notes: {
        set: [
          { ...declared, text: 'edited' },
          { ...note, id: 'new' },
        ],
        remove: [],
      },
    });
    expect(next.notes).toEqual([
      { ...declared, text: 'edited', colour: 'red' },
      { ...note, id: 'new' },
      { id: 'n1' },
      'junk',
    ]);
    expect(applyMarks(next, { notes: { set: [], remove: [note.id, 'new'] } }).notes).toEqual([
      { id: 'n1' },
      'junk',
    ]);
    expect(withNotes(file, []).notes).toEqual([{ id: 'n1' }, 'junk']);
  });

  it('writes the fields of a note in one order, as the schema says them', () => {
    const file = applyMarks(minimal, {
      notes: {
        set: [Object.fromEntries(Object.entries(note).reverse()) as unknown as Note],
        remove: [],
      },
    });
    const written = JSON.parse(serializeProject(file)) as { notes: object[] };
    expect(Object.keys(written.notes[0] ?? {})).toEqual([
      'id',
      'node',
      'offset',
      'text',
      'createdAt',
      'updatedAt',
    ]);
    const { definitions } = JSON.parse(
      readFileSync(new URL('../../../docs/forja-project.schema.json', import.meta.url), 'utf8'),
    ) as { definitions: { note: object } };
    const valid = new Ajv().compile(definitions.note);
    expect(valid(written.notes[0]), JSON.stringify(valid.errors)).toBe(true);
    for (const [what, value] of broken.filter((b) => !b[0].startsWith('no such'))) {
      expect(valid(value), what).toBe(false);
    }
  });

  it('takes a change only with what it knows', () => {
    const whole = { notes: { set: [note], remove: ['a'] } };
    expect(parseMarkChange(whole)).toEqual(whole);
    for (const bad of [
      null,
      { set: [note] },
      { set: [note], remove: [], more: 1 },
      { set: [{ ...note, more: 1 }], remove: [] },
      { set: [], remove: [1] },
      { set: 'x', remove: [] },
    ]) {
      expect(parseMarkChange({ notes: bad }), JSON.stringify(bad)).toBeNull();
    }
  });
});

const mark: Bookmark = {
  id: 'b-1',
  node: 'La/b;->m(I)V',
  offset: 4,
  name: 'the key',
  createdAt: '2026-12-24T10:00:00.000Z',
};
const marked = (...bookmarks: unknown[]): ProjectFile => ({ ...minimal, bookmarks });

describe('the bookmarks of a file', () => {
  const unnamed = { id: 'b-2', node: 'La/b;', createdAt: mark.createdAt };
  const broken: [string, unknown][] = [
    ['no object', 'x'],
    ['no id', { ...mark, id: '' }],
    ['no node', { ...mark, node: 7 }],
    ['a negative offset', { ...mark, offset: -1 }],
    ['an offset past what the engine reads', { ...mark, offset: 2 ** 31 }],
    ['an empty name', { ...mark, name: '' }],
    ['a long name', { ...mark, name: 'a'.repeat(MAX_BOOKMARK_NAME + 1) }],
    ['a NUL', { ...mark, name: 'a\0' }],
    ['a local time', { ...mark, createdAt: '2026-12-24T10:00:00' }],
  ];

  it('reads the bookmarks, with or without name, and counts what is not one', () => {
    const file = marked(mark, ...broken.map((b) => b[1]), unnamed, { ...mark, name: 'twice' });
    expect(bookmarksOf(file)).toEqual({ bookmarks: [mark, unnamed], unread: broken.length + 1 });
  });

  it.each(broken)('does not take %s for a bookmark', (_what, value) => {
    expect(bookmarkOf(value)).toBeNull();
    expect(parseMarkChange({ bookmarks: { set: [value], remove: [] } })).toBeNull();
  });

  it('takes a name of 200 characters, and 10000 bookmarks', () => {
    expect(bookmarkOf({ ...mark, name: 'a'.repeat(200) })).not.toBeNull();
    const many = Array.from({ length: MAX_BOOKMARKS + 1 }, (_x, i) => ({ ...mark, id: String(i) }));
    expect(bookmarksOf(marked(...many)).bookmarks).toHaveLength(10_000);
    expect(bookmarksOf(marked(...many)).unread).toBe(1);
  });

  it('goes to the file and back, in one order, keeping what it does not know', () => {
    const file = applyMarks(marked({ ...mark, colour: 'red' }, { id: 'b1' }), {
      bookmarks: {
        set: [Object.fromEntries(Object.entries({ ...mark, id: 'new' }).reverse()) as never],
        remove: [],
      },
    });
    const back = parseProjectFile(serializeProject(file));
    expect('file' in back && back.file.bookmarks).toEqual([
      { ...mark, colour: 'red' },
      { ...mark, id: 'new' },
      { id: 'b1' },
    ]);
    const written = JSON.parse(serializeProject(file)) as { bookmarks: object[] };
    expect(Object.keys(written.bookmarks[1] ?? {})).toEqual([
      'id',
      'node',
      'offset',
      'name',
      'createdAt',
    ]);
    const { definitions } = JSON.parse(
      readFileSync(new URL('../../../docs/forja-project.schema.json', import.meta.url), 'utf8'),
    ) as { definitions: { bookmark: object } };
    const valid = new Ajv().compile(definitions.bookmark);
    expect(valid(written.bookmarks[1]), JSON.stringify(valid.errors)).toBe(true);
    for (const [what, value] of broken) expect(valid(value), what).toBe(false);
  });

  it('loses the name taken off one, and leaves the notes alone', () => {
    const file = { ...marked(mark), notes: [note] };
    const bare: Bookmark = { id: mark.id, node: mark.node, offset: 4, createdAt: mark.createdAt };
    const next = applyMarks(file, { bookmarks: { set: [bare], remove: [] } });
    expect(next.bookmarks).toEqual([bare]);
    expect(next.notes).toBe(file.notes);
    expect(applyMarks(next, { bookmarks: { set: [], remove: [mark.id] } }).bookmarks).toEqual([]);
  });

  it('joins what was put while the file could not be read, the named one first', () => {
    const at = (id: string, offset: number, minute: number, name?: string): Bookmark => ({
      id,
      node: 'La;->m()V',
      offset,
      ...(name !== undefined && { name }),
      createdAt: `2026-12-24T10:0${String(minute)}:00.000Z`,
    });
    const file = marked(at('a', 1, 1, 'named'), at('b', 2, 1), at('c', 3, 5));
    const joinedFile = joinMarks(file, {
      notes: [],
      bookmarks: [at('d', 1, 3), at('e', 2, 3), at('f', 3, 3), at('g', 4, 3)],
    });
    expect(bookmarksOf(joinedFile).bookmarks.map((b) => b.id)).toEqual(['a', 'c', 'e', 'g']);
  });
});

describe('the session in ui (S3-03)', () => {
  const uiOfFile = (ui: unknown) => fileOf(JSON.stringify(withUi(ui))).ui;
  const withTree = (tree: unknown) => uiOfFile({ tabs: [tab], active: 0, tree });

  it('reads the tree and the first line in sight, and writes them back', () => {
    const ui = {
      tabs: [{ ...tab, top: 30 }],
      active: 0,
      tree: { expanded: ['pkg:a', 'pkg:a.b'], selected: 'La/b/C;', filter: 'C' },
    };
    const written = serializeProject(fileOf(JSON.stringify(withUi(ui))));
    expect(fileOf(written).ui).toEqual(ui);
    expect(parseUiWork(ui)).toEqual(ui);
  });

  it('keeps at most 2000 expanded ids, each once, the first ones', () => {
    const ids = Array.from({ length: MAX_EXPANDED + 5 }, (_, i) => `pkg:p${String(i)}`);
    expect(withTree({ expanded: ['pkg:p0', ...ids] }).tree?.expanded).toEqual(
      ids.slice(0, MAX_EXPANDED),
    );
  });

  it('leaves out what is wrong in them, and nothing else', () => {
    const long = 'x'.repeat(MAX_TEXT + 1);
    for (const tree of [null, 7, 'open', []]) {
      const ui = withTree(tree);
      expect(ui.tree).toBeUndefined();
      expect(ui.tabs).toEqual([tab]);
    }
    expect(withTree({ expanded: 'pkg:a', selected: 4, filter: 'x'.repeat(201) }).tree).toEqual({
      expanded: [],
    });
    expect(withTree({ expanded: [1, '', long, 'a\0', 'pkg:a'], selected: long }).tree).toEqual({
      expanded: ['pkg:a'],
    });
    for (const top of [0, -1, 1.5, '3', null, 2e9]) {
      expect(uiOfFile({ tabs: [{ ...tab, top }], active: 0 }).tabs).toEqual([tab]);
    }
  });

  it('opens a file of an older Forja, which has neither', () => {
    expect(uiOfFile({ tabs: [tab], active: 0 })).toEqual({ tabs: [tab], active: 0 });
  });

  it('refuses a tree from the window with a field it does not know', () => {
    expect(parseUiWork({ tabs: [], active: null, tree: { expanded: [], extra: 1 } })).toBeNull();
  });

  it('puts the new tree over the old one, keeping the fields only the file knows', () => {
    const old = {
      tabs: [{ ...tab, top: 9 }],
      active: 0,
      tree: { expanded: ['pkg:a'], selected: 'La;', filter: 'a', width: 3 },
    };
    const next = { tabs: [tab], active: 0, tree: { expanded: [] } };
    expect(mergeUi(old, next)).toEqual({
      tabs: [tab],
      active: 0,
      tree: { expanded: [], width: 3 },
    });
    expect(mergeUi(old, { tabs: [tab], active: 0 }).tree).toEqual(old.tree);
  });

  it('joins the trees of a file that could be read at last, and of the work done meanwhile', () => {
    const kept = {
      tabs: [],
      active: null,
      tree: { expanded: ['pkg:a', 'pkg:b'], selected: 'La;', filter: 'a', width: 3 },
    } as UiWork;
    const now = { tabs: [], active: null, tree: { expanded: ['pkg:b', 'pkg:c'], selected: 'Lc;' } };
    expect(joinUi(kept, now).tree).toEqual({
      expanded: ['pkg:b', 'pkg:c', 'pkg:a'],
      selected: 'Lc;',
      filter: 'a',
      width: 3,
    });
    expect(joinUi(kept, { tabs: [], active: null }).tree).toEqual(kept.tree);
    const many = Array.from({ length: MAX_EXPANDED }, (_, i) => `pkg:p${String(i)}`);
    expect(joinUi(kept, { ...now, tree: { expanded: many } }).tree?.expanded).toEqual(many);
  });
});

describe('renames', () => {
  const rename = (node: string, name: string) => ({ node, name });

  it('opens a file without them, and keeps the entries that are not one', () => {
    const none: Partial<ProjectFile> = { ...full };
    delete (none as Record<string, unknown>).renames;
    expect(renamesOf(fileOf(JSON.stringify(none)))).toEqual({ renames: [], unread: 0 });
    const bad = [{ node: 'La;' }, rename('Lb;', 'a b'), rename('Lc;', '<img>'), 7];
    const file = fileOf(JSON.stringify({ ...full, renames: [rename('La;', 'A'), ...bad] }));
    expect(renamesOf(file)).toEqual({ renames: [rename('La;', 'A')], unread: 4 });
    const after = applyRename(file, 'La;', [], null, '1.5.6').file;
    expect(after.renames).toEqual(bad);
    expect(fileOf(serializeProject(after)).renames).toEqual(bad);
  });

  it('keeps one entry for a family, and says what it was called', () => {
    const [a, b] = ['La;->m()V', 'Lb;->m()V'];
    const first = applyRename(minimal, a, [b], 'one', '1.5.6');
    expect(first.before).toBeNull();
    const second = applyRename(first.file, b, [a], 'two', '1.5.6');
    expect(second.before).toBe('one');
    expect(second.file.renames).toEqual([rename(b, 'two')]);
    // Only a variable's id depends on the jadx that made it.
    const local = applyRename(minimal, 'La;->f()V#var:1:2', [], 'v', '1.5.6').file;
    expect(local.renames).toEqual([{ ...rename('La;->f()V#var:1:2', 'v'), jadx: '1.5.6' }]);
  });
});

describe('the scripts of a file', () => {
  const script = (id: string, file = `${id}.js`) => ({
    id,
    file,
    enabled: true,
    createdAt: '2026-12-29T10:00:00.000Z',
  });
  const valid = new Ajv().compile(
    JSON.parse(
      readFileSync(new URL('../../../docs/forja-project.schema.json', import.meta.url), 'utf8'),
    ) as object,
  );
  const read = (file: ProjectFile) => {
    const again = parseProjectFile(serializeProject(file));
    if (!('file' in again)) throw new Error(again.detail);
    return again.file;
  };

  it('make it of format 2, and only while there is something of Frida', () => {
    const version = (file: ProjectFile) =>
      (JSON.parse(serializeProject(file)) as ProjectFile).formatVersion;
    expect(version(read(full))).toBe(1);
    const hooked = withScripts(full, [script('a')]);
    expect(version(hooked)).toBe(2);
    expect(valid(JSON.parse(serializeProject(hooked))), JSON.stringify(valid.errors)).toBe(true);
    expect(read(hooked)).toEqual(hooked);
    expect(serializeProject(withScripts(hooked, []))).toBe(serializeProject(full));
    expect(version(read({ ...full, frida: { scripts: [], patched: [{ file: 'x.apk' }] } }))).toBe(2);
    expect(version(read({ ...full, formatVersion: 2, frida: { scripts: [] } }))).toBe(1);
  });

  it('keep what a newer Forja added, and what is not a script', () => {
    const file = {
      ...full,
      frida: { scripts: [{ ...script('a'), more: 1 }, { file: '../x.js' }], target: { package: 'a.b' } },
    };
    expect(scriptsOf(read(file))).toEqual({ scripts: [script('a')], unread: 1 });
    const next = withScripts(read(file), [{ ...script('a'), enabled: false }, script('b')]);
    expect(next.frida).toEqual({
      scripts: [{ ...script('a'), enabled: false, more: 1 }, script('b'), { file: '../x.js' }],
      target: { package: 'a.b' },
    });
  });

  it('are left out one by one when they are hostile', () => {
    const names = [
      '../a.js', 'a/b.js', 'a\\b.js', '/etc/a.js', '..js', '.js', '.hidden.js', 'a.txt', 'a.js\n',
      'a\0.js', 'a\u202esj.js', 'a:b.js', ' a.js', `${'a'.repeat(98)}.js`, '', 3, null,
    ];
    for (const name of names) expect(isScriptFile(name), String(name)).toBe(false);
    for (const name of ['a.js', 'mi gancho ñ.js', 'a.b-c_1.js']) expect(isScriptFile(name)).toBe(true);
    const good = script('good');
    const scripts = [
      ...names.map((file, i) => ({ ...script(`n${String(i)}`), file })),
      { ...good, enabled: 'yes' },
      { ...good, createdAt: 'now' },
      good,
      script('good', 'other.js'), // the same id
      script('upper', 'GOOD.js'), // the same file in some systems
    ];
    const file = read({ ...full, frida: { scripts } });
    expect(scriptsOf(file)).toEqual({ scripts: [good], unread: scripts.length - 1 });
    for (const frida of [3, null, [], { scripts: {} }, { scripts: Array(1501).fill(0) }]) {
      expect(parseProjectFile(JSON.stringify({ ...full, frida }))).toMatchObject({ refused: 'damaged' });
    }
    const many = Array.from({ length: 501 }, (_, i) => script(String(i)));
    expect(scriptsOf(read({ ...full, frida: { scripts: many } }))).toMatchObject({ unread: 1 });
  });
});
