import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScriptState } from '@shared/scripts';
import { ScriptsStore, WRITE_DELAY_MS, type ScriptsApi } from './scripts-store';

/** Main and the disk: what each file says, and which texts were approved. */
class Disk implements ScriptsApi {
  readonly files = new Map<string, { file: string; text: string | null; at: number; enabled: boolean }>();
  readonly approved = new Set<string>();
  readonly removed = new Map<string, { file: string; text: string | null; at: number; enabled: boolean }>();
  readonly writes: string[] = [];
  full = false;
  /** Each write waits for it. */
  gate: Promise<void> = Promise.resolve();
  changed: () => void = () => undefined;
  #clock = 0;

  put(id: string, text: string | null, approved = true) {
    this.files.set(id, { file: `${id}.js`, enabled: true, text, at: ++this.#clock });
    if (approved && text !== null) this.approved.add(text);
  }
  #state(id: string): ScriptState {
    const f = this.files.get(id);
    if (!f) throw new Error(`No ${id}`);
    const script = { id, file: f.file, enabled: f.enabled, createdAt: '' };
    if (f.text === null) return { ...script, problem: 'missing' };
    const stamp = { mtimeMs: f.at, size: f.text.length };
    return { ...script, text: f.text, stamp, approved: this.approved.has(f.text) };
  }
  list = () => Promise.resolve([...this.files.keys()].map((id) => this.#state(id)));
  add = (_: number, file: string, text: string) => {
    const id = file.replace('.js', '');
    this.put(id, text);
    return Promise.resolve({ script: this.#state(id) });
  };
  write = async (_: number, id: string, text: string, stamp: { mtimeMs: number } | null) => {
    await this.gate;
    this.writes.push(text);
    if (this.full) return { refused: 'failed' as const, detail: 'The disk is full.' };
    const f = this.files.get(id);
    if (!f || (stamp === null ? f.text !== null : f.at !== stamp.mtimeMs)) {
      return { refused: 'changed' as const };
    }
    if (f.text !== null && this.approved.has(f.text)) this.approved.add(text);
    this.files.set(id, { ...f, text, at: ++this.#clock });
    return { script: this.#state(id) };
  };
  rename = (_: number, id: string, file: string) => {
    const f = this.files.get(id);
    if ([...this.files.values()].some((o) => o.file === file)) {
      return Promise.resolve({ refused: 'taken' as const });
    }
    if (f) this.files.set(id, { ...f, file });
    return Promise.resolve({ script: this.#state(id) });
  };
  enable = (_: number, id: string, enabled: boolean) => {
    const f = this.files.get(id);
    if (f) this.files.set(id, { ...f, enabled });
    return Promise.resolve({ script: this.#state(id) });
  };
  approve = (_: number, id: string, text: string) => {
    if (this.files.get(id)?.text !== text) return Promise.resolve({ refused: 'changed' as const });
    this.approved.add(text);
    return Promise.resolve({ script: this.#state(id) });
  };
  remove = (_: number, id: string) => {
    const script = this.#state(id);
    const f = this.files.get(id);
    if (f) this.removed.set(id, f);
    this.files.delete(id);
    return Promise.resolve({ script });
  };
  restore = (_: number, id: string) => {
    const f = this.removed.get(id);
    if (!f) return Promise.resolve({ refused: 'changed' as const });
    this.files.set(id, f);
    return Promise.resolve({ script: this.#state(id) });
  };
  show = () => Promise.resolve();
  onChanged = (listener: () => void) => {
    this.changed = listener;
    return () => {
      this.changed = () => undefined;
    };
  };
}

describe('the scripts in the window', () => {
  let disk = new Disk();
  let store = new ScriptsStore(1, disk);
  const settled = () => vi.advanceTimersByTimeAsync(0);
  beforeEach(async () => {
    vi.useFakeTimers();
    disk = new Disk();
    disk.put('a', 'one');
    disk.put('b', 'two');
    store = new ScriptsStore(1, disk);
    store.run();
    await settled();
  });
  afterEach(() => {
    store.close();
    vi.useRealTimers();
  });
  const at = (id: string) => disk.files.get(id)?.text;

  it('writes what is typed once the keys stop, and only then', async () => {
    store.type('a', 'one!');
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS - 1);
    store.type('a', 'one!!');
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS - 1);
    expect(disk.writes).toEqual([]);
    expect(store.item('a')?.draft).toBe('one!!');
    await vi.advanceTimersByTimeAsync(1);
    expect(disk.writes).toEqual(['one!!']);
    expect(store.item('a')).toMatchObject({ draft: null, state: { text: 'one!!', approved: true } });
  });

  it('writes what was typed while it was writing, too', async () => {
    let open: () => void = () => undefined;
    disk.gate = new Promise((done) => {
      open = done;
    });
    store.type('a', 'x');
    const all = store.writeAll();
    // Back to what the file said: the write under way is about to change that.
    store.type('a', 'one');
    const again = store.writeAll();
    open();
    await Promise.all([all, again]);
    expect(disk.writes).toEqual(['x', 'one']);
    expect(at('a')).toBe('one');
    expect(store.item('a')?.draft).toBeNull();
  });

  it('writes when another is chosen', async () => {
    store.choose('a');
    store.type('a', 'x');
    store.choose('b');
    await settled();
    expect(at('a')).toBe('x');
  });

  it('takes what another program wrote, if nothing is typed', async () => {
    disk.put('a', 'theirs', false);
    disk.changed();
    await settled();
    expect(store.item('a')).toMatchObject({ draft: null, state: { text: 'theirs', approved: false } });
  });

  it('asks which stays when both changed, and keeps mine', async () => {
    store.type('a', 'mine');
    disk.put('a', 'theirs', false);
    disk.changed();
    await settled();
    expect(store.item('a')).toMatchObject({ draft: 'mine', conflict: true });
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS * 2);
    expect(at('a')).toBe('theirs');
    await store.keepMine('a');
    expect(at('a')).toBe('mine');
    // The user wrote it: there is nothing to review.
    expect(store.item('a')).toMatchObject({ draft: null, conflict: false, state: { approved: true } });
  });

  it('finds the other change as it writes, and loads theirs', async () => {
    store.type('a', 'mine');
    disk.put('a', 'theirs', false);
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS);
    expect(store.item('a')).toMatchObject({ draft: 'mine', conflict: true });
    store.loadTheirs('a');
    expect(store.item('a')).toMatchObject({ draft: null, conflict: false, state: { text: 'theirs' } });
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS * 2);
    expect(at('a')).toBe('theirs');
  });

  it('does not ask when the other program wrote the same', async () => {
    store.type('a', 'mine');
    disk.put('a', 'one');
    await vi.advanceTimersByTimeAsync(WRITE_DELAY_MS);
    expect(at('a')).toBe('mine');
    store.type('a', 'both');
    disk.put('a', 'both');
    disk.changed();
    await settled();
    expect(store.item('a')).toMatchObject({ draft: null, conflict: false });
  });

  it('makes again one deleted outside, if the user says so', async () => {
    store.type('a', 'mine');
    disk.put('a', null);
    disk.changed();
    await settled();
    expect(store.item('a')).toMatchObject({ conflict: true, state: { problem: 'missing' } });
    await store.keepMine('a');
    expect(at('a')).toBe('mine');
    expect(store.item('a')).toMatchObject({ state: { approved: true } });
  });

  it('does not approve one of another by making it again', async () => {
    disk.put('a', 'theirs', false);
    disk.changed();
    await settled();
    store.type('a', 'theirs!');
    disk.put('a', null);
    disk.changed();
    await settled();
    await store.keepMine('a');
    expect(store.item('a')).toMatchObject({ state: { text: 'theirs!', approved: false } });
  });

  it('does not go on saying that it failed once there is nothing to save', async () => {
    disk.full = true;
    store.type('a', 'mine');
    await store.write('a');
    expect(store.item('a')).toMatchObject({ draft: 'mine', failed: { detail: 'The disk is full.' } });
    const { state } = store.item('a') ?? {};
    store.type('a', state && 'text' in state ? state.text : '');
    expect(store.item('a')).toMatchObject({ draft: null, failed: null });
  });

  it('goes on asking when it could not be made again, and tells main', async () => {
    store.type('a', 'mine');
    disk.put('a', null);
    disk.changed();
    await settled();
    disk.full = true;
    await store.keepMine('a');
    expect(store.item('a')).toMatchObject({
      draft: 'mine',
      conflict: true,
      failed: { detail: 'The disk is full.' },
    });
    disk.writes.length = 0;
    await store.writeAll();
    expect(disk.writes).toEqual(['mine']);
  });

  it('tells main of a conflict before the project goes', async () => {
    store.type('a', 'mine');
    disk.put('a', 'theirs', false);
    await store.writeAll();
    disk.writes.length = 0;
    await store.writeAll();
    expect(disk.writes).toEqual(['mine']);
    expect(at('a')).toBe('theirs');
  });

  it('does not approve what came from outside by typing in it', async () => {
    disk.put('a', 'theirs', false);
    disk.changed();
    await settled();
    store.type('a', 'theirs!');
    disk.put('a', 'theirs again', false);
    disk.changed();
    await settled();
    await store.keepMine('a');
    expect(store.item('a')).toMatchObject({ state: { text: 'theirs!', approved: false } });
    await store.approve('a', 'theirs!');
    expect(store.item('a')).toMatchObject({ state: { approved: true } });
  });

  it('shows what it says now when it changed while it was read', async () => {
    disk.put('a', 'theirs', false);
    disk.changed();
    await settled();
    disk.put('a', 'worse', false);
    await store.approve('a', 'theirs');
    expect(store.item('a')).toMatchObject({ state: { text: 'worse', approved: false } });
  });

  it('keeps what could not be written, says why, and tries again', async () => {
    disk.full = true;
    store.type('a', 'mine');
    await store.write('a');
    expect(store.item('a')).toMatchObject({ draft: 'mine', failed: { detail: 'The disk is full.' } });
    await store.remove('a');
    expect(disk.files.has('a')).toBe(true);
    expect(store.snapshot().refusal).toMatchObject({ file: 'a.js', detail: 'The disk is full.' });
    disk.full = false;
    await store.writeAll();
    expect(store.item('a')).toMatchObject({ draft: null, failed: null });
  });

  it('keeps the line breaks of Windows', async () => {
    disk.put('a', 'x\r\ny\r\n');
    disk.changed();
    await settled();
    store.type('a', 'x\ny\nz\n');
    await store.write('a');
    expect(at('a')).toBe('x\r\ny\r\nz\r\n');
    // The same as its file but for them: nothing is typed.
    store.type('a', 'x\ny\nz\n');
    expect(store.item('a')?.draft).toBeNull();
  });

  it('adds a hook at the end, and goes to it', async () => {
    await store.append('a', 'hook();\n');
    expect(at('a')).toBe('one\n\nhook();\n');
    expect(store.snapshot()).toMatchObject({ chosen: 'a', reveal: { id: 'a', at: 5 } });
    store.revealed();
    expect(store.snapshot().reveal).toBeNull();
    disk.put('b', null);
    disk.changed();
    await settled();
    expect(await store.append('b', 'x')).toEqual({ refused: 'changed' });
  });

  it('deletes with what was typed, goes to the next, and puts it back', async () => {
    store.choose('a');
    store.type('a', 'typed');
    await store.remove('a');
    expect(store.snapshot()).toMatchObject({ chosen: 'b', deleted: { id: 'a', file: 'a.js' } });
    expect(store.undoRemove()).toBe(true);
    await settled();
    expect(at('a')).toBe('typed');
    expect(store.snapshot()).toMatchObject({ chosen: 'a', deleted: null });
    expect(store.undoRemove()).toBe(false);
    await store.remove('a');
    await store.remove('b');
    expect(store.snapshot()).toMatchObject({ chosen: null, items: [] });
  });

  it('keeps what was typed when the project is read again', async () => {
    store.type('a', 'mine');
    store.type('b', 'other');
    disk.put('b', 'theirs', false);
    const next = new ScriptsStore(2, disk, store);
    store.close();
    expect(next.inherits).toBe(true);
    // Read again before its list was: nothing is lost on the way.
    const last = new ScriptsStore(3, disk, next);
    last.run();
    await settled();
    expect(at('a')).toBe('mine');
    expect(last.item('b')).toMatchObject({ draft: 'other', conflict: true });
    expect(at('b')).toBe('theirs');
    await last.keepMine('b');
    expect(last.item('b')).toMatchObject({ state: { text: 'other', approved: true } });
    last.close();
    expect(new ScriptsStore(4, disk, last).inherits).toBe(false);
  });

  it('still offers a deleted one when the error of putting it back is closed', async () => {
    await store.remove('a');
    disk.restore = () => Promise.resolve({ refused: 'changed' as const });
    store.undoRemove();
    await settled();
    expect(store.snapshot().refusal).not.toBeNull();
    store.dismissRefusal();
    expect(store.snapshot()).toMatchObject({ refusal: null, deleted: { id: 'a' } });
    store.forgetDeleted();
    expect(store.snapshot().deleted).toBeNull();
  });

  it('makes an editor with what there was before the hook', async () => {
    await store.append('a', 'hook();\n');
    expect(store.startOf('a')).toBe('one');
    expect(store.startOf('a')).toBe('one\n\nhook();\n');
  });

  it('makes, renames and turns off', async () => {
    expect(await store.add('new.js', 'x', 1)).toEqual({ id: 'new' });
    expect(store.snapshot()).toMatchObject({ chosen: 'new', reveal: { id: 'new', at: 1 } });
    store.type('new', 'typed');
    expect(await store.rename('new', 'a.js')).toEqual({ refused: 'taken' });
    expect(await store.rename('new', 'c.js')).toBeNull();
    await store.enable('new', false);
    // What is typed stays through all of it.
    expect(store.item('new')).toMatchObject({ draft: 'typed', state: { file: 'c.js', enabled: false } });
  });

  it('leaves the list as it was when it cannot be asked', async () => {
    disk.list = () => Promise.reject(new Error('gone'));
    await store.refresh();
    expect(store.snapshot().items).toHaveLength(2);
    disk.add = () => Promise.reject(new Error('gone'));
    expect(await store.add('x.js', '')).toEqual({ refused: 'failed' });
    expect(store.snapshot().refusal).toMatchObject({ file: 'x.js' });
  });
});
