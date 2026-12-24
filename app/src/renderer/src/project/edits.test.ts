import { describe, expect, it } from 'vitest';
import {
  anchorKey,
  deleteNote,
  editsOf,
  MAX_STEPS,
  addBookmark,
  deleteBookmarks,
  markAt,
  nameBookmark,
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
    expect(first.change).toEqual({ notes: { set: [note], remove: [] } });
    expect(markAt(first.edits.notes, anchor)).toEqual(note);
    const second = must(writeNote(first.edits, { id: 'a' }, 'two', later));
    expect(second.change.notes?.set).toEqual([{ ...note, text: 'two', updatedAt: later }]);
    const third = must(deleteNote(second.edits, 'a'));
    expect(third.change).toEqual({ notes: { set: [], remove: ['a'] } });
    expect(third.edits.notes).toEqual([]);
  });

  it('keeps a declaration’s note with no offset, apart from the method’s instructions', () => {
    const { edits } = must(
      writeNote(editsOf([]), { anchor: { node: 'La;', offset: null }, newId: 'a' }, 'x', now),
    );
    expect(edits.notes[0]).not.toHaveProperty('offset');
    expect(markAt(edits.notes, { node: 'La;', offset: null })).toBeDefined();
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
      notes: { set: [], remove: ['a'] },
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
    expect(back.change.notes?.set[0]?.text).toBe('two');
    const before = must(undo(back.edits));
    expect(before.edits.notes[0]?.text).toBe('one');
    const none = must(undo(before.edits));
    expect(none.change).toEqual({ notes: { set: [], remove: ['a'] } });
    expect(undo(none.edits)).toBeNull();
    const again = must(redo(none.edits));
    expect(again.change.notes?.set[0]?.text).toBe('one');
    expect(redo(must(redo(again.edits)).edits)?.change).toEqual({
      notes: { set: [], remove: ['a'] },
    });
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

describe('the user’s bookmarks', () => {
  const put = (edits: Edits, newId = 'm') => must(addBookmark(edits, anchor, newId, now));

  it('are put, named and taken off, with no name kept when it is empty', () => {
    const first = put(editsOf([]));
    const bare = { id: 'm', ...anchor, createdAt: now };
    expect(first.change).toEqual({ bookmarks: { set: [bare], remove: [] } });
    expect(markAt(first.edits.bookmarks, anchor)).toEqual(bare);
    const named = must(nameBookmark(first.edits, 'm', '  the\nkey \0 '));
    expect(named.edits.bookmarks).toEqual([{ ...bare, name: 'the key' }]);
    expect(nameBookmark(named.edits, 'm', 'the key')).toBeNull();
    expect(must(nameBookmark(named.edits, 'm', ' ')).edits.bookmarks).toEqual([bare]);
    expect(nameBookmark(named.edits, 'gone', 'x')).toBeNull();
    const gone = must(deleteBookmarks(named.edits, ['m']));
    expect(gone.change).toEqual({ bookmarks: { set: [], remove: ['m'] } });
    expect(deleteBookmarks(gone.edits, ['m'])).toBeNull();
  });

  it('takes off the bookmarks of a line in one step', () => {
    const at = (offset: number) => ({ node: 'Lp/A;->m()V', offset });
    const one = must(addBookmark(editsOf([]), at(1), 'a', now)).edits;
    const two = must(addBookmark(one, at(2), 'b', now)).edits;
    const all = must(addBookmark(two, at(9), 'c', now)).edits;
    const gone = must(deleteBookmarks(all, ['a', 'b']));
    expect(gone.edits.bookmarks.map((b) => b.id)).toEqual(['c']);
    expect(gone.change).toEqual({ bookmarks: { set: [], remove: ['a', 'b'] } });
    const back = must(undo(gone.edits));
    expect(back.edits.bookmarks.map((b) => b.id).sort()).toEqual(['a', 'b', 'c']);
    expect(back.change.bookmarks?.set.map((b) => b.id)).toEqual(['a', 'b']);
    const again = must(redo(back.edits));
    expect(again.edits.bookmarks.map((b) => b.id)).toEqual(['c']);
    expect(again.change).toEqual({ bookmarks: { set: [], remove: ['a', 'b'] } });
  });

  it('share the notes’ stack: undo goes back through both, in order', () => {
    const note = added(editsOf([]), 'one').edits;
    const both = put(note).edits;
    const first = must(undo(both));
    expect(first.change).toEqual({ bookmarks: { set: [], remove: ['m'] } });
    expect(first.edits.notes).toHaveLength(1);
    const second = must(undo(first.edits));
    expect(second.change).toEqual({ notes: { set: [], remove: ['a'] } });
    const again = must(redo(must(redo(second.edits)).edits));
    expect(again.edits.notes).toHaveLength(1);
    expect(again.edits.bookmarks).toHaveLength(1);
  });

  it('cuts a name at 200 characters, and takes no more than 10000', () => {
    const named = must(addBookmark(editsOf([]), anchor, 'm', now, 'x'.repeat(300)));
    expect(named.edits.bookmarks[0]?.name).toHaveLength(200);
    const one = put(editsOf([])).edits.bookmarks[0];
    if (!one) throw new Error('No bookmark');
    const full = editsOf(
      [],
      Array.from({ length: 10_000 }, (_, i) => ({ ...one, id: String(i) })),
    );
    expect(addBookmark(full, anchor, 'new', now)).toBeNull();
    expect(nameBookmark(full, '5', 'x')).not.toBeNull();
  });
});
