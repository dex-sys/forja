import { describe, expect, it } from 'vitest';
import {
  anchorKey,
  deleteNote,
  editsOf,
  MAX_STEPS,
  noteAt,
  redo,
  undo,
  writeNote,
  type Done,
  type Edits,
} from './edits';

const anchor = { node: 'La;->m()V', offset: 2 };
const now = '2026-12-24T10:00:00.000Z';
const later = '2026-12-24T11:00:00.000Z';
const must = (done: Done | null): Done => {
  if (!done) throw new Error('Nothing done');
  return done;
};
const added = (edits: Edits, text: string, newId = 'a') =>
  must(writeNote(edits, { anchor, newId }, text, now));

describe('the user’s edits', () => {
  it('adds a note, edits it and deletes it, saying what changed each time', () => {
    const first = added(editsOf([]), 'one');
    const note = { id: 'a', ...anchor, text: 'one', createdAt: now, updatedAt: now };
    expect(first.change).toEqual({ set: [note], remove: [] });
    expect(noteAt(first.edits.notes, anchor)).toEqual(note);
    const second = must(writeNote(first.edits, { id: 'a' }, 'two', later));
    expect(second.change.set).toEqual([{ ...note, text: 'two', updatedAt: later }]);
    const third = must(deleteNote(second.edits, 'a'));
    expect(third.change).toEqual({ set: [], remove: ['a'] });
    expect(third.edits.notes).toEqual([]);
  });

  it('keeps a declaration’s note with no offset, apart from the method’s instructions', () => {
    const { edits } = must(
      writeNote(editsOf([]), { anchor: { node: 'La;', offset: null }, newId: 'a' }, 'x', now),
    );
    expect(edits.notes[0]).not.toHaveProperty('offset');
    expect(noteAt(edits.notes, { node: 'La;', offset: null })).toBeDefined();
    expect(anchorKey('La;', 0)).not.toBe(anchorKey('La;', null));
  });

  it('does nothing with nothing to say, or with the same text', () => {
    expect(writeNote(editsOf([]), { anchor, newId: 'a' }, ' \n ', now)).toBeNull();
    const { edits } = added(editsOf([]), 'one');
    expect(writeNote(edits, { id: 'a' }, 'one', later)).toBeNull();
    expect(writeNote(edits, { id: 'gone' }, 'x', later)).toBeNull();
    expect(deleteNote(edits, 'gone')).toBeNull();
  });

  it('deletes a note saved with no text', () => {
    const { edits } = added(editsOf([]), 'one');
    expect(must(writeNote(edits, { id: 'a' }, '', later)).change).toEqual({
      set: [],
      remove: ['a'],
    });
  });

  it('cuts at 4000 characters, drops NULs, and takes no more than 10000 notes', () => {
    expect(added(editsOf([]), `\0${'x'.repeat(5000)}`).edits.notes[0]?.text).toBe('x'.repeat(4000));
    const note = added(editsOf([]), 'n').edits.notes[0];
    if (!note) throw new Error('No note');
    const full = editsOf(Array.from({ length: 10_000 }, (_, i) => ({ ...note, id: String(i) })));
    expect(writeNote(full, { anchor, newId: 'new' }, 'x', now)).toBeNull();
    expect(writeNote(full, { id: '5' }, 'x', now)).not.toBeNull();
  });

  it('undoes and redoes, in order', () => {
    const one = added(editsOf([]), 'one').edits;
    const two = must(writeNote(one, { id: 'a' }, 'two', later)).edits;
    const gone = must(deleteNote(two, 'a')).edits;
    const back = must(undo(gone));
    expect(back.change.set[0]?.text).toBe('two');
    const before = must(undo(back.edits));
    expect(before.edits.notes[0]?.text).toBe('one');
    const none = must(undo(before.edits));
    expect(none.change).toEqual({ set: [], remove: ['a'] });
    expect(undo(none.edits)).toBeNull();
    const again = must(redo(none.edits));
    expect(again.change.set[0]?.text).toBe('one');
    expect(redo(must(redo(again.edits)).edits)?.change).toEqual({ set: [], remove: ['a'] });
  });

  it('forgets what was undone once something else is done', () => {
    const one = added(editsOf([]), 'one').edits;
    const undone = must(undo(one)).edits;
    expect(redo(added(undone, 'other', 'b').edits)).toBeNull();
  });

  it(`keeps ${String(MAX_STEPS)} steps`, () => {
    let { edits } = added(editsOf([]), '0');
    for (let i = 1; i <= MAX_STEPS + 5; i++) {
      edits = must(writeNote(edits, { id: 'a' }, String(i), now)).edits;
    }
    expect(edits.undo).toHaveLength(MAX_STEPS);
  });
});
