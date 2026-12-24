import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION,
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
  ['no inputs', { ...full, inputs: [] }],
  ['inputs that are not a list', { ...full, inputs: {} }],
  ['a SHA-256 that is not one', withInput({ sha256: 'A'.repeat(64) })],
  ['a size that is not one', withInput({ size: -1 })],
  ['an empty path', withInput({ path: '' })],
  ['a path with a NUL', withInput({ path: 'a\0b' })],
  ['notes that are not a list', { ...full, notes: 'x' }],
  ['a tab of no known kind', withUi({ tabs: [{ ...tab, kind: 'package' }], active: 0 })],
  ['a tab with no known view', withUi({ tabs: [{ ...tab, view: 'html' }], active: 0 })],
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
    expect(parsed({ ...full, formatVersion: 2 })).toEqual({ refused: 'newer', detail: '2' });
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
    expect(FORMAT_VERSION).toBe(1);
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
    expect(valid({ ...full, formatVersion: 2 })).toBe(false);
    expect(valid({ ...full, ui: undefined })).toBe(false);
  });
});
