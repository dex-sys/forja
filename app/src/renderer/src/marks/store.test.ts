import { describe, expect, it, vi } from 'vitest';
import {
  MAX_BOOKMARKS,
  MAX_MARK_NODE,
  MAX_NOTES,
  parseMarkChange,
  type Bookmark,
  type Note,
} from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { MarksStore, type MarksApi } from './store';

const now = '2026-12-24T10:00:00.000Z';
const note = (id: string, node: string, text: string): Note => ({
  id,
  node,
  text,
  createdAt: now,
  updatedAt: now,
});
const found = { kind: 'class', name: 'A' } as NodeDescription;

function storeOf(
  notes: readonly Note[],
  describe: MarksApi['describe'] = () => Promise.resolve(null),
  bookmarks: readonly Bookmark[] = [],
) {
  const send = vi.fn();
  const work = { notes, bookmarks, unread: 0, unreadBookmarks: 0 };
  return { send, store: new MarksStore(work, { send, describe }) };
}
const textsOf = (store: MarksStore) => store.snapshot().edits.notes.map((n) => n.text);

describe('writing', () => {
  it('writes a note anew when the file read meanwhile does not have it', () => {
    const { store, send } = storeOf([]);
    expect(store.write(note('gone', 'La;', 'old'), 'new')).toBe(true);
    expect(textsOf(store)).toEqual(['new']);
    expect(send).toHaveBeenCalledOnce();
  });

  it('keeps the text of a note that came to its place meanwhile', () => {
    const { store } = storeOf([note('theirs', 'La;', 'theirs')]);
    expect(store.write({ node: 'La;', offset: null }, 'mine')).toBe(true);
    expect(textsOf(store)).toEqual(['theirs\nmine']);
    expect(store.write({ node: 'La;', offset: null }, ' ')).toBe(true);
    expect(textsOf(store)).toEqual(['theirs\nmine']);
  });

  it('says when there is no room, and sends nothing', () => {
    const { store, send } = storeOf(
      Array.from({ length: MAX_NOTES }, (_, i) => note(String(i), 'La;', 'x')),
    );
    expect(store.write({ node: 'Lb;', offset: null }, 'one more')).toBe(false);
    expect(send).not.toHaveBeenCalled();
    expect(store.write({ id: '3', node: 'La;' }, 'changed')).toBe(true);
    expect(store.write({ node: 'Lb;', offset: null }, '')).toBe(true);
  });

  it('does not take one on a name the project cannot keep, and takes the longest it can (#189)', async () => {
    const { store, send } = storeOf([]);
    const over = { node: 'x'.repeat(MAX_MARK_NODE + 1), offset: 3 };
    expect(store.write(over, 'mine')).toBe(false);
    expect(store.toggleBookmark(over)).toBe('tooLong');
    expect(send).not.toHaveBeenCalled();
    await expect(store.rename(over.node, 'm', 'n')).rejects.toThrow('too long');
    const most = { node: 'x'.repeat(MAX_MARK_NODE), offset: 3 };
    expect(store.write(most, 'mine')).toBe(true);
    expect(store.toggleBookmark(most)).toBe('added');
    for (const [change] of send.mock.calls) expect(parseMarkChange(change)).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('the names', () => {
  it('says when they fail, does not insist, and asks again when told to', async () => {
    const ask = vi
      .fn<MarksApi['describe']>()
      .mockRejectedValueOnce(new Error('no engine'))
      .mockResolvedValueOnce(null)
      .mockResolvedValue([found]);
    const { store } = storeOf([], ask);
    void store.describe(['La;']);
    await vi.waitFor(() => {
      expect(store.snapshot().failed).toBe(true);
    });
    void store.describe(['La;']);
    expect(ask).toHaveBeenCalledOnce();
    store.retry();
    expect(store.snapshot().failed).toBe(false);
    await vi.waitFor(() => {
      expect(store.snapshot().failed).toBe(true);
    });
    store.retry();
    await vi.waitFor(() => {
      expect(store.snapshot().names.get('La;')).toBe(found);
    });
    expect(store.snapshot().failed).toBe(false);
  });
});

describe('bookmarks', () => {
  const bookmark = (id: string, node: string): Bookmark => ({ id, node, createdAt: now });
  const anchor = { node: 'La;', offset: null };

  it('puts one and takes it off again, telling the file each time', () => {
    const { store, send } = storeOf([]);
    expect(store.toggleBookmark(anchor)).toBe('added');
    expect(store.snapshot().edits.bookmarks).toHaveLength(1);
    expect(store.toggleBookmark(anchor)).toBe('removed');
    expect(store.snapshot().edits.bookmarks).toEqual([]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('says when there is no room, and still takes one off', () => {
    const many = Array.from({ length: MAX_BOOKMARKS }, (_, i) =>
      bookmark(String(i), `L${String(i)};`),
    );
    const { store, send } = storeOf([], undefined, many);
    expect(store.toggleBookmark(anchor)).toBe('full');
    expect(send).not.toHaveBeenCalled();
    expect(store.nameBookmark(bookmark('gone', 'La;'), 'x')).toBe(false);
    expect(store.toggleBookmark({ node: 'L3;', offset: null })).toBe('removed');
  });

  it('puts anew, with its name, one that went while it was being named', () => {
    const { store } = storeOf([]);
    expect(store.nameBookmark(bookmark('gone', 'La;'), 'the key')).toBe(true);
    expect(store.snapshot().edits.bookmarks).toMatchObject([{ node: 'La;', name: 'the key' }]);
    expect(store.nameBookmark(bookmark('gone', 'Lb;'), ' ')).toBe(true);
    expect(store.snapshot().edits.bookmarks).toHaveLength(1);
  });

  it('keeps the line seen in Java over the one seen in smali', () => {
    const { store } = storeOf([]);
    const line = () => store.snapshot().lines.get('La;@');
    store.see(new Map([['La;@', { text: '.method', view: 'smali' }]]));
    expect(line()?.text).toBe('.method');
    store.see(new Map([['La;@', { text: 'void m() {', view: 'java' }]]));
    store.see(new Map([['La;@', { text: '.method', view: 'smali' }]]));
    expect(line()?.text).toBe('void m() {');
  });
});

describe('many names', () => {
  it('are asked in requests the engine takes, and waited for by all who ask', async () => {
    const ids = Array.from({ length: 10_001 }, (_, i) => `L${String(i)};`);
    const ask = vi.fn<MarksApi['describe']>((some) => Promise.resolve(some.map(() => found)));
    const { store } = storeOf([], ask);
    void store.describe(ids);
    await store.describe(ids);
    expect(ask.mock.calls.map(([some]) => some.length)).toEqual([10_000, 1]);
    expect(store.snapshot().names.size).toBe(10_001);
  });
});

describe('renames', () => {
  const done = (name: string | null, before: string | null) => ({
    name: name ?? 'a',
    before,
    changed: ['La;'],
    family: [],
  });

  it('undoes a rename asked just before, not the note before it', async () => {
    const asked: (string | null)[] = [];
    const rename = vi.fn((_node: string, name: string | null) => {
      asked.push(name);
      return Promise.resolve(done(name, asked.length === 1 ? null : 'token'));
    });
    const work = { notes: [], bookmarks: [], unread: 0, unreadBookmarks: 0 };
    const store = new MarksStore(work, { send: vi.fn(), describe: () => Promise.resolve(null), rename });
    store.write({ node: 'La;', offset: null }, 'mine');
    const renaming = store.rename('La;', 'a', 'token');
    expect(store.undo()).toBe(true);
    await renaming;
    await vi.waitFor(() => {
      expect(asked).toEqual(['token', null]);
    });
    expect(textsOf(store)).toEqual(['mine']);
    expect(store.snapshot().renamed.size).toBe(0);
    expect(store.snapshot().edits.redo.map((s) => s.kind)).toEqual(['rename']);
    expect(store.redo()).toBe(true);
    await vi.waitFor(() => {
      expect(asked).toEqual(['token', null, 'token']);
    });
  });

  it('reads the names again when the engine is back, if a rename could not', async () => {
    const named = (name: string) => [
      { id: 'La;', kind: 'class', name, owner: name, classId: 'La;', top: name, pkg: '', params: null, order: 0, signature: '' },
    ];
    const describeIds = vi
      .fn<MarksApi['describe']>()
      .mockResolvedValueOnce(named('a'))
      .mockRejectedValueOnce(new Error('stopped'))
      .mockResolvedValue(named('token'));
    const store = new MarksStore(
      { notes: [], bookmarks: [], unread: 0, unreadBookmarks: 0 },
      { send: vi.fn(), describe: describeIds, rename: () => Promise.resolve(done('token', null)) },
    );
    await store.describe(['La;']);
    await store.rename('La;', 'a', 'token');
    await vi.waitFor(() => {
      expect(describeIds).toHaveBeenCalledTimes(2);
    });
    store.retry();
    await vi.waitFor(() => {
      expect(store.snapshot().names.get('La;')?.name).toBe('token');
    });
  });

  it('drops an undo that is refused, and keeps one that could not be asked', async () => {
    const rename = vi
      .fn<NonNullable<MarksApi['rename']>>()
      .mockResolvedValueOnce(done('token', null))
      .mockRejectedValueOnce(new Error('stopped'))
      .mockResolvedValueOnce({ refused: 'taken' });
    const failed = vi.fn();
    const store = new MarksStore(
      { notes: [], bookmarks: [], unread: 0, unreadBookmarks: 0 },
      { send: vi.fn(), describe: () => Promise.resolve(null), rename, onRenameFailed: failed },
    );
    await store.rename('La;', 'a', 'token');
    store.undo();
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledTimes(1);
    });
    expect(store.snapshot().edits.undo).toHaveLength(1);
    store.undo();
    await vi.waitFor(() => {
      expect(failed).toHaveBeenCalledTimes(2);
    });
    expect(store.snapshot().edits.undo).toHaveLength(0);
  });

  it('cancels a rename that waits, or that has not been asked yet (#195)', async () => {
    let answer: (a: null) => void = () => undefined;
    const rename = vi.fn(() => new Promise<null>((done) => { answer = done; }));
    const cancelRename = vi.fn(() => { answer(null); });
    const store = new MarksStore(
      { notes: [], bookmarks: [], unread: 0, unreadBookmarks: 0 },
      { send: vi.fn(), describe: () => Promise.resolve(null), rename, cancelRename },
    );
    const first = new AbortController();
    const second = new AbortController();
    const one = store.rename('La;', 'a', 'token', first.signal);
    const two = store.rename('Lb;', 'b', 'other', second.signal);
    await vi.waitFor(() => { expect(rename).toHaveBeenCalledOnce(); });
    second.abort();
    expect(cancelRename).not.toHaveBeenCalled(); // it is the first that is under way
    first.abort();
    expect(await one).toBeNull();
    expect(await two).toBeNull();
    expect(cancelRename).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledOnce();
    expect(store.snapshot().edits.undo).toHaveLength(0);
  });

  it('cancels the undos that wait: what they were of stays to be undone (#210)', async () => {
    let answer: (a: null) => void = () => undefined;
    const rename = vi
      .fn<NonNullable<MarksApi['rename']>>()
      .mockResolvedValueOnce(done('token', null))
      .mockImplementationOnce(() => new Promise<null>((end) => { answer = end; }))
      .mockResolvedValueOnce(done('a', 'token'));
    const cancelRename = vi.fn(() => { answer(null); });
    const store = new MarksStore(
      { notes: [], bookmarks: [], unread: 0, unreadBookmarks: 0 },
      { send: vi.fn(), describe: () => Promise.resolve(null), rename, cancelRename },
    );
    await store.rename('La;', 'a', 'token');
    store.undo();
    store.undo(); // behind it: cancelled too
    await vi.waitFor(() => { expect(rename).toHaveBeenCalledTimes(2); });
    expect(store.snapshot().waiting).toEqual({ way: 'undo', name: 'token' });
    store.cancelWaiting();
    expect(cancelRename).toHaveBeenCalledOnce();
    await vi.waitFor(() => { expect(store.snapshot().waiting).toBeNull(); });
    expect(store.snapshot().edits.undo).toHaveLength(1);
    // The next one is asked as if nothing had been.
    store.undo();
    await vi.waitFor(() => { expect(store.snapshot().edits.undo).toHaveLength(0); });
    expect(rename).toHaveBeenCalledTimes(3);
    expect(cancelRename).toHaveBeenCalledOnce();
  });
});
