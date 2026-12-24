import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileState, ProjectState } from '@shared/project';
import { newProject, serializeProject, type ProjectFile, type UiWork } from '@shared/project-file';
import { checkOpenable } from './open-file';
import { ProjectFiles } from './project-files';
import {
  parseCollectedArgs,
  parseWorkArgs,
  ProjectWork,
  sha256Of,
  type WorkDialogs,
} from './project-work';
import type { RecentEntry } from './recents';

const ui = (line: number): UiWork => ({
  tabs: [{ node: 'La;', kind: 'class', name: 'a', view: 'java', fixed: true, line, column: 1 }],
  active: 0,
});

describe('ProjectWork', () => {
  let dir = '';
  let files = new ProjectFiles('');
  let apk = '';
  let sha = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'forja trabajo é 🗂 '));
    files = new ProjectFiles(join(dir, 'profile', 'projects'));
    apk = join(dir, 'a.apk');
    await writeFile(apk, 'one');
    sha = await sha256Of(apk);
  });
  afterEach(async () => {
    await chmod(dir, 0o700);
    await rm(dir, { recursive: true, force: true });
  });

  /** A controller that opens at once, and dialogs that answer what the test sets. */
  function setup() {
    let state: ProjectState = { kind: 'none' };
    const listeners: ((s: ProjectState) => void)[] = [];
    const set = (s: ProjectState) => {
      state = s;
      for (const l of listeners) l(s);
    };
    const opened: string[] = [];
    const refused: string[] = [];
    const controller = {
      get state() {
        return state;
      },
      onState: (l: (s: ProjectState) => void) => listeners.push(l),
      refuse: (name: string, message: string) => {
        refused.push(`${name}: ${message}`);
      },
      open: async (path: string) => {
        if (!(await checkOpenable(path)).ok) return;
        opened.push(path);
        set({ kind: 'opening', path, name: '', phase: null, startedAt: 0, cancelling: false });
        const sha256 = await sha256Of(path);
        const project = { name: basename(path), sha256, sizeBytes: 3, classCount: 1, jadxVersion: '1.5.6' };
        set({ kind: 'open', path, project, roots: [] } as unknown as ProjectState);
      },
    };
    const dialogs = {
      locate: vi.fn<WorkDialogs['locate']>().mockResolvedValue(null),
      confirmChanged: vi.fn<WorkDialogs['confirmChanged']>().mockResolvedValue(false),
      conflict: vi.fn<WorkDialogs['conflict']>().mockResolvedValue('later'),
      giveUp: vi.fn<WorkDialogs['giveUp']>().mockResolvedValue(false),
      saveAs: vi.fn<WorkDialogs['saveAs']>().mockResolvedValue(null),
      failed: vi.fn<WorkDialogs['failed']>().mockResolvedValue(undefined),
    };
    const states: FileState[] = [];
    const recents: RecentEntry[] = [];
    let onCollect: () => unknown = () => undefined;
    const work = new ProjectWork({
      files,
      controller,
      dialogs,
      checkFile: checkOpenable,
      collect: () => {
        onCollect();
        return Promise.resolve();
      },
      versions: { app: '0.3.0', protocol: '1.0' },
      remember: (e) => recents.push(e),
      onFileState: (s) => states.push(s),
    });
    return {
      work,
      dialogs,
      opened,
      refused,
      states,
      recents,
      set,
      collects: (f: () => void) => {
        onCollect = f;
      },
    };
  }

  const session = async (work: ProjectWork) => {
    const answer = await work.work();
    if (!answer) throw new Error('No work');
    return answer;
  };
  const auto = () => files.autoPath(sha);
  const onDisk = async (path: string) => JSON.parse(await readFile(path, 'utf8')) as ProjectFile;
  const saved = async (change: Partial<ProjectFile> = {}, path = join(dir, 'p.forja.json')) => {
    const file = {
      ...newProject({ path: 'a.apk', sha256: sha, size: 3 }, { app: '', jadx: '', protocol: '' }),
      ui: ui(7),
      ...change,
    };
    await writeFile(path, serializeProject(file));
    return path;
  };

  it('keeps the work of an APK in the profile, and flushes it before another opens', async () => {
    const { work, set } = setup();
    await work.openPath(apk);
    const first = await session(work);
    expect(first.ui.tabs).toEqual([]);
    work.changed(first.session, ui(3));
    const other = join(dir, 'b.apk');
    await writeFile(other, 'two');
    await work.openPath(other);
    const written = await onDisk(auto());
    expect(written.ui).toEqual(ui(3));
    expect(written.inputs[0]).toEqual({ path: apk, sha256: sha, size: 3 });
    expect(written.createdWith).toEqual({ app: '0.3.0', jadx: '1.5.6', protocol: '1.0' });
    expect((await stat(auto())).mode & 0o777).toBe(0o600);
    // Work of a session that is over goes nowhere.
    const next = await session(work);
    work.changed(first.session, ui(9));
    expect((await session(work)).ui.tabs).toEqual([]);
    expect(next.session).not.toBe(first.session);
    set({ kind: 'none' });
  });

  it('saves as: a relative path, a link from the profile, and a recent file', async () => {
    const { work, dialogs, recents, states } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    work.changed(id, ui(3));
    const chosen = join(dir, 'mi proyecto');
    dialogs.saveAs.mockResolvedValue(chosen);
    await work.save();
    const path = `${chosen}.forja.json`;
    expect((await onDisk(path)).inputs[0].path).toBe('a.apk');
    expect((await onDisk(path)).ui).toEqual(ui(3));
    expect(await files.load({ path: apk, sha256: sha, size: 3 })).toMatchObject({ path });
    expect(states.at(-1)).toMatchObject({ session: id, name: 'mi proyecto.forja.json' });
    expect(recents.at(-1)?.path).toBe(path);
    work.changed(id, ui(5));
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await onDisk(path)).ui).toEqual(ui(5));
  });

  it('keeps saving after a project is refused while the open one was loading', async () => {
    const { work } = setup();
    const damaged = join(dir, 'bad.forja.json');
    await writeFile(damaged, '{');
    await work.openPath(apk);
    // Not awaiting its work: it is still being read.
    await work.openPath(damaged);
    const { session: id } = await session(work);
    work.changed(id, ui(3));
    await work.settle('Quit anyway');
    expect((await onDisk(auto())).ui).toEqual(ui(3));
  });

  it('asks before going on when the work cannot be written', async () => {
    const { work, dialogs, opened } = setup();
    const path = await saved({}, join(dir, 'p.forja.json'));
    await work.openPath(path);
    const { session: id } = await session(work);
    work.changed(id, ui(8));
    await chmod(dir, 0o500);
    expect(await work.settle('Quit anyway')).toBe(false);
    expect(dialogs.giveUp).toHaveBeenCalledWith('You cannot write in that folder.', 'Quit anyway');
    await work.openPath(apk);
    expect(opened).toHaveLength(1);
    dialogs.giveUp.mockResolvedValue(true);
    expect(await work.settle('Quit anyway')).toBe(true);
  });

  it('asks what to do with a file changed outside: keep mine, or reload it', async () => {
    const { work, dialogs } = setup();
    const path = await saved();
    await work.openPath(path);
    const first = await session(work);
    expect(first.ui).toEqual(ui(7));
    await saved({ ui: ui(100) });
    work.changed(first.session, ui(8));
    expect(await work.settle('Quit anyway')).toBe(false);
    expect((await onDisk(path)).ui).toEqual(ui(100));
    dialogs.conflict.mockResolvedValue('reload');
    await work.retry();
    const again = await session(work);
    expect(again.ui).toEqual(ui(100));
    expect(again.session).not.toBe(first.session);
    await saved({ ui: ui(200) });
    work.changed(again.session, ui(9));
    dialogs.conflict.mockResolvedValue('keep');
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await onDisk(path)).ui).toEqual(ui(9));
  });

  it('warns that the APK changed: cancel leaves all as it was, open anyway goes on', async () => {
    const { work, dialogs, opened } = setup();
    const path = await saved();
    const bytes = await readFile(path, 'utf8');
    await writeFile(apk, 'changed');
    await work.openPath(path);
    expect(dialogs.confirmChanged).toHaveBeenCalled();
    expect(opened).toEqual([]);
    dialogs.confirmChanged.mockResolvedValue(true);
    await work.openPath(path);
    expect(opened).toEqual([apk]);
    const { session: id, ui: kept } = await session(work);
    expect(kept).toEqual(ui(7));
    expect(await work.settle('Quit anyway')).toBe(true);
    // Nothing was changed yet: the file keeps the old hash.
    expect(await readFile(path, 'utf8')).toBe(bytes);
    work.changed(id, ui(8));
    await work.settle('Quit anyway');
    expect((await onDisk(path)).inputs[0].sha256).toBe(await sha256Of(apk));
  });

  it('asks where the APK is, and checks what it is told like any file', async () => {
    const { work, dialogs, opened, refused } = setup();
    const path = await saved();
    await mkdir(join(dir, 'moved'));
    const moved = join(dir, 'moved', 'a.apk');
    await writeFile(moved, 'one');
    await rm(apk);
    await work.openPath(path);
    expect(dialogs.locate).toHaveBeenCalledWith(apk);
    expect(opened).toEqual([]);
    const text = join(dir, 'notes.txt');
    await writeFile(text, 'one');
    dialogs.locate.mockResolvedValue(text);
    await work.openPath(path);
    expect(refused.at(-1)).toContain('p.forja.json: notes.txt is not an Android app.');
    dialogs.locate.mockResolvedValue(moved);
    await work.openPath(path);
    expect(opened).toEqual([moved]);
    expect(dialogs.confirmChanged).not.toHaveBeenCalled();
    const { session: id } = await session(work);
    work.changed(id, ui(8));
    await work.settle('Quit anyway');
    expect((await onDisk(path)).inputs[0].path).toBe('moved/a.apk');
  });

  it('refuses a damaged project without touching it', async () => {
    const { work, refused, opened } = setup();
    const path = join(dir, 'bad.forja.json');
    await writeFile(path, '{');
    await work.openPath(path);
    expect(refused).toEqual(['bad.forja.json: This project is damaged: it is not complete JSON.']);
    expect(opened).toEqual([]);
    expect(await readFile(path, 'utf8')).toBe('{');
  });

  it('takes from the window only a session and its work', () => {
    expect(parseWorkArgs([1, ui(1)])).toEqual([1, ui(1)]);
    expect(parseCollectedArgs([null])).toEqual([null]);
    expect(parseCollectedArgs([1, ui(1)])).toEqual([[1, ui(1)]]);
    for (const args of [[], [1], ['1', ui(1)], [1, ui(1), 2], [1, { tabs: 'x' }], [null, null]]) {
      expect(() => parseWorkArgs(args)).toThrow();
    }
  });
});
