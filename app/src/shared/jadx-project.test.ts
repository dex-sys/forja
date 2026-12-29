import { describe, expect, it } from 'vitest';
import {
  parseJadxProject,
  planImport,
  withImported,
  withoutImported,
  type JadxChecked,
  type JadxProject,
} from './jadx-project';
import { MAX_MARK_NODE, newProject, renamesOf, type ProjectFile } from './project-file';

const M = 'm(I)V';
const method = (shortId = M) => ({ refType: 'METHOD', declClass: 'com.a.B$C', shortId });
const cls = { refType: 'CLASS', declClass: 'com.a.B$C' };
const at = (attachType: unknown, index: unknown) => ({ attachType, index });

function parsed(codeData: unknown, more: object = {}): JadxProject {
  const found = parseJadxProject(JSON.stringify({ projectVersion: 2, files: [], codeData, ...more }));
  if ('refused' in found) throw new Error(found.refused);
  return found;
}

describe('a jadx-gui project', () => {
  it('gives its names and comments with Forja’s ids', () => {
    const found = parsed(
      {
        renames: [
          { nodeRef: cls, newName: 'Ledger' },
          { nodeRef: { refType: 'FIELD', declClass: 'com.a.B', shortId: 'f:[I' }, newName: 'sum' },
          { nodeRef: method(), newName: 'add' },
          { nodeRef: method(), codeRef: at('MTH_ARG', 0), newName: 'n' },
          { nodeRef: method(), codeRef: at('VAR', (3 << 16) | 2), newName: 'total' },
        ],
        comments: [
          { nodeRef: cls, comment: 'on the class', style: 'JAVADOC' },
          { nodeRef: method(), codeRef: at('INSN', 7), comment: 'here' },
        ],
      },
      { files: ['../in/x.apk', 'C:\\w\\y.apk'] },
    );
    expect(found).toEqual({
      renames: [
        { node: 'Lcom/a/B$C;', name: 'Ledger' },
        { node: 'Lcom/a/B;->f:[I', name: 'sum' },
        { node: 'Lcom/a/B$C;->m(I)V', name: 'add' },
        { node: 'Lcom/a/B$C;->m(I)V#arg:0', name: 'n' },
        { node: 'Lcom/a/B$C;->m(I)V#var:3:2', name: 'total' },
      ],
      comments: [
        { node: 'Lcom/a/B$C;', text: 'on the class' },
        { node: 'Lcom/a/B$C;->m(I)V', offset: 7, text: 'here' },
      ],
      files: ['x.apk', 'y.apk'],
      left: [],
    });
  });

  it('lists what Forja has no place for', () => {
    const pkg = { refType: 'PKG', declClass: 'com.a', shortId: '' };
    const { renames, comments, left } = parsed({
      renames: [
        { nodeRef: pkg, newName: 'b' },
        { nodeRef: method(), codeRef: at('CATCH', 1), newName: 'e' },
        { nodeRef: cls, newName: 'record' },
      ],
      comments: [
        { nodeRef: pkg, comment: 'x' },
        { nodeRef: method(), codeRef: at('VAR', 1), comment: 'x' },
      ],
    });
    expect([renames, comments]).toEqual([[], []]);
    expect(left.map((l) => l.why)).toEqual([
      'Forja does not rename packages',
      'Forja cannot rename it',
      'not a valid name',
      'Forja has no notes there',
      'Forja has no notes there',
    ]);
  });

  it.each([
    ['no reference', { newName: 'x' }],
    ['a name that is not one', { nodeRef: cls, newName: 7 }],
    ['an unknown kind', { nodeRef: { ...cls, refType: 'constructor' }, newName: 'x' }],
    ['a class that is another id', { nodeRef: { ...cls, declClass: 'a;->m()V#arg:0' }, newName: 'x' }],
    ['a method that is a variable', { nodeRef: method('m()V#arg:0'), newName: 'x' }],
    ['a NUL', { nodeRef: { ...cls, declClass: 'a\0b' }, newName: 'x' }],
    ['a class that is too long', { nodeRef: { ...cls, declClass: 'a'.repeat(MAX_MARK_NODE) }, newName: 'x' }],
    ['a negative index', { nodeRef: method(), codeRef: at('VAR', -1), newName: 'x' }],
    ['an index past an int', { nodeRef: method(), codeRef: at('VAR', 2 ** 31), newName: 'x' }],
    ['an index that is text', { nodeRef: method(), codeRef: at('VAR', '1'), newName: 'x' }],
    ['a part of a class', { nodeRef: cls, codeRef: at('VAR', 1), newName: 'x' }],
    ['a list', []],
    ['null', null],
  ])('lists an entry with %s, and reads the rest', (_what, bad) => {
    const good = { nodeRef: cls, newName: 'Fine' };
    const { renames, left } = parsed({ renames: [bad, good] });
    expect(renames).toEqual([{ node: 'Lcom/a/B$C;', name: 'Fine' }]);
    expect(left).toEqual([{ what: 'Name 1', why: 'not a valid entry' }]);
  });

  it('lists a comment with a NUL, an offset that is not one, or no text', () => {
    const { comments, left } = parsed({
      comments: [
        { nodeRef: cls, comment: 'a\0b' },
        { nodeRef: method(), codeRef: at('INSN', 1.5), comment: 'x' },
        { nodeRef: cls, comment: ' ' },
      ],
    });
    expect(comments).toEqual([]);
    expect(left).toHaveLength(3);
  });

  it('reads 10,000 of each list, and counts the rest', () => {
    const renames = Array.from({ length: 10_002 }, () => ({ nodeRef: cls, newName: 'a' }));
    const found = parsed({ renames });
    expect(found.renames).toHaveLength(10_000);
    expect(found.left).toEqual([{ what: '2 more names', why: 'over the limit of 10,000', count: 2 }]);
  });

  it.each([
    ['damaged', '{'],
    ['damaged', '{"files": [], "__proto__": {"a": 1}}'],
    ['damaged', `{"files": ${'['.repeat(66)}${']'.repeat(66)}}`],
    ['damaged', '{"files": [], "codeData": 1}'],
    ['damaged', '{"files": [], "codeData": {"renames": {}}}'],
    ['notAProject', '[]'],
    ['notAProject', '{"format": "forja-project"}'],
  ])('is refused as %s: %s', (refused, content) => {
    expect(parseJadxProject(content)).toEqual({ refused });
  });
});

it('does not count a variable whose id is too long to be kept', () => {
  const long = `m(${'I'.repeat(MAX_MARK_NODE - 'Lcom/a/B$C;->m()V'.length)})V`;
  const found = parsed({
    renames: [{ nodeRef: method(long), codeRef: at('MTH_ARG', 0), newName: 'n' }],
  });
  expect(found.renames).toEqual([]);
  expect(found.left.map((l) => l.why)).toEqual(['not a valid entry']);
});

describe('the plan of an import', () => {
  const time = '2026-12-24T18:00:00.000Z';
  const empty = newProject(
    { path: 'a.apk', sha256: 'a'.repeat(64), size: 1 },
    { app: '', jadx: '', protocol: '' },
  );
  const note = (node: string, text: string, offset?: number) => ({
    id: `mine ${node}`,
    node,
    ...(offset !== undefined && { offset }),
    text,
    createdAt: time,
    updatedAt: time,
  });
  /** With an engine that knows it all, but what `reasons` says. */
  const plan = (
    file: ProjectFile,
    { renames = [], comments = [] }: Partial<JadxProject>,
    { family = {}, nodes, ...more }: Partial<Omit<JadxChecked, 'names'>> & {
      family?: Record<string, string[]>;
    } = {},
  ) => {
    let ids = 0;
    return planImport(
      file,
      { renames, comments, files: [], left: [] },
      {
        names: renames.map(({ node }) => ({ node, family: family[node] ?? [] })),
        nodes: nodes ?? new Set(comments.map((c) => c.node)),
        jadx: '1.5.6',
        ...more,
      },
      { time, newId: () => `new ${String(++ids)}` },
    );
  };

  it('never takes the place of a name of the user, also of a method of its family', () => {
    const file = { ...empty, renames: [{ node: 'LSub;->a()V', name: 'mine' }] };
    const base = { node: 'LBase;->a()V', name: 'theirs' };
    const family = { [base.node]: ['LSub;->a()V'] };
    const result = plan(file, { renames: [base, { node: 'LX;', name: 'X' }] }, { family });
    expect(renamesOf(withImported(file, result.added)).renames).toEqual([
      { node: 'LSub;->a()V', name: 'mine' },
      { node: 'LX;', name: 'X' },
    ]);
    expect(result.left).toEqual([{ what: 'LBase;->a()V as theirs', why: 'you already named it' }]);
    expect(result.names).toBe(1);
  });

  it('leaves the user’s note, and joins the comments of one place', () => {
    const file = { ...empty, notes: [note('La;', 'mine')] };
    const result = plan(file, {
      comments: [
        { node: 'La;', text: 'theirs' },
        { node: 'La;->m()V', offset: 3, text: 'one' },
        { node: 'La;->m()V', offset: 3, text: 'two' },
        { node: 'La;->m()V', text: 'x'.repeat(4001) },
      ],
    });
    expect(withImported(file, result.added).notes).toEqual([
      note('La;', 'mine'),
      { ...note('La;->m()V', 'one\ntwo', 3), id: 'new 1' },
    ]);
    expect(result.left.map((l) => l.why)).toEqual([
      'you already have a note there',
      'longer than 4,000 characters',
    ]);
  });

  it('changes nothing the second time', () => {
    const file = {
      renames: [{ node: 'La;', name: 'A' }, { node: 'La;->m()V#var:1:2', name: 'n' }],
      comments: [{ node: 'La;', text: 'one' }, { node: 'La;', text: 'two' }],
    };
    const first = plan(empty, file);
    expect(first).toMatchObject({ names: 2, notes: 1, locals: 1, same: 0, left: [] });
    const after = withImported(empty, first.added);
    expect(after.renames[1]).toEqual({ node: 'La;->m()V#var:1:2', name: 'n', jadx: '1.5.6' });
    const again = plan(after, file);
    expect(again).toMatchObject({ names: 0, notes: 0, same: 3, left: [] });
    expect(withImported(after, again.added)).toEqual(after);
    // And it can be taken out again, with what the user did after it left there.
    const more = { ...after, notes: [...after.notes, note('Lz;', 'mine')] };
    expect(withoutImported(more, first.added)).toEqual({ ...empty, notes: [note('Lz;', 'mine')] });
  });

  it('says that a variable has a name of another version of jadx, which is not applied', () => {
    const node = 'La;->m()V#var:3:1';
    const file = { ...empty, renames: [{ node, name: 'key', jadx: '1.5.0' }] };
    for (const name of ['total', 'key']) {
      expect(plan(file, { renames: [{ node, name }] })).toMatchObject({
        names: 0,
        same: 0,
        left: [{ why: 'you named it with another version of jadx' }],
      });
    }
  });

  it('takes as many comments as fit without stopping the app', () => {
    const comments = Array.from({ length: 10_000 }, (_, i) => ({ node: 'La;->m()V', offset: i, text: 'x' }));
    const start = performance.now();
    const file = withImported(empty, plan(empty, { comments }).added);
    // One by one over the whole list it took seconds.
    expect(performance.now() - start).toBeLessThan(1000);
    expect(file.notes).toHaveLength(10_000);
  });

  it('lists what the APK does not have, and what goes over the limit', () => {
    const renames = Array.from({ length: 9_999 }, (_, i) => ({ node: `L${String(i)};`, name: 'a' }));
    const result = plan(
      { ...empty, renames },
      {
        renames: [{ node: 'La;', name: 'A' }, { node: 'Lb;', name: 'B' }],
        comments: [{ node: 'LGone;', text: 'x' }],
      },
      { nodes: new Set() },
    );
    expect(result.names).toBe(1);
    expect(result.left.map((l) => l.why)).toEqual(['over the limit of 10,000', 'not in this APK']);
  });
});
