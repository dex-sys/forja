import { chmod, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newProject, serializeProject, type UiWork } from '@shared/project-file';
import { Archive, entryOf, writeEntries } from './archive';
import { stampOf, writeAtomic } from './atomic-write';
import {
  CHANGED_OUTSIDE,
  ProjectSaver,
  SAVE_DELAY_MS,
  SAVE_MAX_DELAY_MS,
  type SaverOptions,
  type SaverState,
} from './project-saver';

const file = newProject(
  { path: 'a.apk', sha256: 'd'.repeat(64), size: 3 },
  { app: '', jadx: '', protocol: '' },
);
const ui = (line: number): UiWork => ({
  tabs: [{ node: 'La;', kind: 'class', name: 'a', view: 'java', fixed: true, line, column: 1 }],
  active: 0,
});

describe('ProjectSaver', () => {
  let dir = '';
  let path = '';
  const states: SaverState[] = [];
  const write = vi.fn(writeAtomic);
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja-saver-'));
    path = join(dir, 'p.forja.json');
    states.length = 0;
    write.mockClear();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await chmod(dir, 0o700);
    await rm(dir, { recursive: true, force: true });
  });

  const saver = (options: Partial<SaverOptions> = {}) =>
    new ProjectSaver({
      path,
      file,
      stamp: null,
      newMode: 0o600,
      prepare: (f) => f,
      onState: (s) => states.push(s),
      write,
      ...options,
    });
  const tick = async (s: ProjectSaver, ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await s.idle();
  };
  it('keeps the new name of a script that was renamed while it was being written', async () => {
    const entries = [await entryOf('scripts/a.js', Buffer.from('text'))];
    const { archive } = await Archive.read(writeEntries(entries));
    const ends = Promise.withResolvers<undefined>();
    const s = saver({
      archive,
      writeArchive: async (_file, _text, before) => {
        await ends.promise;
        return { stamp: { mtimeMs: 1, size: 1 }, archive: before };
      },
    });
    s.update(ui(1));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await vi.waitFor(() => { expect(s.state.status).toBe('saving'); });
    s.scriptRenamed('a.js', 'b.js');
    ends.resolve(undefined);
    await s.idle();
    const listed = (name: string) => [{ id: name, file: name, enabled: true, createdAt: '' }];
    expect([...(s.archive?.texts(listed('b.js')) ?? [])]).toEqual([['b.js', Buffer.from('text')]]);
    expect([...(s.archive?.texts(listed('a.js')) ?? [])]).toEqual([]);
  });

  const lineOnDisk = async () =>
    (JSON.parse(await readFile(path, 'utf8')) as { ui: UiWork }).ui.tabs[0]?.line;

  it('writes two seconds after the last change, and only the newest', async () => {
    const s = saver();
    s.update(ui(1));
    await tick(s, SAVE_DELAY_MS - 1);
    s.update(ui(2));
    await tick(s, SAVE_DELAY_MS - 1);
    expect(write).not.toHaveBeenCalled();
    await tick(s, 1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await lineOnDisk()).toBe(2);
    expect(states.map((x) => x.status)).toEqual(['pending', 'saving', 'saved']);
  });

  it('does not wait more than ten seconds from the first change', async () => {
    const s = saver();
    for (let n = 1; n <= 10; n++) {
      s.update(ui(n));
      await tick(s, SAVE_MAX_DELAY_MS / 10);
    }
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when the work is what the file has', async () => {
    const s = saver();
    s.update({ tabs: [], active: null });
    s.update(ui(1));
    s.update({ tabs: [], active: null });
    await tick(s, SAVE_MAX_DELAY_MS);
    expect(await s.flush()).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(s.state.status).toBe('saved');
  });

  it('writes at once when flushed, one write at a time', async () => {
    let writing = 0;
    let most = 0;
    const slow: typeof writeAtomic = async (...args) => {
      most = Math.max(most, ++writing);
      const stamp = await writeAtomic(...args);
      writing--;
      return stamp;
    };
    const s = saver({ write: slow });
    s.update(ui(1));
    const first = s.flush();
    s.update(ui(2));
    expect(await s.flush()).toBe(true);
    await first;
    expect(most).toBe(1);
    expect(await lineOnDisk()).toBe(2);
  });

  it('never writes over what was changed outside, until told to', async () => {
    await writeFile(path, serializeProject(file));
    const s = saver({ stamp: stampOf(await stat(path)) });
    const theirs = `${serializeProject(file)}\n`;
    await writeFile(path, theirs);
    s.update(ui(1));
    await tick(s, SAVE_DELAY_MS);
    expect(s.state).toEqual({ status: 'conflict', reason: CHANGED_OUTSIDE });
    s.update(ui(2));
    await tick(s, SAVE_MAX_DELAY_MS);
    expect(await s.flush()).toBe(false);
    expect(await readFile(path, 'utf8')).toBe(theirs);
    expect(await s.overwrite()).toBe(true);
    expect(await lineOnDisk()).toBe(2);
  });

  it('sees a change of the same size, and a file that was not there', async () => {
    const s = saver();
    await writeFile(path, 'theirs');
    s.update(ui(1));
    expect(await s.flush()).toBe(false);
    const read = saver({ stamp: stampOf(await stat(path)) });
    await writeFile(path, 'their2');
    await utimes(path, new Date(), new Date(2030, 0, 1));
    read.update(ui(1));
    expect(await read.flush()).toBe(false);
    expect(await readFile(path, 'utf8')).toBe('their2');
  });

  it('says why a write failed, keeps saying it, and writes when it can', async () => {
    const s = saver();
    await chmod(dir, 0o500);
    s.update(ui(1));
    expect(await s.flush()).toBe(false);
    expect(s.state).toEqual({ status: 'failed', reason: 'You cannot write in that folder.' });
    s.update(ui(2));
    expect(s.state.status).toBe('failed');
    await chmod(dir, 0o700);
    expect(await s.flush()).toBe(true);
    expect(s.state).toEqual({ status: 'saved' });
    expect(await lineOnDisk()).toBe(2);
  });

  it('writes again, when flushed, what changed during the write', async () => {
    const s: ProjectSaver = saver({
      write: async (...args) => {
        const stamp = await writeAtomic(...args);
        if (s.file.ui.tabs[0]?.line === 1) s.update(ui(2));
        return stamp;
      },
    });
    s.update(ui(1));
    expect(await s.flush()).toBe(true);
    expect(await lineOnDisk()).toBe(2);
    expect(s.state).toEqual({ status: 'saved' });
  });

  it('writes nothing that it would not open again, and says so', async () => {
    const s = saver({ file: { ...file, notes: Array(30_001).fill(0) } });
    s.update(ui(1));
    expect(await s.flush()).toBe(false);
    expect(s.state).toEqual({ status: 'failed', reason: 'It would have too many notes.' });
    expect(write).not.toHaveBeenCalled();
  });

  it('writes nothing where it was told not to', async () => {
    const s = saver({ blocked: 'No.' });
    s.update(ui(1));
    await tick(s, SAVE_MAX_DELAY_MS);
    expect(await s.flush()).toBe(false);
    expect(s.state).toEqual({ status: 'failed', reason: 'No.' });
    expect(write).not.toHaveBeenCalled();
  });
});
