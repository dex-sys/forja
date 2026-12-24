import { describe, expect, it } from 'vitest';
import type { Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { listMarks, stepFrom } from './list';
import { memberName, rowName } from './names';

const note = (id: string, node: string, text: string, offset?: number): Note => ({
  id,
  node,
  text,
  ...(offset !== undefined && { offset }),
  createdAt: '2026-12-24T10:00:00Z',
  updatedAt: '2026-12-24T10:00:00Z',
});
const named = (id: string, owner: string, name: string, order: number): NodeDescription => ({
  id,
  kind: id.includes('->') ? 'method' : 'class',
  name,
  owner,
  classId: `La/${owner.split('.')[0] ?? ''};`,
  top: owner.split('.')[0] ?? '',
  pkg: 'a',
  params: id.includes('(') ? '(int)' : null,
  order,
  signature: '',
});
const names = new Map<string, NodeDescription | null>([
  ['La/B;->z(I)V', named('La/B;->z(I)V', 'B', 'z', 1)],
  ['La/B;->a(I)V', named('La/B;->a(I)V', 'B', 'a', 2)],
  ['La/A$I;', named('La/A$I;', 'A.I', 'I', 0)],
  ['La/Gone;->m()V', null],
]);
const notes = [
  note('gone', 'La/Gone;->m()V', 'lost'),
  note('later', 'La/B;->a(I)V', 'second member'),
  note('deep', 'La/B;->z(I)V', 'at 8', 8),
  note('shallow', 'La/B;->z(I)V', 'at 2', 2),
  note('decl', 'La/B;->z(I)V', 'on the method'),
  note('inner', 'La/A$I;', 'the Class'),
];
const texts = (query: string) =>
  listMarks(notes, names, query, (n) => n.text).groups.map((g) => [
    g.name,
    g.rows.map((r) => r.mark.id),
  ]);

describe('the panel’s list', () => {
  it('groups by class, in the order of the code, what the APK lacks last', () => {
    expect(texts('')).toEqual([
      ['A', ['inner']],
      ['B', ['shallow', 'deep', 'later']].map((v, i) => (i ? ['decl', ...(v as string[])] : v)),
      ['Not in this APK', ['gone']],
    ]);
  });

  it('filters by text, class and member', () => {
    expect(texts('AT 8')).toEqual([['B', ['deep']]]);
    expect(texts('A.I')).toEqual([['A', ['inner']]]);
    expect(texts('b.a')).toEqual([['B', ['later']]]);
    expect(texts('gone.m')).toEqual([['Not in this APK', ['gone']]]);
    expect(texts('nothing')).toEqual([]);
  });

  it('waits for the names', () => {
    expect(listMarks(notes, new Map(), '', (n) => n.text)).toEqual({ loading: true, groups: [] });
  });

  it('names a member, or says it from its raw id', () => {
    expect(memberName('La/B;->a(I)V', names.get('La/B;->a(I)V'))).toBe('B.a');
    expect(memberName('La/Gone;->m()V', null)).toBe('Gone.m');
    expect(memberName('La/Gone;', undefined)).toBe('Gone');
    expect(rowName('La/B;->a(I)V', names.get('La/B;->a(I)V') ?? null)).toBe('a(int)');
    expect(rowName('La/A$I;', names.get('La/A$I;') ?? null)).toBe('class A.I');
  });
});

describe('the next and previous bookmark', () => {
  const ids = ['a', 'b', 'c'];

  it('starts at an end, and goes round', () => {
    expect(stepFrom(ids, null, 1)).toBe(0);
    expect(stepFrom(ids, null, -1)).toBe(2);
    expect(stepFrom(ids, { id: 'b', at: 1 }, 1)).toBe(2);
    expect(stepFrom(ids, { id: 'c', at: 2 }, 1)).toBe(0);
    expect(stepFrom(ids, { id: 'a', at: 0 }, -1)).toBe(2);
  });

  it('follows the one gone to, wherever it is now', () => {
    expect(stepFrom(ids, { id: 'c', at: 0 }, -1)).toBe(1);
  });

  it('goes on from the place of one that is gone', () => {
    expect(stepFrom(ids, { id: 'gone', at: 1 }, 1)).toBe(1);
    expect(stepFrom(ids, { id: 'gone', at: 1 }, -1)).toBe(0);
    expect(stepFrom(ids, { id: 'gone', at: 3 }, 1)).toBe(0);
    expect(stepFrom(ids, { id: 'gone', at: 0 }, -1)).toBe(2);
  });
});
