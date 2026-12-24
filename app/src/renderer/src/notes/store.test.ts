import { describe, expect, it, vi } from 'vitest';
import { MAX_NOTES, type Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { NotesStore, type NotesApi } from './store';

const now = '2026-12-24T10:00:00.000Z';
const note = (id: string, node: string, text: string): Note => ({
  id,
  node,
  text,
  createdAt: now,
  updatedAt: now,
});
const found = { kind: 'class', name: 'A' } as NodeDescription;

function storeOf(notes: readonly Note[], describe: NotesApi['describe'] = () => Promise.resolve(null)) {
  const send = vi.fn();
  return { send, store: new NotesStore(notes, 0, { send, describe }) };
}
const textsOf = (store: NotesStore) => store.snapshot().edits.notes.map((n) => n.text);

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
});

describe('the names', () => {
  it('says when they fail, does not insist, and asks again when told to', async () => {
    const ask = vi
      .fn<NotesApi['describe']>()
      .mockRejectedValueOnce(new Error('no engine'))
      .mockResolvedValueOnce(null)
      .mockResolvedValue([found]);
    const { store } = storeOf([], ask);
    store.describe(['La;']);
    await vi.waitFor(() => {
      expect(store.snapshot().failed).toBe(true);
    });
    store.describe(['La;']);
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
