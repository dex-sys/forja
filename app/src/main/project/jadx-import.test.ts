import { describe, expect, it } from 'vitest';
import type { ImportPlan, Left } from '@shared/jadx-project';
import { importQuestion, shownPath } from './jadx-import';

const plan = (more: Partial<ImportPlan>) =>
  ({ names: 0, notes: 0, locals: 0, same: 0, left: [], ...more }) as ImportPlan;
const lines = (more: Partial<ImportPlan>, files: string[] = []) =>
  importQuestion(plan(more), { files }, '/in/y.apk').detail.split('\n');

describe('the question before importing', () => {
  it('says only what applies', () => {
    expect(importQuestion(plan({ names: 38, notes: 1 }), { files: ['y.apk'] }, '/in/y.apk')).toEqual({
      message: 'Import 38 names and 1 note?',
      detail: 'The APK is opened again. Ctrl+Z cannot undo this.',
      list: null,
      some: true,
    });
    expect(lines({ names: 9, locals: 7, same: 1 }, ['x.apk'])).toEqual([
      'This project was made for x.apk; y.apk is open.',
      '7 names are of local variables: another version of jadx may number them differently.',
      '1 is already in your project.',
      'The APK is opened again. Ctrl+Z cannot undo this.',
    ]);
    expect(lines({ names: 1, locals: 1 })[0]).toBe(
      '1 name is of a local variable: another version of jadx may number it differently.',
    );
  });

  it('shows ten of what is left out, counts the rest, and copies all', () => {
    const left: Left[] = Array.from({ length: 12 }, (_, i) => ({ what: `L${String(i)};`, why: 'no' }));
    const all = [...left, { what: '5 more names', why: 'over', count: 5 }];
    const question = importQuestion(plan({ left: all }), { files: [] }, '/in/y.apk');
    const shown = question.detail.split('\n');
    expect(question).toMatchObject({ message: 'There is nothing to import', some: false });
    expect(shown[0]).toBe('17 will not be imported:');
    expect(shown.at(-1)).toBe('and 7 more');
    expect(shown).toHaveLength(12);
    expect(question.list?.trimEnd().split('\n')).toHaveLength(13);
  });

  it('keeps the name in sight after a long id', () => {
    const what = `La;->m(${'Ljava/lang/Object;'.repeat(30)})V as total`;
    const line = lines({ left: [{ what, why: 'no' }] }).at(-1) ?? '';
    expect(line).toMatch(/^La;->m\(.*….*\)V as total: no$/);
    expect(line.length).toBeLessThan(210);
  });

  it('writes out what would hide or reorder a text of the file', () => {
    expect(shownPath('a\u202Eb\nc')).toBe('a\\u{202e}b\\u{a}c');
    // Each one takes eight: together they would push the buttons out of the screen.
    expect(shownPath('\u202e'.repeat(1000)).length).toBeLessThanOrEqual(1000);
    expect(lines({ left: [{ what: 'a\nb', why: 'no' }] })).toContain('a\\u{a}b: no');
  });
});
