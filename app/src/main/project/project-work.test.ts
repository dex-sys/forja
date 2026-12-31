import { ErrorCodes, Methods, type NodeDescribeParams, type RenamesSetParams } from '@shared/protocol';
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile, symlink } from 'node:fs/promises';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileState, ProjectState } from '@shared/project';
import { newProject, serializeProject, type ProjectFile, type UiWork } from '@shared/project-file';
import { Archive, contentOf, readEntries, writeEntries, entryOf } from './archive';
import { ApprovedScripts } from './approved-scripts';
import { checkOpenable } from './open-file';
import { ProjectFiles } from './project-files';
import { GITIGNORE } from './script-files';
import {
  parseCollectedArgs,
  parseEnableArgs,
  parseMarksArgs,
  parseScriptArgs,
  parseScriptsArgs,
  parseScriptTextArgs,
  parseWriteScriptArgs,
  parseWorkArgs,
  ProjectWork,
  sha256Of,
  type WorkDialogs,
} from './project-work';
import type { EngineRequest } from './rename-service';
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
    const recovered: string[] = [];
    const refused: string[] = [];
    const controller = {
      get state() {
        return state;
      },
      onState: (l: (s: ProjectState) => void) => listeners.push(l),
      refuse: (name: string, message: string) => {
        refused.push(`${name}: ${message}`);
      },
      recover: async (
        sameFile: () => Promise<boolean>,
        beforeReady?: (r: EngineRequest) => Promise<void>,
      ) => {
        const before = state;
        if (before.kind !== 'open') return true;
        set({ ...before, engine: 'reopening' });
        const same = await sameFile();
        if (same) await beforeReady?.(request);
        set({ ...before, engine: same ? 'ready' : 'stopped' });
        if (same) recovered.push(before.path);
        return same;
      },
      open: async (path: string) => {
        onReopen();
        if (!(await checkOpenable(path)).ok) return;
        opened.push(path);
        set({ kind: 'opening', path, name: '', phase: null, whole: null, startedAt: 0, cancelling: false });
        const sha256 = await sha256Of(path);
        const project = { name: basename(path), sha256, sizeBytes: 3, classCount: 1, jadxVersion: '1.5.6' };
        set({ kind: 'open', path, project, roots: [], engine: 'ready', life: 0 } as unknown as ProjectState);
      },
    };
    const dialogs = {
      locate: vi.fn<WorkDialogs['locate']>().mockResolvedValue(null),
      confirmChanged: vi.fn<WorkDialogs['confirmChanged']>().mockResolvedValue(false),
      conflict: vi.fn<WorkDialogs['conflict']>().mockResolvedValue('later'),
      giveUp: vi.fn<WorkDialogs['giveUp']>().mockResolvedValue(false),
      renameWaits: vi.fn<WorkDialogs['renameWaits']>().mockResolvedValue(false),
      oneFile: vi.fn<WorkDialogs['oneFile']>().mockResolvedValue('later'),
      saveAs: vi.fn<WorkDialogs['saveAs']>().mockResolvedValue(null),
      failed: vi.fn<WorkDialogs['failed']>().mockResolvedValue(undefined),
      chooseJadx: vi.fn<WorkDialogs['chooseJadx']>().mockResolvedValue(null),
      confirmImport: vi.fn<WorkDialogs['confirmImport']>().mockResolvedValue(true),
      importFailed: vi.fn<WorkDialogs['importFailed']>().mockResolvedValue(undefined),
    };
    /** What the next `renames/set` refuses. */
    const refusals: object[] = [];
    /** The engine: it renames what it is asked to, and applies every name. */
    const asked: [string, object | undefined][] = [];
    /** Whether a rename waits, as for a class being decompiled, until it is cancelled. */
    const waits = { rename: false };
    const request = <R,>(method: string, params?: object, signal?: AbortSignal): Promise<R> => {
      asked.push([method, params]);
      if (method === Methods.nodeRename && waits.rename) {
        return new Promise<R>((_, reject) => {
          signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Cancelled'), { code: ErrorCodes.RequestCancelled }));
          });
        });
      }
      const { name } = (params ?? {}) as { name?: string | null };
      // Of the APK, all but what is of `LGone;`.
      if (method === Methods.renamesCheck) {
        const { renames } = params as RenamesSetParams;
        const checked = renames.map(({ node }) => ({
          node,
          family: [],
          ...(node.startsWith('LGone;') && { reason: 'unknown' }),
        }));
        return Promise.resolve({ checked } as R);
      }
      if (method === Methods.nodeDescribe) {
        const { ids } = params as NodeDescribeParams;
        return Promise.resolve({ nodes: ids.map((id) => (id.startsWith('LGone;') ? null : { id })) } as R);
      }
      return Promise.resolve(
        (method === Methods.renamesSet
          ? { refused: refusals.splice(0) }
          : { name: name ?? 'a', changed: ['La;'], family: [] }) as R,
      );
    };
    const states: FileState[] = [];
    const recents: RecentEntry[] = [];
    const checked: string[] = [];
    let onCollect: () => unknown = () => undefined;
    let onCheck: () => unknown = () => undefined;
    let onReopen: () => void = () => undefined;
    const work = new ProjectWork({
      files,
      approved: new ApprovedScripts(join(dir, 'approved')),
      controller,
      dialogs,
      request,
      checkFile: (path) => {
        checked.push(path);
        onCheck();
        return checkOpenable(path);
      },
      collect: () => {
        onCollect();
        return Promise.resolve();
      },
      versions: { app: '0.3.0', protocol: '1.0' },
      remember: (e) => recents.push(e),
      forget: (path) => recents.splice(0, recents.length, ...recents.filter((r) => r.path !== path)),
      trash: async (path) => {
        await mkdir(join(dir, 'trash'), { recursive: true });
        await rename(path, join(dir, 'trash', basename(path)));
      },
      onFileState: (s) => states.push(s),
      flushTimeoutMs: 1_000,
    });
    return {
      work,
      waits,
      dialogs,
      opened,
      recovered,
      asked,
      checked,
      refusals,
      files,
      /** The engine of what is open dies: the state the controller leaves. */
      stopEngine: () => {
        if (state.kind === 'open') set({ ...state, engine: 'stopped' });
      },
      refused,
      states,
      recents,
      set,
      collects: (f: () => void) => {
        onCollect = f;
      },
      checks: (f: () => void) => {
        onCheck = f;
      },
      /** As the controller begins to open, with what was open still there. */
      reopens: (f: () => void) => {
        onReopen = f;
      },
    };
  }

  const session = async (work: ProjectWork) => {
    const answer = await work.work();
    if (!answer) throw new Error('No work');
    return answer;
  };
  const told = (work: ProjectWork) => work.fileState.notices.map((n) => n.text).join(' ');
  const auto = () => files.autoPath(sha);
  const onDisk = async (path: string) => {
    const bytes = await readFile(path);
    const json = path.endsWith('.forja') ? (await Archive.read(bytes)).json : bytes;
    return JSON.parse(String(json)) as ProjectFile;
  };
  /** A project in one file, or, if `path` is a `.forja.json`, only its JSON. */
  const saved = async (
    change: Partial<ProjectFile> = {},
    path = join(dir, 'p.forja'),
    scripts: Record<string, string | Buffer> = {},
  ) => {
    const file = {
      ...newProject({ path: 'a.apk', sha256: sha, size: 3 }, { app: '', jadx: '', protocol: '' }),
      ui: ui(7),
      ...change,
    };
    const json = serializeProject(file);
    if (path.endsWith('.json')) await writeFile(path, json);
    else {
      const entries = [await entryOf('project.json', Buffer.from(json))];
      for (const [name, text] of Object.entries(scripts)) {
        entries.push(await entryOf(`scripts/${name}`, Buffer.from(text as string)));
      }
      await writeFile(path, writeEntries(entries));
    }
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

  describe('importing from jadx-gui', () => {
    const cls = (declClass: string) => ({ refType: 'CLASS', declClass });
    const jadxFile = async (change: object = {}) => {
      const path = join(dir, 'x.jadx');
      const codeData = {
        renames: [
          { nodeRef: cls('a'), newName: 'Theirs' },
          { nodeRef: cls('b'), newName: 'Other' },
          { nodeRef: cls('Gone'), newName: 'Lost' },
        ],
        comments: [{ nodeRef: cls('b'), comment: 'seen', style: 'LINE' }],
      };
      await writeFile(path, JSON.stringify({ projectVersion: 2, files: ['a.apk'], codeData, ...change }));
      return path;
    };
    const names = (file: ProjectFile) => file.renames.map((r) => (r as { name: string }).name);

    it('opens the APK again with what the user had none of, after what the user had', async () => {
      const { work, dialogs, opened, asked, states } = setup();
      const path = await saved({ renames: [{ node: 'La;', name: 'Mine' }] });
      await work.openPath(path);
      await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      await work.importJadx();
      const after = await session(work);
      expect(dialogs.confirmImport.mock.calls[0]?.[0]).toMatchObject({
        message: 'Import 1 name and 1 note?',
        list: 'La; as Theirs: you already named it\nLGone; as Lost: not in this APK\n',
      });
      expect(opened).toEqual([apk, apk]);
      expect(asked.at(-1)).toEqual([
        Methods.renamesSet,
        { renames: [{ node: 'La;', name: 'Mine' }, { node: 'Lb;', name: 'Other' }] },
      ]);
      expect(after.notes).toMatchObject([{ node: 'Lb;', text: 'seen' }]);
      expect(states.at(-1)?.notices.map((n) => n.text)).toEqual(['Imported 1 name and 1 note.']);
      expect(await work.settle('Quit anyway')).toBe(true);
      expect(names(await onDisk(path))).toEqual(['Mine', 'Other']);
      expect(dialogs.importFailed).not.toHaveBeenCalled();

      // Again: there is nothing new, and nothing changes.
      dialogs.confirmImport.mockResolvedValue(false);
      const before = await readFile(path, 'utf8');
      await work.importJadx();
      expect(dialogs.confirmImport.mock.lastCall?.[0]).toMatchObject({
        message: 'There is nothing to import',
        some: false,
      });
      expect(await readFile(path, 'utf8')).toBe(before);
      expect(opened).toHaveLength(2);
    });

    it('changes nothing when told no', async () => {
      const { work, dialogs, opened } = setup();
      const path = await saved();
      await work.openPath(path);
      await session(work);
      const before = await readFile(path, 'utf8');
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      dialogs.confirmImport.mockResolvedValue(false);
      await work.importJadx();
      expect(await readFile(path, 'utf8')).toBe(before);
      expect(opened).toHaveLength(1);
      expect(dialogs.importFailed).not.toHaveBeenCalled();
    });

    it('keeps a name given while the question was there', async () => {
      const { work, dialogs } = setup();
      await work.openPath(await saved());
      const { session: id } = await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      dialogs.confirmImport.mockImplementation(async () => {
        await work.rename(id, 'Lb;', 'Meanwhile');
        return true;
      });
      await work.importJadx();
      const { renames } = await session(work);
      expect(renames.map((r) => [r.node, r.name])).toEqual([
        ['Lb;', 'Meanwhile'],
        ['La;', 'Theirs'],
      ]);
    });

    it('writes nothing if another APK was opened while the question was there', async () => {
      const { work, dialogs, opened } = setup();
      const path = await saved();
      await work.openPath(path);
      await session(work);
      const other = join(dir, 'b.apk');
      await writeFile(other, 'two');
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      dialogs.confirmImport.mockImplementation(async () => {
        await work.openPath(other);
        await session(work);
        return true;
      });
      await work.importJadx();
      expect(dialogs.importFailed).toHaveBeenCalledWith('Another project was opened.');
      expect(opened).toEqual([apk, other]);
      expect((await session(work)).renames).toEqual([]);
      expect((await onDisk(path)).renames).toEqual([]);
    });

    it('keeps what changes while the APK is about to open again', async () => {
      const { work, dialogs, reopens } = setup();
      const path = await saved();
      await work.openPath(path);
      const { session: id } = await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      // Between the import and the new session: the old one still takes changes.
      reopens(() => {
        work.changed(id, ui(77));
      });
      await work.importJadx();
      const after = await session(work);
      expect(after.session).not.toBe(id);
      expect(after.ui.tabs[0]?.line).toBe(77);
      expect(after.renames).toHaveLength(2);
      expect(await work.settle('Quit anyway')).toBe(true);
      expect(dialogs.conflict).not.toHaveBeenCalled();
      expect((await onDisk(path)).ui.tabs[0]?.line).toBe(77);
    });

    it('does not go into another APK that is now in the place of the open one', async () => {
      const { work, dialogs, opened } = setup();
      const path = await saved();
      await work.openPath(path);
      await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      await writeFile(apk, 'another');
      await work.importJadx();
      expect(dialogs.importFailed).toHaveBeenCalledWith(
        'The APK has changed since it was opened. Open it again first.',
      );
      expect(opened).toHaveLength(1);
      expect((await onDisk(path)).renames).toEqual([]);
    });

    it('is in the file, and said, if the APK does not open again', async () => {
      const { work, dialogs, reopens } = setup();
      const path = await saved();
      await work.openPath(path);
      await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      reopens(() => {
        rmSync(apk, { force: true });
      });
      await work.importJadx();
      expect(dialogs.confirmImport.mock.lastCall?.[0]).toMatchObject({
        message: 'Imported 2 names and 1 note.',
        detail: 'The APK could not be opened again. They will be there when you open it.',
        some: false,
      });
      expect(names(await onDisk(path))).toEqual(['Theirs', 'Other']);
    });

    it('goes on once a conflict is answered with "Keep mine"', async () => {
      const { work, dialogs } = setup();
      const path = await saved();
      await work.openPath(path);
      const { session: id } = await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      dialogs.conflict.mockResolvedValue('keep');
      dialogs.confirmImport.mockImplementation(async () => {
        await writeFile(path, `${await readFile(path, 'utf8')} `);
        work.changed(id, ui(3));
        return true;
      });
      await work.importJadx();
      expect(dialogs.conflict).toHaveBeenCalledTimes(1);
      expect(dialogs.importFailed).not.toHaveBeenCalled();
      expect(names(await onDisk(path))).toEqual(['Theirs', 'Other']);
    });

    it('says so if the engine stopped meanwhile', async () => {
      const { work, dialogs, opened, stopEngine } = setup();
      await work.openPath(await saved());
      await session(work);
      dialogs.chooseJadx.mockResolvedValue(await jadxFile());
      dialogs.confirmImport.mockImplementation(() => {
        stopEngine();
        return Promise.resolve(true);
      });
      await work.importJadx();
      expect(dialogs.importFailed).toHaveBeenCalledWith('The engine stopped.');
      expect(opened).toHaveLength(1);
    });

    it('refuses a file that is too large, damaged or another thing', async () => {
      const { work, dialogs, opened } = setup();
      await work.openPath(await saved());
      await session(work);
      const path = await jadxFile();
      dialogs.chooseJadx.mockResolvedValue(path);
      const said = async (content: string | Buffer) => {
        await writeFile(path, content);
        await work.importJadx();
        return dialogs.importFailed.mock.lastCall?.[0];
      };
      const whole = JSON.stringify({ files: [], codeData: {} });
      expect(await said(whole.padEnd(20 * 1024 * 1024 + 1))).toBe('It is larger than 20 MB.');
      expect(await said('{"files": [')).toBe('It is damaged.');
      expect(await said(Buffer.from([0x7b, 0xff, 0x7d]))).toBe('It is damaged.');
      expect(await said('{"format": "forja-project"}')).toBe('This is not a jadx-gui project.');
      await rm(path);
      await work.importJadx();
      expect(dialogs.importFailed).toHaveBeenLastCalledWith('The file is not there.');
      expect(dialogs.confirmImport).not.toHaveBeenCalled();
      expect(opened).toHaveLength(1);
    });

    it('never goes to the files it names, and only says it was made for another', async () => {
      const { work, dialogs, checked } = setup();
      await work.openPath(await saved());
      await session(work);
      // The parser gives no folders (jadx-project.test.ts): there is no path to go to.
      const other = join(dir, 'other.apk');
      dialogs.chooseJadx.mockResolvedValue(await jadxFile({ files: [other, '..\\w.apk'] }));
      const before = checked.length;
      await work.importJadx();
      expect(dialogs.confirmImport.mock.calls[0]?.[0].detail).toContain(
        'This project was made for other.apk; a.apk is open.',
      );
      expect(checked.slice(before)).toEqual([]);
    });
  });

  it('saves as: a relative path, a link from the profile, and a recent file', async () => {
    const { work, dialogs, recents, states } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    work.changed(id, ui(3));
    const chosen = join(dir, 'mi proyecto');
    dialogs.saveAs.mockResolvedValue(chosen);
    await work.save();
    const path = `${chosen}.forja`;
    expect((await onDisk(path)).inputs[0].path).toBe('a.apk');
    expect((await onDisk(path)).ui).toEqual(ui(3));
    expect(await files.load({ path: apk, sha256: sha, size: 3 })).toMatchObject({ path });
    expect(states.at(-1)).toMatchObject({ session: id, name: 'mi proyecto.forja' });
    expect(recents.at(-1)?.path).toBe(path);
    work.changed(id, ui(5));
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await onDisk(path)).ui).toEqual(ui(5));
  });

  it('keeps saving after a project is refused while the open one was loading', async () => {
    const { work } = setup();
    const damaged = join(dir, 'bad.forja');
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
    const path = await saved({}, join(dir, 'p.forja'));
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
    expect(await readFile(path, 'utf8')).toBe(bytes);
    dialogs.confirmChanged.mockResolvedValue(true);
    await work.openPath(path);
    expect(opened).toEqual([apk]);
    const { session: id, ui: kept } = await session(work);
    expect(kept).toEqual(ui(7));
    expect(await work.settle('Quit anyway')).toBe(true);
    // The answer is kept with nothing else changed, and not asked for again.
    expect((await onDisk(path)).inputs[0].sha256).toBe(await sha256Of(apk));
    expect((await onDisk(path)).ui).toEqual(ui(7));
    work.changed(id, ui(8));
    dialogs.confirmChanged.mockClear();
    await work.openPath(path);
    expect(dialogs.confirmChanged).not.toHaveBeenCalled();
    expect((await session(work)).ui).toEqual(ui(8));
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
    expect(refused.at(-1)).toContain('p.forja: notes.txt is not an Android app.');
    dialogs.locate.mockResolvedValue(moved);
    await work.openPath(path);
    expect(opened).toEqual([moved]);
    expect(dialogs.confirmChanged).not.toHaveBeenCalled();
    await session(work);
    await work.settle('Quit anyway');
    expect((await onDisk(path)).inputs[0].path).toBe('moved/a.apk');
  });

  it('refuses a damaged project without touching it', async () => {
    const { work, refused, opened } = setup();
    const path = join(dir, 'bad.forja');
    await writeFile(path, '{');
    await work.openPath(path);
    expect(refused).toEqual(['bad.forja: This project is damaged: it is not a complete ZIP file.']);
    expect(opened).toEqual([]);
    expect(await readFile(path, 'utf8')).toBe('{');
  });

  it('never replaces a file nobody was asked about when it completes the name', async () => {
    const { work, dialogs } = setup();
    await work.openPath(apk);
    // A project of someone else, with the very name that is proposed.
    const theirs = await saved({ ui: ui(50) }, join(dir, 'a.forja'));
    dialogs.saveAs.mockResolvedValueOnce(join(dir, 'a')).mockResolvedValueOnce(null);
    await work.save();
    expect(dialogs.saveAs.mock.calls).toEqual([[theirs], [theirs]]);
    expect((await onDisk(theirs)).ui).toEqual(ui(50));
    // The whole name: the dialog itself asked about it.
    dialogs.saveAs.mockResolvedValueOnce(theirs);
    await work.save();
    expect((await onDisk(theirs)).ui.tabs).toEqual([]);
  });

  it('brings back, on trying again, the work that could not be read', async () => {
    for (const meanwhile of [null, ui(9), { tabs: [{ ...ui(1).tabs[0], node: 'Lb;' }], active: 0 } as UiWork]) {
      const { work, states } = setup();
      await mkdir(files.dir, { recursive: true });
      await saved({ inputs: [{ path: apk, sha256: sha, size: 3 }], notes: [{ id: '1' }] }, auto());
      await chmod(auto(), 0o000);
      await work.openPath(apk);
      const first = await session(work);
      expect(states.at(-1)?.status).toBe('failed');
      if (meanwhile) work.changed(first.session, meanwhile);
      await chmod(auto(), 0o600);
      await work.retry();
      const again = await session(work);
      // Another session: the window takes the tabs again.
      expect(again.session).not.toBe(first.session);
      const tabs = again.ui.tabs.map((t) => [t.node, t.line]);
      if (!meanwhile) expect(tabs).toEqual([['La;', 7]]);
      else if (meanwhile.tabs[0]?.node === 'La;') expect(tabs).toEqual([['La;', 9]]);
      else expect(tabs).toEqual([['La;', 7], ['Lb;', 1]]);
      expect(again.ui.active).toBe(again.ui.tabs.length - 1);
      expect(await work.settle('Quit anyway')).toBe(true);
      expect((await onDisk(auto())).ui).toEqual(again.ui);
      expect((await onDisk(auto())).notes).toEqual([{ id: '1' }]);
    }
  });

  it('writes nothing over the link to a project that is out of reach, and joins it when it is back', async () => {
    const drive = join(dir, 'drive');
    const away = join(dir, 'away');
    await mkdir(drive);
    const { work, dialogs, states, collects } = setup();
    await work.openPath(apk);
    dialogs.saveAs.mockResolvedValue(join(drive, 'p.forja'));
    await work.saveAs();
    // On two places: of two on one, only the newer is kept.
    const before = { ...note('before', 'a'), offset: 1 };
    const meanwhile = { ...note('meanwhile', 'b'), offset: 2 };
    const add = async (mark: typeof before) => {
      work.marksChanged((await session(work)).session, change(mark));
    };
    await add(before);
    expect(await work.settle('Quit anyway')).toBe(true);
    const link = await readFile(auto(), 'utf8');
    await rename(drive, away);

    await work.openPath(apk);
    await add(meanwhile);
    expect(await work.settle('Quit anyway')).toBe(false);
    expect(states.at(-1)).toMatchObject({ status: 'failed' });
    expect(told(work)).toContain('p.forja, is not where it was');
    expect(await readFile(auto(), 'utf8')).toBe(link);

    await rename(away, drive);
    // What the window had not sent yet counts too.
    const { session: id } = await session(work);
    collects(() => {
      work.changed(id, ui(5));
    });
    await work.retry();
    expect((await session(work)).ui).toEqual(ui(5));
    expect(work.fileState).toMatchObject({ name: 'p.forja' });
    expect(told(work)).toBe('');
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(join(drive, 'p.forja'))).toEqual([before, meanwhile]);
    expect(await readFile(auto(), 'utf8')).toBe(link);
  });

  /** The APK opened alone, with the project it leads to out of reach, and a note written then. */
  async function outOfReach(change: Partial<ProjectFile> = {}) {
    const t = setup();
    const path = await saved(change);
    const content = await readFile(path);
    await files.writeLink(sha, path, true);
    await rm(path);
    await t.work.openPath(apk);
    const { session: id } = await session(t.work);
    t.work.changed(id, ui(9));
    t.work.marksChanged(id, { notes: { set: [note('meanwhile')], remove: [] } });
    return { ...t, path, content };
  }

  it('asks before losing work that is nowhere, also after opening the APK again', async () => {
    const { work, dialogs, path, content } = await outOfReach();
    dialogs.giveUp.mockResolvedValue(true);
    await work.reopen();
    expect((await session(work)).notes).toEqual([note('meanwhile')]);
    dialogs.giveUp.mockClear().mockResolvedValue(false);
    expect(await work.settle('Quit anyway')).toBe(false);
    expect(dialogs.giveUp).toHaveBeenCalledOnce();
    await writeFile(path, content);
    await work.retry();
    expect((await session(work)).ui).toEqual(ui(9));
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(path)).toEqual([note('meanwhile')]);
  });

  it('writes what it joins before the APK opens again for its names: that may be cancelled', async () => {
    const { work, reopens, opened, path, content } = await outOfReach({
      renames: [{ node: 'La;', name: 'Theirs' }],
    });
    await writeFile(path, content);
    let then = Buffer.of();
    reopens(() => {
      then = readFileSync(path);
    });
    await work.retry();
    expect(opened).toEqual([apk, apk]);
    const { json } = await Archive.read(then);
    expect((JSON.parse(String(json)) as ProjectFile).notes).toEqual([note('meanwhile')]);
    const now = await session(work);
    expect(now.renames).toEqual([{ node: 'La;', name: 'Theirs' }]);
    expect(now.notes).toEqual([note('meanwhile')]);
  });

  it('says on each try why the project still cannot be used', async () => {
    const { work, path } = await outOfReach();
    const [first] = work.fileState.notices;
    await writeFile(path, '{');
    await work.retry();
    expect(work.fileState).toMatchObject({ status: 'failed', reason: 'Its project, p.forja, cannot be used.' });
    expect(work.fileState.notices).toHaveLength(1);
    expect(work.fileState.notices[0]?.id).not.toBe(first?.id);
    // Another version of the app has it now: there is nothing to wait for.
    await saved({ inputs: [{ path: 'a.apk', sha256: 'c'.repeat(64), size: 3 }] });
    await work.retry();
    expect(told(work)).toContain('is of another APK now');
    expect(told(work)).not.toContain('Try again');
    expect((await session(work)).notes).toEqual([note('meanwhile')]);
    expect(await work.settle('Quit anyway')).toBe(false);
  });

  it('opens the project that is open again with what changed meanwhile', async () => {
    const { work, checks, reopens, dialogs } = setup();
    const path = await saved();
    await work.openPath(path);
    const { session: id } = await session(work);
    // While its APK is read, and up to the moment it opens.
    checks(() => {
      work.changed(id, ui(9));
    });
    await work.openPath(path);
    const next = await session(work);
    expect(next.session).not.toBe(id);
    expect(next.ui).toEqual(ui(9));
    checks(() => undefined);
    reopens(() => {
      work.changed(next.session, ui(11));
    });
    await work.openPath(path);
    const last = await session(work);
    expect(last.ui).toEqual(ui(11));
    // Nobody else wrote there: the next change is saved with no question.
    work.changed(last.session, ui(12));
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(dialogs.conflict).not.toHaveBeenCalled();
    expect((await onDisk(path)).ui).toEqual(ui(12));
  });

  it('takes what someone else wrote in the open project when it is opened again', async () => {
    const { work, checks } = setup();
    const path = await saved({}, join(dir, 'p.forja.json'));
    await work.openPath(path);
    await session(work);
    checks(() => {
      writeFileSync(path, readFileSync(path, 'utf8').replace('"line": 7', '"line": 1234'));
    });
    await work.openPath(path);
    expect((await session(work)).ui).toEqual(ui(1234));
  });

  it('keeps what changes while a project is being opened', async () => {
    const { work, checks, set } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    const other = join(dir, 'b.apk');
    await writeFile(other, 'two');
    const theirs = await saved({ inputs: [{ path: 'b.apk', sha256: await sha256Of(other), size: 3 }] });
    // Its APK is being read: the window is still there to be used.
    checks(() => {
      work.changed(id, ui(9));
    });
    await work.openPath(theirs);
    expect((await session(work)).ui).toEqual(ui(7));
    expect((await onDisk(auto())).ui).toEqual(ui(9));

    // And up to the very moment the other one starts to open.
    checks(() => undefined);
    work.changed((await session(work)).session, ui(8));
    set({ kind: 'opening', path: apk, name: '', phase: null, whole: null, startedAt: 0, cancelling: false });
    await vi.waitFor(async () => {
      expect((await onDisk(theirs)).ui).toEqual(ui(8));
    });
  });

  it('opens a second file asked for while the first is on its way', async () => {
    const { work, collects, set, opened } = setup();
    await work.openPath(apk);
    await session(work);
    const other = join(dir, 'b.apk');
    await writeFile(other, 'two');
    collects(() => {
      set({ kind: 'opening', path: apk, name: '', phase: null, whole: null, startedAt: 0, cancelling: false });
    });
    await work.openPath(other);
    expect(opened).toEqual([apk, other]);
  });

  it('warns before taking a changed file that is now of another APK', async () => {
    const { work, dialogs } = setup();
    const path = await saved();
    await work.openPath(path);
    const first = await session(work);
    const theirs = { ui: ui(100), inputs: [{ path: 'a.apk', sha256: 'd'.repeat(64), size: 4 }] } as const;
    await saved(theirs);
    work.changed(first.session, ui(8));
    dialogs.conflict.mockResolvedValue('reload');
    expect(await work.settle('Quit anyway')).toBe(false);
    expect(dialogs.confirmChanged).toHaveBeenCalledTimes(1);
    expect((await session(work)).session).toBe(first.session);
    expect((await onDisk(path)).inputs[0].sha256).toBe('d'.repeat(64));
    dialogs.confirmChanged.mockResolvedValue(true);
    await work.retry();
    expect((await session(work)).ui).toEqual(ui(100));
  });

  it('takes from the window only a session and its work', () => {
    expect(parseWorkArgs([1, ui(1)])).toEqual([1, ui(1)]);
    expect(parseCollectedArgs([null])).toEqual([null]);
    expect(parseCollectedArgs([1, ui(1)])).toEqual([[1, ui(1)]]);
    for (const args of [[], [1], ['1', ui(1)], [1, ui(1), 2], [1, { tabs: 'x' }], [null, null]]) {
      expect(() => parseWorkArgs(args)).toThrow();
    }
  });

  const note = (text: string, id = 'n-1') => ({
    id,
    node: 'La;',
    text,
    createdAt: '2026-12-24T10:00:00.000Z',
    updatedAt: '2026-12-24T10:00:00.000Z',
  });
  const change = (...set: ReturnType<typeof note>[]) => ({ notes: { set, remove: [] } });
  const notesOnDisk = async (path: string) => (await onDisk(path)).notes;

  it('keeps notes: gives them, takes changes and saves them when settled', async () => {
    const { work, set } = setup();
    await work.openPath(await saved({ notes: [note('old', 'a'), { id: 'n1' }] }));
    const first = await session(work);
    expect(first.notes).toEqual([note('old', 'a')]);
    expect(first.unread).toBe(1);
    work.marksChanged(first.session, change(note('new')));
    work.marksChanged(first.session + 1, change(note('of another', 'x')));
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(join(dir, 'p.forja'))).toEqual([
      note('old', 'a'),
      note('new'),
      { id: 'n1' },
    ]);
    work.marksChanged(first.session, { notes: { set: [], remove: ['a'] } });
    set({ kind: 'none' });
    await vi.waitFor(async () => {
      expect(await notesOnDisk(join(dir, 'p.forja'))).toEqual([note('new'), { id: 'n1' }]);
    });
  });

  it('joins, on trying again, the notes written while the file could not be read', async () => {
    const { work } = setup();
    const at = (id: string, text: string, offset: number, minute: number) => ({
      ...note(text, id),
      offset,
      updatedAt: `2026-12-24T10:0${String(minute)}:00.000Z`,
    });
    await mkdir(files.dir, { recursive: true });
    const kept = [at('a', 'older in the file', 1, 1), at('b', 'newer in the file', 2, 5), at('c', 'only there', 3, 1)];
    await saved({ inputs: [{ path: apk, sha256: sha, size: 3 }], notes: [...kept, { id: 'n1' }] }, auto());
    await chmod(auto(), 0o000);
    await work.openPath(apk);
    const first = await session(work);
    expect(first.notes).toEqual([]);
    const mine = [at('d', 'newer than the file’s', 1, 3), at('e', 'older than the file’s', 2, 3), at('f', 'only here', 4, 3)];
    work.marksChanged(first.session, { notes: { set: mine, remove: [] } });
    await chmod(auto(), 0o600);
    await work.retry();
    const again = await session(work);
    expect(again.session).not.toBe(first.session);
    expect(again.notes.map((n) => n.text)).toEqual([
      'newer in the file',
      'only there',
      'newer than the file’s',
      'only here',
    ]);
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(auto())).toEqual([...again.notes, { id: 'n1' }]);
  });

  it('joins, on trying again, the bookmarks put while the file could not be read', async () => {
    const { work } = setup();
    const bookmark = (id: string, offset: number) => ({
      id,
      node: 'La;->m()V',
      offset,
      createdAt: '2026-12-24T10:00:00.000Z',
    });
    await mkdir(files.dir, { recursive: true });
    await saved({ inputs: [{ path: apk, sha256: sha, size: 3 }], bookmarks: [bookmark('there', 1)] }, auto());
    await chmod(auto(), 0o000);
    await work.openPath(apk);
    const first = await session(work);
    work.marksChanged(first.session, { bookmarks: { set: [bookmark('here', 2)], remove: [] } });
    await chmod(auto(), 0o600);
    await work.retry();
    expect((await session(work)).bookmarks).toEqual([bookmark('there', 1), bookmark('here', 2)]);
  });

  it('writes a note saved while another file is being opened, or right before quitting', async () => {
    const { work, checks, collects, set } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    const other = join(dir, 'b.apk');
    await writeFile(other, 'two');
    const theirs = await saved({ inputs: [{ path: 'b.apk', sha256: await sha256Of(other), size: 3 }] });
    checks(() => {
      work.marksChanged(id, change(note('while it opens', 'a')));
    });
    await work.openPath(theirs);
    expect((await session(work)).notes).toEqual([]);
    expect(await notesOnDisk(auto())).toEqual([note('while it opens', 'a')]);

    // Up to the very moment the other one starts to open.
    checks(() => undefined);
    work.marksChanged((await session(work)).session, change(note('just before', 'b')));
    set({ kind: 'opening', path: apk, name: '', phase: null, whole: null, startedAt: 0, cancelling: false });
    await vi.waitFor(async () => {
      expect(await notesOnDisk(theirs)).toEqual([note('just before', 'b')]);
    });

    await work.openPath(apk);
    const last = await session(work);
    // It reaches the main process while the window is asked for its work.
    collects(() => {
      work.marksChanged(last.session, change(note('on quitting', 'c')));
    });
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await notesOnDisk(auto())).at(-1)).toEqual(note('on quitting', 'c'));
  });

  it('keeps bookmarks too: through "Save as" and "Reload it"', async () => {
    const { work, dialogs } = setup();
    const bookmark = (id: string) => ({ id, node: 'La;', createdAt: '2026-12-24T10:00:00.000Z' });
    const put = (id: string) => ({ bookmarks: { set: [bookmark(id)], remove: [] } });
    const onFile = async (path: string) => (await onDisk(path)).bookmarks;
    await work.openPath(await saved({ bookmarks: [bookmark('old'), { id: 'b1' }] }));
    const first = await session(work);
    expect(first.bookmarks).toEqual([bookmark('old')]);
    expect(first.unreadBookmarks).toBe(1);
    work.marksChanged(first.session, put('new'));
    const path = join(dir, 'as.forja');
    // Once the new file is being written, with what there was when it started.
    dialogs.saveAs.mockImplementation(() => {
      setImmediate(() => {
        work.marksChanged(first.session, put('meanwhile'));
      });
      return Promise.resolve(path);
    });
    await work.saveAs();
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await onFile(path)).toEqual([
      bookmark('old'),
      bookmark('new'),
      bookmark('meanwhile'),
      { id: 'b1' },
    ]);

    // The file changed outside: "Reload it" gives its bookmarks, not those of the window.
    const now = await session(work);
    work.marksChanged(now.session, put('mine'));
    await saved({ bookmarks: [bookmark('theirs')] }, path);
    dialogs.conflict.mockResolvedValue('reload');
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await session(work)).bookmarks).toEqual([bookmark('theirs')]);
  });

  it('takes the notes along to "Save as", those written meanwhile too', async () => {
    const { work, dialogs } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    work.marksChanged(id, change(note('one', 'a')));
    const path = join(dir, 'as.forja');
    dialogs.saveAs.mockResolvedValue(path);
    const saving = work.saveAs();
    await vi.waitFor(() => { expect(dialogs.saveAs).toHaveBeenCalled(); });
    work.marksChanged(id, change(note('two', 'b')));
    await saving;
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(path)).toEqual([note('one', 'a'), note('two', 'b')]);
  });

  it('does not "Save as" what it would not open again, and stays in the file of before', async () => {
    const { work, dialogs } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    const many = Array.from({ length: 5_500 }, (_, i) => note('x'.repeat(4_000), `n${String(i)}`));
    work.marksChanged(id, { notes: { set: many, remove: [] } });
    const path = join(dir, 'as.forja');
    dialogs.saveAs.mockResolvedValue(path);
    await work.saveAs();
    expect(dialogs.failed).toHaveBeenCalledWith('It would be larger than 20 MB.');
    await expect(readFile(path)).rejects.toThrow();
    expect(work.fileState.name).toBeNull();
    work.marksChanged(id, { notes: { set: [], remove: many.slice(1).map((n) => n.id) } });
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await notesOnDisk(auto())).toHaveLength(1);
  });

  it('cancels a rename that waits, and goes on with the next (#195)', async () => {
    const { work, waits } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    work.cancelRename(id); // with none, nothing
    waits.rename = true;
    const waiting = work.rename(id, 'La;', 'One');
    await new Promise((done) => setTimeout(done, 10));
    work.cancelRename(id + 1); // of another project
    work.cancelRename(id);
    expect(await waiting).toBeNull();
    waits.rename = false;
    expect(await work.rename(id, 'Lb;', 'Two')).toMatchObject({ name: 'Two' });
    expect((await session(work)).renames).toEqual([{ node: 'Lb;', name: 'Two' }]);
  });

  it('says that a rename still waits, and goes on with it if the user stays (#195)', async () => {
    const { work, waits, dialogs } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    await work.rename(id, 'La;', 'One');
    waits.rename = true;
    const waiting = work.rename(id, 'Lb;', 'Two');
    expect(await work.settle('Quit anyway')).toBe(false);
    expect(dialogs.renameWaits).toHaveBeenCalledWith('Quit anyway');
    expect(dialogs.giveUp).not.toHaveBeenCalled();
    // The rest is saved, and it was not cancelled.
    expect((await onDisk(auto())).renames).toEqual([{ node: 'La;', name: 'One' }]);
    expect(await Promise.race([waiting, Promise.resolve('waiting')])).toBe('waiting');
    dialogs.renameWaits.mockResolvedValue(true);
    expect(await work.settle('Quit anyway')).toBe(true);
    expect(await waiting).toBeNull();
  });

  it('takes a rename made during "Save as" to the new file', async () => {
    const { work, dialogs, files } = setup();
    await work.openPath(apk);
    const { session: id } = await session(work);
    await work.rename(id, 'La;', 'One');
    const path = join(dir, 'as.forja');
    dialogs.saveAs.mockResolvedValue(path);
    // After the file is written and before it is the one of the project.
    const link = files.writeLink.bind(files);
    vi.spyOn(files, 'writeLink').mockImplementationOnce(async (...args) => {
      expect(await work.rename(id, 'La;->f:I', 'two')).toMatchObject({ before: null });
      await link(...args);
    });
    await work.saveAs();
    expect(await work.settle('Quit anyway')).toBe(true);
    expect((await onDisk(path)).renames).toEqual([
      { node: 'La;', name: 'One' },
      { node: 'La;->f:I', name: 'two' },
    ]);
  });

  it('gives the engine the file’s names before the window has the work, again after a restart, and reopens on another file’s', async () => {
    const { work, dialogs, asked, opened, stopEngine } = setup();
    const renames = [
      { node: 'La;', name: 'One' },
      { node: 'La;->f()V#var:1:2', name: 'v', jadx: '0.9' },
    ];
    const path = await saved({ renames });
    await work.openPath(path);
    const first = await session(work);
    expect(first.renames).toEqual(renames);
    const set = [Methods.renamesSet, { renames: [{ node: 'La;', name: 'One' }] }];
    expect(asked).toEqual([set]);
    // The variable of another jadx is held back, and said.
    expect(told(work)).toContain('1 name was not applied');
    stopEngine();
    await work.recover();
    expect(asked).toEqual([set, set]);
    // "Reload it" with other names: the APK is opened again to take them.
    work.changed(first.session, ui(9));
    await saved({ renames: [{ node: 'La;', name: 'Theirs' }] }, path);
    dialogs.conflict.mockResolvedValue('reload');
    const before = opened.length;
    await work.retry();
    await work.retry();
    await vi.waitFor(() => {
      expect(opened.length).toBe(before + 1);
    });
    expect((await session(work)).renames).toEqual([{ node: 'La;', name: 'Theirs' }]);
    expect(asked.at(-1)).toEqual([Methods.renamesSet, { renames: [{ node: 'La;', name: 'Theirs' }] }]);
  });

  it('says what was not applied at each restart, and goes on with a "Save as" under way', async () => {
    const { work, dialogs, refusals, stopEngine } = setup();
    await work.openPath(await saved({ renames: [{ node: 'La;', name: 'One' }] }));
    const restart = async () => {
      stopEngine();
      await work.recover();
    };
    const path = join(dir, 'as.forja');
    dialogs.saveAs.mockImplementation(async () => {
      refusals.push({ node: 'La;', reason: 'taken' });
      await restart();
      return path;
    });
    await work.saveAs();
    expect(work.fileState.name).toBe('as.forja');
    expect(told(work)).toContain('1 name was not applied');
    await restart();
    expect(told(work)).toBe('');
  });

  it('numbers its notices: another one when there is something new to say, and only then', async () => {
    const { work, dialogs, refusals, stopEngine } = setup();
    const refusal = { node: 'La;', reason: 'taken' };
    const restart = async (...refuse: object[]) => {
      refusals.push(...refuse);
      stopEngine();
      await work.recover();
      return work.fileState;
    };
    refusals.push(refusal);
    await work.openPath(await saved({ renames: [{ node: 'La;', name: 'One' }, { node: 'Lb;', name: 'Two' }] }));
    await session(work);
    const first = work.fileState;
    const ids = (s: FileState) => s.notices.map((n) => n.id);
    expect(told(work)).toContain('1 name was not applied');
    // The same one is no news.
    expect(ids(await restart(refusal))).toEqual(ids(first));
    const second = await restart(refusal, refusal);
    expect(second.session).toBe(first.session);
    expect(told(work)).toContain('2 names');
    expect(ids(second)).not.toEqual(ids(first));
    // Gone, and back.
    expect(ids(await restart())).toEqual([]);
    expect(ids(await restart(refusal, refusal))).not.toEqual(ids(second));

    // "Save as" that cannot write the link: the profile's folder is a file.
    const before = work.fileState;
    await rm(files.dir, { recursive: true, force: true });
    await mkdir(dirname(files.dir), { recursive: true });
    await writeFile(files.dir, '');
    dialogs.saveAs.mockResolvedValue(join(dir, 'as.forja'));
    await work.saveAs();
    expect(work.fileState.session).toBe(before.session);
    // Beside the other one, which is the same as it was.
    expect(told(work)).toContain('could not note it');
    expect(ids(work.fileState)).toEqual([expect.any(Number), ...ids(before)]);
  });

  it('sends the names of a file reloaded while settling, if nothing else opens', async () => {
    const { work, dialogs, asked } = setup();
    const path = await saved({ renames: [{ node: 'La;', name: 'One' }] });
    await work.openPath(path);
    work.changed((await session(work)).session, ui(9));
    await saved({ renames: [{ node: 'La;', name: 'Theirs' }] }, path);
    dialogs.conflict.mockResolvedValue('reload');
    const bad = join(dir, 'bad.forja');
    await writeFile(bad, 'not a project');
    await work.openPath(bad);
    await vi.waitFor(() => {
      expect(asked.at(-1)).toEqual([
        Methods.renamesSet,
        { renames: [{ node: 'La;', name: 'Theirs' }] },
      ]);
    });
    expect((await session(work)).renames).toEqual([{ node: 'La;', name: 'Theirs' }]);
  });

  it('takes the file’s notes on "Reload it", in a new session', async () => {
    const { work, dialogs } = setup();
    const path = await saved({ notes: [note('old', 'a')] });
    await work.openPath(path);
    const first = await session(work);
    work.marksChanged(first.session, change(note('mine')));
    await saved({ notes: [note('theirs', 't'), note('more', 'u')] });
    dialogs.conflict.mockResolvedValue('reload');
    expect(await work.settle('Quit anyway')).toBe(true);
    const next = await session(work);
    expect(next.session).not.toBe(first.session);
    expect(next.notes.map((n) => n.text)).toEqual(['theirs', 'more']);
  });

  describe('reopening for the settings of now (S3-07)', () => {
    it('opens the same APK with all the work, also what came last', async () => {
      const t = setup();
      await t.work.openPath(apk);
      const before = await session(t.work);
      t.work.changed(before.session, ui(4));
      // The window sends what it has on the screen when it is asked.
      t.collects(() => {
        t.work.changed(before.session, ui(5));
      });
      // And one more change gets in just before the APK opens.
      t.reopens(() => {
        t.work.changed(before.session, ui(6));
      });
      await t.work.reopen();
      expect(t.opened).toEqual([apk, apk]);
      const after = await session(t.work);
      expect(after.session).not.toBe(before.session);
      expect(after.ui).toEqual(ui(6));
      await t.work.settle('Quit anyway');
      expect((await onDisk(auto())).ui).toEqual(ui(6));
    });

    it('goes on in the project file the user saved', async () => {
      const t = setup();
      const path = await saved({ ui: ui(3) });
      await t.work.openPath(path);
      await t.work.reopen();
      expect(t.opened).toEqual([apk, apk]);
      expect((await session(t.work)).ui).toEqual(ui(3));
      expect(t.work.fileState.name).toBe(basename(path));
    });

    it('opens nothing if the work cannot be saved and the user says no', async () => {
      const t = setup();
      await t.work.openPath(apk);
      const before = await session(t.work);
      await mkdir(files.dir, { recursive: true });
      t.work.changed(before.session, ui(4));
      await chmod(files.dir, 0o500);
      await t.work.reopen();
      expect(t.dialogs.giveUp).toHaveBeenCalledOnce();
      expect(t.opened).toEqual([apk]);
      // With a yes it opens, and the work is still here to be saved.
      t.dialogs.giveUp.mockResolvedValue(true);
      await t.work.reopen();
      expect(t.opened).toEqual([apk, apk]);
      expect((await session(t.work)).ui).toEqual(ui(4));
      await chmod(files.dir, 0o700);
      await t.work.retry();
      expect((await onDisk(auto())).ui).toEqual(ui(4));
    });

    it('writes nothing over a project file it could not read', async () => {
      const t = setup();
      await mkdir(files.dir, { recursive: true });
      await saved({ formatVersion: 99 }, auto());
      const text = await readFile(auto(), 'utf8');
      await t.work.openPath(apk);
      await t.work.reopen();
      expect(t.opened).toEqual([apk, apk]);
      t.work.changed((await session(t.work)).session, ui(4));
      await t.work.settle('Quit anyway');
      expect(t.work.fileState.status).toBe('failed');
      expect(await readFile(auto(), 'utf8')).toBe(text);
    });

    it('says again what there was to say of the project file', async () => {
      const t = setup();
      await mkdir(files.dir, { recursive: true });
      await writeFile(auto(), '{');
      await t.work.openPath(apk);
      await session(t.work);
      const notice = told(t.work);
      expect(notice).toContain('damaged');
      await t.work.reopen();
      await session(t.work);
      expect(told(t.work)).toBe(notice);
    });

    it('asks first when the APK is another now', async () => {
      const t = setup();
      await t.work.openPath(apk);
      await writeFile(apk, 'changed');
      await t.work.reopen();
      expect(t.dialogs.confirmChanged).toHaveBeenCalledOnce();
      expect(t.opened).toEqual([apk]);
    });
  });

  describe('restarting the engine under a project (S3-11)', () => {
    type Setup = ReturnType<typeof setup>;

    /** Opens `path`, leaves work in it, and stops its engine. */
    async function stopped(t: Setup, path: string) {
      await t.work.openPath(path);
      const before = await session(t.work);
      t.work.changed(before.session, ui(4));
      t.stopEngine();
      return before;
    }

    it('goes on in place with the same APK, and the work goes on being saved', async () => {
      const t = setup();
      const before = await stopped(t, apk);
      // Stopped: what the window sends is kept, and written.
      t.work.changed(before.session, ui(5));
      await t.work.settle('Quit anyway');
      expect((await onDisk(auto())).ui).toEqual(ui(5));
      await t.work.recover();
      expect(t.recovered).toEqual([apk]);
      expect(t.opened).toEqual([apk]);
      expect((await session(t.work)).session).toBe(before.session);
      expect((await onDisk(auto())).ui).toEqual(ui(5));
    });

    it('asks before opening an APK that changed, and leaves it stopped on Cancel', async () => {
      const t = setup();
      await stopped(t, apk);
      await writeFile(apk, 'changed');
      await t.work.recover();
      expect(t.dialogs.confirmChanged).toHaveBeenCalledOnce();
      expect(t.recovered).toEqual([]);
      expect(t.opened).toEqual([apk]);
      t.dialogs.confirmChanged.mockResolvedValue(true);
      await t.work.recover();
      expect(t.opened).toEqual([apk, apk]);
      // The work goes too, and is kept with that APK; the one of the other stays as it was.
      expect((await session(t.work)).ui).toEqual(ui(4));
      await t.work.settle('Quit anyway');
      const now = await sha256Of(apk);
      expect(await onDisk(files.autoPath(now))).toMatchObject({
        inputs: [{ path: apk, sha256: now }],
        ui: ui(4),
      });
      expect((await onDisk(auto())).inputs[0].sha256).toBe(sha);
    });

    it('does not write over the work the changed APK has already', async () => {
      const t = setup();
      await writeFile(apk, 'changed');
      await t.work.openPath(apk);
      t.work.changed((await session(t.work)).session, ui(9));
      await t.work.settle('Quit anyway');
      await writeFile(apk, 'one');
      await stopped(t, apk);
      await writeFile(apk, 'changed');
      t.dialogs.confirmChanged.mockResolvedValue(true);
      await t.work.recover();
      expect((await session(t.work)).ui).toEqual(ui(9));
    });

    it('asks where the APK went, and brings its work back from where it is now', async () => {
      const t = setup();
      await stopped(t, apk);
      const moved = join(dir, 'moved.apk');
      await rename(apk, moved);
      await t.work.recover();
      expect(t.dialogs.locate).toHaveBeenCalledWith(apk);
      expect(t.opened).toEqual([apk]);
      t.dialogs.locate.mockResolvedValue(moved);
      await t.work.recover();
      expect(t.opened).toEqual([apk, moved]);
      expect((await session(t.work)).ui).toEqual(ui(4));
      expect(t.dialogs.confirmChanged).not.toHaveBeenCalled();
    });

    it('uses the path of a saved project: "APK changed" as opening it says', async () => {
      const t = setup();
      const path = await saved();
      await stopped(t, path);
      await writeFile(apk, 'changed');
      await t.work.recover();
      expect(t.dialogs.confirmChanged).toHaveBeenCalledOnce();
      // Not written over, stopped or not.
      expect((await onDisk(path)).inputs[0].sha256).toBe(sha);
      t.dialogs.confirmChanged.mockResolvedValue(true);
      await t.work.recover();
      expect((await session(t.work)).ui).toEqual(ui(4));
    });
  });

  describe('with scripts', () => {
    const folder = (path: string) => files.folderOf(path);
    /** The scripts that the file of the project has. */
    const packed = async (path: string) => {
      const all = readEntries(await readFile(path)).filter((e) => e.name.startsWith('scripts/'));
      return Object.fromEntries(
        await Promise.all(all.map(async (e) => [e.name.slice(8), String(await contentOf(e))] as const)),
      );
    };
    const scriptAt = (path: string, file: string) =>
      readFile(join(folder(path), 'scripts', file), 'utf8');
    const add = async (work: ProjectWork, file: string, text = file) => {
      const answer = await work.addScript((await session(work)).session, file, text);
      if (!answer || !('script' in answer) || !('text' in answer.script)) {
        throw new Error(JSON.stringify(answer));
      }
      return { script: answer.script };
    };
    const names = async (work: ProjectWork) =>
      ((await work.scripts((await session(work)).session)) ?? []).map((s) => s.file);
    const there = (path: string) => stat(path).then(() => true, () => false);
    const listed = (file: ProjectFile) =>
      (file.frida?.scripts ?? []).map((s) => (s as { file: string }).file);

    it('writes format 2 with the first one, and nothing just by opening', async () => {
      const { work } = setup();
      const path = await saved();
      const before = await readFile(path, 'utf8');
      await work.openPath(path);
      await session(work);
      await work.settle('Quit anyway');
      expect(await readFile(path, 'utf8')).toBe(before);
      await add(work, 'login.js', 'send(1);\n');
      await work.settle('Quit anyway');
      const after = await onDisk(path);
      expect(after.formatVersion).toBe(2);
      expect(listed(after)).toEqual(['login.js']);
      expect(await scriptAt(path, 'login.js')).toBe('send(1);\n');
      expect(await work.scripts((await session(work)).session)).toMatchObject([
        { file: 'login.js', enabled: true, text: 'send(1);\n' },
      ]);
    });

    it('keeps those of an APK in the profile only for the user', async () => {
      const { work } = setup();
      await work.openPath(apk);
      await add(work, 'a.js');
      const at = folder(auto());
      expect((await stat(at)).mode & 0o777).toBe(0o700);
      expect((await stat(join(at, 'scripts', 'a.js'))).mode & 0o777).toBe(0o600);
    });

    it('refuses what is not a script, and says why', async () => {
      const { work } = setup();
      await work.openPath(await saved({}, join(dir, 'p.forja.json')));
      const { session: now } = await session(work);
      expect(await work.addScript(now, '../a.js', '')).toEqual({ refused: 'name' });
      expect(await work.addScript(now, 'a.js', 'ñ'.repeat(600_000))).toEqual({ refused: 'tooLarge' });
      expect(await work.addScript(now + 1, 'a.js', '')).toBeNull();
      expect(await there(join(dir, 'p.forja'))).toBe(false);
      await writeFile(join(dir, 'p.forja'), 'a file of the user');
      expect(await work.addScript(now, 'a.js', '')).toMatchObject({ refused: 'failed' });
      expect(await readFile(join(dir, 'p.forja'), 'utf8')).toBe('a file of the user');
    });

    it('writes one that is there, unless another program did', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      const { script } = await add(work, 'a.js');
      const { stamp } = script;
      const { session: now } = await session(work);
      expect(await work.writeScript(now, script.id, 'two', stamp)).toMatchObject({
        script: { id: script.id, text: 'two', approved: true },
      });
      expect(await scriptAt(path, 'a.js')).toBe('two');
      expect(await work.writeScript(now, script.id, 'three', stamp)).toEqual({ refused: 'changed' });
      expect(await scriptAt(path, 'a.js')).toBe('two');
    });

    it('makes again one that was taken away, and not over another', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      const { script } = await add(work, 'a.js');
      const { session: now } = await session(work);
      expect(await work.writeScript(now, script.id, 'x', null)).toEqual({ refused: 'changed' });
      await rm(folder(path), { recursive: true });
      expect(await work.writeScript(now, script.id, 'x', script.stamp)).toEqual({ refused: 'changed' });
      expect(await work.writeScript(now, script.id, 'x', null)).toMatchObject({
        // The window says so, if the user wrote it.
        script: { file: 'a.js', text: 'x', approved: false },
      });
      expect(await scriptAt(path, 'a.js')).toBe('x');
    });

    it('renames one, and not to the name of another', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      const { script } = await add(work, 'a.js');
      await add(work, 'b.js');
      const { session: now } = await session(work);
      expect(await work.renameScript(now, script.id, '../x.js')).toEqual({ refused: 'name' });
      expect(await work.renameScript(now, script.id, 'B.js')).toEqual({ refused: 'taken' });
      // One the project does not know, too.
      await writeFile(join(folder(path), 'scripts', 'mine.js'), 'mine');
      expect(await work.renameScript(now, script.id, 'mine.js')).toEqual({ refused: 'taken' });
      expect(await scriptAt(path, 'mine.js')).toBe('mine');
      expect(await work.renameScript(now, script.id, 'A.js')).toMatchObject({
        script: { id: script.id, file: 'A.js', text: 'a.js', approved: true },
      });
      await work.settle('Quit anyway');
      expect(listed(await onDisk(path))).toEqual(['A.js', 'b.js']);
      expect(await there(join(folder(path), 'scripts', 'a.js'))).toBe(false);
    });

    it('deletes one and puts it back where it was, as it was', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      await add(work, 'a.js');
      const { script } = await add(work, 'b.js');
      await add(work, 'c.js');
      const { session: now } = await session(work);
      await work.enableScript(now, script.id, false);
      await work.removeScript(now, script.id);
      expect(await names(work)).toEqual(['a.js', 'c.js']);
      expect(await there(join(folder(path), 'scripts', 'b.js'))).toBe(false);
      expect(await work.restoreScript(now, script.id)).toMatchObject({
        script: { id: script.id, file: 'b.js', text: 'b.js', enabled: false, approved: true },
      });
      expect(await names(work)).toEqual(['a.js', 'b.js', 'c.js']);
      expect(await work.restoreScript(now, script.id)).toEqual({ refused: 'changed' });
      // Its name was taken meanwhile.
      await work.removeScript(now, script.id);
      await add(work, 'b.js', 'another');
      expect(await work.restoreScript(now, script.id)).toMatchObject({ script: { file: 'b-2.js' } });
      expect(await scriptAt(path, 'b.js')).toBe('another');
    });

    it('takes off the list one it cannot read, and leaves its file', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      const { script } = await add(work, 'a.js');
      const file = join(folder(path), 'scripts', 'a.js');
      await writeFile(file, Buffer.from([0xff, 0xfe]));
      const { session: now } = await session(work);
      expect(await work.removeScript(now, script.id)).toMatchObject({ script: { problem: 'notText' } });
      expect(await names(work)).toEqual([]);
      expect(await there(file)).toBe(true);
      expect(await work.restoreScript(now, script.id)).toMatchObject({ script: { problem: 'notText' } });
      expect(await names(work)).toEqual(['a.js']);
    });

    it('asks to read what the user did not write, and again if it changes', async () => {
      const { work } = setup();
      const path = await saved();
      await work.openPath(path);
      const { script } = await add(work, 'a.js', 'mine');
      const { session: now } = await session(work);
      const one = async () => {
        const [only] = (await work.scripts(now)) ?? [];
        if (!only || !('text' in only)) throw new Error('No script');
        return only;
      };
      expect((await one()).approved).toBe(true);
      const file = join(folder(path), 'scripts', 'a.js');
      await writeFile(file, 'someone else’s');
      const theirs = await one();
      expect(theirs.approved).toBe(false);
      // Changing a letter of it is not reading it.
      await work.writeScript(now, script.id, 'someone else’s.', theirs.stamp);
      expect((await one()).approved).toBe(false);
      // What was read is what it says now, or nothing is approved.
      expect(await work.approveScript(now, script.id, 'other')).toEqual({ refused: 'changed' });
      expect((await one()).approved).toBe(false);
      await work.approveScript(now, script.id, 'someone else’s.');
      expect((await one()).approved).toBe(true);
      await writeFile(file, 'changed again');
      expect((await one()).approved).toBe(false);
      // Deleting it and back does not approve it.
      await work.removeScript(now, script.id);
      expect(await work.restoreScript(now, script.id)).toMatchObject({ script: { approved: false } });
      await writeFile(file, 'mine');
      expect((await one()).approved).toBe(true);
    });

    it('does not quit with a script that could not be written without asking', async () => {
      const t = setup();
      const path = await saved();
      await t.work.openPath(path);
      const { script } = await add(t.work, 'a.js');
      const { session: now } = await session(t.work);
      await writeFile(join(folder(path), 'scripts', 'a.js'), 'theirs');
      t.collects(() => void t.work.writeScript(now, script.id, 'mine', script.stamp));
      expect(await t.work.settle('Quit anyway')).toBe(false);
      expect(t.dialogs.giveUp).toHaveBeenCalledWith(
        'a.js has changes that are not saved: another program changed it.',
        'Quit anyway',
      );
      t.dialogs.giveUp.mockResolvedValue(true);
      expect(await t.work.settle('Quit anyway')).toBe(true);
      expect(await scriptAt(path, 'a.js')).toBe('theirs');
      // Opening another project settles twice, and asks once; another open asks again.
      const other = join(dir, 'other.forja');
      await writeFile(other, await readFile(path));
      for (const times of [1, 2]) {
        t.dialogs.giveUp.mockClear();
        t.dialogs.giveUp.mockResolvedValue(times === 2);
        await t.work.openPath(other);
        expect(t.dialogs.giveUp).toHaveBeenCalledOnce();
      }
      // Settled in the window: nothing to ask.
      t.collects(() => undefined);
      t.dialogs.giveUp.mockClear();
      expect(await t.work.settle('Quit anyway')).toBe(true);
      expect(t.dialogs.giveUp).not.toHaveBeenCalled();
    });

    it('takes them along with "Save as", and leaves none in the profile', async () => {
      const { work, dialogs } = setup();
      await work.openPath(apk);
      await add(work, 'a.js');
      await add(work, 'b.js');
      const first = join(dir, 're', 'one.forja');
      await mkdir(dirname(first));
      dialogs.saveAs.mockResolvedValue(first);
      await work.saveAs();
      expect(listed(await onDisk(first))).toEqual(['a.js', 'b.js']);
      expect(await scriptAt(first, 'b.js')).toBe('b.js');
      expect(await there(folder(auto()))).toBe(false);
      // From one place to another, the first stays as it was.
      const second = join(dir, 'two.forja');
      dialogs.saveAs.mockResolvedValue(second);
      await work.saveAs();
      await add(work, 'c.js');
      await work.settle('Quit anyway');
      expect(await scriptAt(second, 'c.js')).toBe('c.js');
      expect(await scriptAt(first, 'a.js')).toBe('a.js');
      expect(listed(await onDisk(first))).toEqual(['a.js', 'b.js']);
      expect(await there(join(folder(first), 'scripts', 'c.js'))).toBe(false);
      expect(told(work)).toBe('');
      // Onto itself nothing moves.
      await work.saveAs();
      expect(await scriptAt(second, 'c.js')).toBe('c.js');
      expect(await there(`${second}.kept`)).toBe(false);
    });

    it('keeps in the profile what "Save as" does not take', async () => {
      const { work, dialogs } = setup();
      await work.openPath(apk);
      await add(work, 'a.js');
      await writeFile(join(folder(auto()), 'mine.txt'), 'mine');
      dialogs.saveAs.mockResolvedValue(join(dir, 'one.forja'));
      await work.saveAs();
      expect(await readFile(join(`${folder(auto())}.kept`, 'mine.txt'), 'utf8')).toBe('mine');
    });

    it('writes over the project the user said, with nothing of it left', async () => {
      const { work, dialogs } = setup();
      const other = await saved({ notes: [{}] }, join(dir, 'other.forja'), { 'a.js': 'theirs', 'b.js': 'b' });
      await work.openPath(await saved());
      await add(work, 'a.js', 'mine');
      dialogs.saveAs.mockResolvedValue(other);
      await work.saveAs();
      expect(await packed(other)).toEqual({ 'a.js': 'mine' });
      expect((await onDisk(other)).notes).toEqual([]);
      expect(await names(work)).toEqual(['a.js']);
    });

    it('leaves everything as it was if another version cannot take them', async () => {
      const { files: store } = setup();
      const other = files.autoPath('c'.repeat(64));
      await mkdir(join(folder(other), 'scripts'), { recursive: true });
      await writeFile(join(folder(other), 'scripts', 'a.js'), 'theirs');
      const path = await saved({}, join(dir, 'p.forja.json'));
      await mkdir(join(folder(path), 'scripts'), { recursive: true });
      await writeFile(join(folder(path), 'scripts', 'a.js'), 'mine');
      const createdAt = '2026-12-29T10:00:00.000Z';
      const before = (await readdir(dir)).sort();
      const undo = await store.takeScripts(path, other, [
        { id: 'a', file: 'a.js', enabled: true, createdAt },
      ]);
      expect(await scriptAt(other, 'a.js')).toBe('mine');
      await undo();
      expect(await scriptAt(other, 'a.js')).toBe('theirs');
      expect((await readdir(dir)).sort()).toEqual(before);
    });

    it('says which are not there, and keeps them in the project', async () => {
      const createdAt = '2026-12-29T10:00:00.000Z';
      const scripts = ['a.js', 'b.js'].map((file) => ({ id: file, file, enabled: true, createdAt }));
      const { work, dialogs } = setup();
      const path = await saved({ frida: { scripts } });
      await work.openPath(path);
      await session(work);
      expect(told(work)).toBe('2 scripts are not in the project file: a.js, b.js.');
      // A new one does not take the name of one that may come back.
      expect((await add(work, 'a.js')).script.file).toBe('a-2.js');
      await work.settle('Quit anyway');
      expect(listed(await onDisk(path))).toEqual(['a.js', 'b.js', 'a-2.js']);
      dialogs.saveAs.mockResolvedValue(join(dir, 'q.forja'));
      await work.saveAs();
      expect(told(work)).toBe('2 scripts are not in the project file: a.js, b.js.');
    });

    it('says which "Save as" could not take, though they were there before', async () => {
      const { work, dialogs } = setup();
      await work.openPath(await saved());
      await add(work, 'a.js');
      await add(work, 'b.js');
      expect(told(work)).toBe('');
      await writeFile(join(folder(join(dir, 'p.forja')), 'scripts', 'b.js'), Buffer.from([0xff, 0xfe]));
      dialogs.saveAs.mockResolvedValue(join(dir, 'q.forja'));
      await work.saveAs();
      expect(told(work)).toBe('1 script is not in the project file: b.js.');
    });

    describe('in one file', () => {
      const createdAt = '2026-12-29T10:00:00.000Z';
      const list = (...files: string[]) => ({
        frida: { scripts: files.map((file) => ({ id: file, file, enabled: true, createdAt })) },
      });

      it('has them inside, and nothing beside it', async () => {
        const { work } = setup();
        const path = await saved(list('a.js'), undefined, { 'a.js': 'one' });
        await work.openPath(path);
        const before = await readFile(path);
        await session(work);
        expect(await work.settle('Quit anyway')).toBe(true);
        // Opening alone writes nothing.
        expect(await readFile(path)).toEqual(before);
        const { script } = await add(work, 'b.js', 'two');
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'a.js': 'one', 'b.js': 'two' });
        const { session: now } = await session(work);
        await work.writeScript(now, script.id, 'three', script.stamp);
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'a.js': 'one', 'b.js': 'three' });
        await work.renameScript(now, script.id, 'c.js');
        await work.removeScript(now, 'a.js');
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'c.js': 'three' });
        expect((await readdir(dir)).sort()).toEqual(['a.apk', 'approved', 'p.forja', 'profile']);
        expect((await stat(folder(path))).mode & 0o777).toBe(0o700);
      });

      it('takes what another program writes, and loses nothing that one deletes or breaks', async () => {
        const { work } = setup();
        const path = await saved(list('a.js', 'b.js', 'c.js'), undefined, { 'a.js': 'a', 'b.js': 'b', 'c.js': 'c' });
        await work.openPath(path);
        await session(work);
        const at = (file: string) => join(folder(path), 'scripts', file);
        await writeFile(at('a.js'), 'edited');
        await rm(at('b.js'));
        await writeFile(at('c.js'), Buffer.from([0xff, 0xfe]));
        // Nobody told: it is looked at before closing.
        expect(await work.settle('Quit anyway')).toBe(true);
        expect(await packed(path)).toEqual({ 'a.js': 'edited', 'b.js': 'b', 'c.js': 'c' });
      });

      it('takes what was written as Forja was closed, but not over a file that is another', async () => {
        const path = await saved(list('a.js', 'b.js'), undefined, { 'a.js': 'a', 'b.js': 'b' });
        const first = setup();
        await first.work.openPath(path);
        await session(first.work);
        await writeFile(join(folder(path), 'scripts', 'a.js'), 'later');
        await rm(join(folder(path), 'scripts', 'b.js'));
        const second = setup();
        await second.work.openPath(path);
        const { session: now } = await session(second.work);
        expect(await second.work.scripts(now)).toMatchObject([
          // Nobody has read it here.
          { text: 'later', approved: false },
          { text: 'b' },
        ]);
        await second.work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'a.js': 'later', 'b.js': 'b' });

        await writeFile(join(folder(path), 'scripts', 'a.js'), 'old');
        await saved(list('a.js'), path, { 'a.js': 'from another computer' });
        const third = setup();
        await third.work.openPath(path);
        const { session: last } = await session(third.work);
        expect(await third.work.scripts(last)).toMatchObject([{ text: 'from another computer' }]);
      });

      it('has its scripts though somebody took their folder away', async () => {
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        const first = setup();
        await first.work.openPath(path);
        await session(first.work);
        await first.work.settle('Quit anyway');
        await rename(join(folder(path), 'scripts'), join(folder(path), 'mine'));
        const { work } = setup();
        await work.openPath(path);
        const { session: now } = await session(work);
        expect(await work.scripts(now)).toMatchObject([{ text: 'a' }]);
        expect(told(work)).toBe('');
        // Nothing of the user's goes.
        expect(await readdir(join(folder(path), 'mine'))).toEqual(['a.js']);
      });

      it('gives them back also when the project was out of reach at first', async () => {
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        const first = setup();
        await first.work.openPath(path);
        await session(first.work);
        await first.work.settle('Quit anyway');
        await writeFile(join(folder(path), 'scripts', 'b.js'), 'edited');
        await files.writeLink(sha, path, true);
        await rename(path, `${path}.away`);
        const { work } = setup();
        await work.openPath(apk);
        await session(work);
        await rename(`${path}.away`, path);
        await work.retry();
        const { session: now } = await session(work);
        expect(await work.scripts(now)).toMatchObject([{ file: 'a.js' }, { file: 'b.js', text: 'edited', enabled: false }]);
        expect(told(work)).toContain('back in the project, turned off: b.js.');
      });

      it('gives back, turned off, the scripts that were not in the file when Forja was cut', async () => {
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        const first = setup();
        await first.work.openPath(path);
        await session(first.work);
        await first.work.settle('Quit anyway');
        const at = (file: string) => join(folder(path), 'scripts', file);
        // Renamed and written, and the project not saved.
        await rename(at('a.js'), at('b.js'));
        await writeFile(at('b.js'), 'edited');
        await writeFile(at('notes.txt'), 'x');
        await symlink('/etc/hostname', at('link.js'));
        const { work } = setup();
        await work.openPath(path);
        const { session: now } = await session(work);
        expect(await work.scripts(now)).toMatchObject([
          { file: 'a.js', text: 'a', enabled: true },
          { file: 'b.js', text: 'edited', enabled: false, approved: false },
        ]);
        expect(told(work)).toContain('back in the project, turned off: b.js.');
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'a.js': 'a', 'b.js': 'edited' });
        const again = setup();
        await again.work.openPath(path);
        await session(again.work);
        expect(told(again.work)).toBe('');
      });

      it('never takes for newer the scripts of an older file, if those of now cannot be taken out', async () => {
        const path = await saved(list('a.js'), undefined, { 'a.js': 'old' });
        const first = setup();
        await first.work.openPath(path);
        await session(first.work);
        await saved(list('a.js'), path, { 'a.js': 'new' });
        const open = dirname(folder(path));
        await chmod(open, 0o500);
        const second = setup();
        await second.work.openPath(path);
        const { session: now } = await session(second.work);
        expect(told(second.work)).toContain('which could not be written');
        expect(await second.work.scripts(now)).toMatchObject([{ problem: 'missing' }]);
        await chmod(open, 0o700);
        // It can be written again: what is added goes in, and what there was stays.
        await add(second.work, 'b.js', 'b');
        await second.work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'a.js': 'new', 'b.js': 'b' });
        const third = setup();
        await third.work.openPath(path);
        expect(await third.work.scripts((await session(third.work)).session)).toMatchObject([{ text: 'new' }, { text: 'b' }]);
      });

      it('keeps what a script said when it is renamed and broken', async () => {
        const { work } = setup();
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        await work.openPath(path);
        const { session: now } = await session(work);
        const at = (file: string) => join(folder(path), 'scripts', file);
        await writeFile(at('a.js'), Buffer.from([0xff]));
        expect(await work.renameScript(now, 'a.js', 'b.js')).toEqual({ refused: 'changed' });
        await writeFile(at('a.js'), 'a');
        expect(await work.renameScript(now, 'a.js', 'b.js')).toMatchObject({ script: { file: 'b.js' } });
        await writeFile(at('b.js'), Buffer.from([0xff]));
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'b.js': 'a' });
      });

      it('keeps what it does not know, and a script that is not on its list', async () => {
        const { work } = setup();
        const path = await saved({}, undefined, { 'loose.js': 'loose' });
        const entries = [...readEntries(await readFile(path)), await entryOf('later/x.bin', Buffer.from([1, 2, 3]))];
        await writeFile(path, writeEntries(entries));
        await work.openPath(path);
        // Its name is taken.
        expect((await add(work, 'loose.js', 'mine')).script.file).toBe('loose-2.js');
        await work.settle('Quit anyway');
        expect(await packed(path)).toEqual({ 'loose.js': 'loose', 'loose-2.js': 'mine' });
        const kept = readEntries(await readFile(path)).find((e) => e.name === 'later/x.bin');
        expect(kept && [...(await contentOf(kept))]).toEqual([1, 2, 3]);
      });

      it('gives the scripts of the file, not its own, on "Reload it", and its own on "Keep mine"', async () => {
        const { work, dialogs } = setup();
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        await work.openPath(path);
        for (const [answer, inFile, ofMine] of [
          ['reload', 'theirs', 'mine'],
          ['keep', 'mine again', 'mine again'],
        ] as const) {
          const { session: now } = await session(work);
          const one = await work.script(now, 'a.js');
          if (!one || !('text' in one)) throw new Error('No script');
          await work.writeScript(now, 'a.js', ofMine, one.stamp);
          await saved(list('a.js'), path, { 'a.js': 'theirs' });
          dialogs.conflict.mockResolvedValue(answer);
          expect(await work.settle('Quit anyway')).toBe(true);
          expect(await packed(path)).toEqual({ 'a.js': inFile });
          expect(await work.script((await session(work)).session, 'a.js')).toMatchObject({ text: inFile });
        }
      });

      it('does not bring back with "Save as" one that was deleted', async () => {
        const { work, dialogs } = setup();
        await work.openPath(await saved(list('a.js', 'b.js'), undefined, { 'a.js': 'a', 'b.js': 'b' }));
        await work.removeScript((await session(work)).session, 'b.js');
        const path = join(dir, 'q.forja');
        dialogs.saveAs.mockResolvedValue(path);
        await work.saveAs();
        expect(await packed(path)).toEqual({ 'a.js': 'a' });
        expect(await readdir(join(folder(path), 'scripts'))).toEqual(['a.js']);
      });

      it('stays as it was if it cannot be written', async () => {
        const { work } = setup();
        const path = await saved(list('a.js'), undefined, { 'a.js': 'a' });
        await work.openPath(path);
        await session(work);
        const before = await readFile(path);
        await chmod(dir, 0o500);
        await writeFile(join(folder(path), 'scripts', 'a.js'), 'b');
        expect(await work.settle('Quit anyway')).toBe(false);
        expect(await readFile(path)).toEqual(before);
        await chmod(dir, 0o700);
        expect(await work.settle('Quit anyway')).toBe(true);
        expect(await packed(path)).toEqual({ 'a.js': 'b' });
      });
    });

    describe('of a project in two pieces', () => {
      const createdAt = '2026-12-29T10:00:00.000Z';
      const pieces = async (extra: Record<string, string | Buffer> = {}) => {
        const scripts = ['a.js', 'b.js'].map((file) => ({ id: file, file, enabled: true, createdAt }));
        const path = await saved({ formatVersion: 2, notes: [note('mine')], frida: { scripts } }, join(dir, 'p.forja.json'));
        const beside = join(dir, 'p.forja');
        await mkdir(join(beside, 'scripts'), { recursive: true });
        await writeFile(join(beside, '.gitignore'), GITIGNORE);
        const all = { 'scripts/a.js': 'a', 'scripts/b.js': 'b', ...extra };
        for (const [name, text] of Object.entries(all)) {
          await mkdir(dirname(join(beside, name)), { recursive: true });
          await writeFile(join(beside, name), text);
        }
        return path;
      };
      const around = async () => (await readdir(dir)).filter((n) => !['a.apk', 'approved', 'profile'].includes(n)).sort();
      const converted = async (work: ProjectWork) => {
        await vi.waitFor(() => {
          expect(work.fileState.name).toBe('p.forja');
        });
        await work.settle('Quit anyway');
      };

      it('makes it one file, with all it had, and trashes the old ones if the user says so', async () => {
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('trash');
        const path = await pieces();
        await files.writeLink(sha, path, true);
        const before = await onDisk(path);
        await t.work.openPath(path);
        const { session: id } = await session(t.work);
        await converted(t.work);
        expect(t.dialogs.oneFile.mock.calls).toEqual([[{ old: 'p.forja.json', now: 'p.forja' }]]);
        const now = await onDisk(join(dir, 'p.forja'));
        expect({ ...now, createdWith: null }).toEqual({ ...before, createdWith: null });
        expect(await packed(join(dir, 'p.forja'))).toEqual({ 'a.js': 'a', 'b.js': 'b' });
        expect(await around()).toEqual(['p.forja', 'trash']);
        expect((await readdir(join(dir, 'trash'))).sort()).toEqual(['p.forja.json.kept', 'p.forja.kept']);
        // The same work goes on, and its APK leads to it.
        expect((await session(t.work)).session).toBe(id);
        expect(await files.load({ path: apk, sha256: sha, size: 3 })).toMatchObject({ path: join(dir, 'p.forja') });
        expect(t.recents.map((r) => r.name)).toEqual(['p.forja']);
        expect(told(t.work)).toBe('');
      });

      it('keeps the old ones, or leaves all as it was, if the user says so', async () => {
        const t = setup();
        const path = await pieces();
        const before = await readFile(path);
        await t.work.openPath(path);
        await add(t.work, 'c.js', 'c');
        await t.work.settle('Quit anyway');
        // Not now: it goes on as it is, and is not asked again.
        expect(await readFile(join(dir, 'p.forja', 'scripts', 'c.js'), 'utf8')).toBe('c');
        await t.work.openPath(path);
        await t.work.settle('Quit anyway');
        expect(t.dialogs.oneFile).toHaveBeenCalledOnce();
        expect(await around()).toEqual(['p.forja', 'p.forja.json']);

        await writeFile(path, before);
        const again = setup();
        again.dialogs.oneFile.mockResolvedValue('keep');
        await again.work.openPath(path);
        await session(again.work);
        await converted(again.work);
        expect(await around()).toEqual(['p.forja', 'p.forja.json.kept', 'p.forja.kept']);
        expect(await readFile(`${path}.kept`)).toEqual(before);
      });

      it('throws away nothing that is not in the file', async () => {
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('trash');
        const path = await pieces({ 'scripts/b.js': Buffer.from([0xff]), 'sessions/s.jsonl': 'said' });
        await t.work.openPath(path);
        await session(t.work);
        await converted(t.work);
        expect(await around()).toEqual(['p.forja', 'p.forja.kept', 'trash']);
        expect(await readFile(join(dir, 'p.forja.kept', 'sessions', 's.jsonl'), 'utf8')).toBe('said');
        expect(told(t.work)).toContain('p.forja.kept has more than the scripts of the project');
        expect(told(t.work)).toContain('1 script is not in the project file: b.js.');
      });

      it('leaves them as they were if it cannot write the file', async () => {
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('trash');
        const path = await pieces();
        vi.spyOn(t.files, 'writeArchive').mockRejectedValue(Object.assign(new Error('full'), { code: 'ENOSPC' }));
        await t.work.openPath(path);
        await session(t.work);
        await t.work.settle('Quit anyway');
        expect(t.dialogs.failed).toHaveBeenCalledWith('The disk is full.');
        expect(await around()).toEqual(['p.forja', 'p.forja.json']);
        expect(t.work.fileState.name).toBe('p.forja.json');
        expect(await names(t.work)).toEqual(['a.js', 'b.js']);
      });

      it('takes another name if there is a file called so', async () => {
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('keep');
        await writeFile(join(dir, 'p.forja'), 'of the user');
        const path = await saved({}, join(dir, 'p.forja.json'));
        await t.work.openPath(path);
        await session(t.work);
        await t.work.settle('Quit anyway');
        expect(t.work.fileState.name).toBe('p-2.forja');
        expect(await readFile(join(dir, 'p.forja'), 'utf8')).toBe('of the user');
      });

      it('writes over nothing put aside before', async () => {
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('keep');
        const path = await saved({}, join(dir, 'p.forja.json'));
        await writeFile(join(dir, 'p.forja'), 'a file');
        await writeFile(`${path}.kept`, 'the first');
        await t.work.openPath(path);
        await session(t.work);
        await t.work.settle('Quit anyway');
        expect(await around()).toEqual(['p-2.forja', 'p.forja', 'p.forja.json.kept', 'p.forja.json.kept.2']);
        expect(await readFile(`${path}.kept`, 'utf8')).toBe('the first');
      });

      it('asks first about what another program wrote while the question was there', async () => {
        const t = setup();
        const path = await pieces();
        t.dialogs.conflict.mockResolvedValue('reload');
        t.dialogs.oneFile.mockImplementation(async () => {
          await saved({ notes: [note('theirs')] }, path);
          return 'trash';
        });
        await t.work.openPath(path);
        await vi.waitFor(async () => {
          expect((await session(t.work)).notes).toEqual([note('theirs')]);
        });
        expect(t.dialogs.conflict).toHaveBeenCalledOnce();
        expect(await around()).toEqual(['p.forja', 'p.forja.json']);
      });

      it('leaves the work the user has of that APK where it was', async () => {
        const own = setup();
        await own.work.openPath(apk);
        own.work.marksChanged((await session(own.work)).session, { notes: { set: [note('my own')], remove: [] } });
        await own.work.settle('Quit anyway');
        const t = setup();
        t.dialogs.oneFile.mockResolvedValue('keep');
        await t.work.openPath(await pieces());
        await session(t.work);
        await converted(t.work);
        expect(await notesOnDisk(auto())).toEqual([note('my own')]);
      });

      it('does not "Save as" over the folder of its scripts', async () => {
        const t = setup();
        await t.work.openPath(await pieces());
        await session(t.work);
        t.dialogs.saveAs.mockResolvedValueOnce(join(dir, 'p.forja')).mockResolvedValueOnce(null);
        await t.work.saveAs();
        expect(t.dialogs.saveAs).toHaveBeenNthCalledWith(1, join(dir, 'p-2.forja'));
        expect(t.dialogs.failed).toHaveBeenCalledWith('There is a folder called p.forja there. Choose another name.');
      });
    });

    it('leaves nothing of them in the profile if the other version does not open', async () => {
      const t = setup();
      await t.work.openPath(apk);
      await add(t.work, 'a.js');
      await writeFile(apk, 'changed');
      t.dialogs.confirmChanged.mockResolvedValue(true);
      const other = files.autoPath(await sha256Of(apk));
      let copied = false;
      t.reopens(() => {
        copied = readFileSync(join(folder(other), 'scripts', 'a.js'), 'utf8') === 'a.js';
        rmSync(apk); // what the controller finds: it opens nothing
      });
      await t.work.reopen();
      expect(copied).toBe(true);
      expect(await there(folder(other))).toBe(false);
      expect(await scriptAt(auto(), 'a.js')).toBe('a.js');
    });

    it('asks, instead of waiting for ever, when their folder does not answer', async () => {
      const t = setup();
      await t.work.openPath(apk);
      await add(t.work, 'a.js');
      await writeFile(apk, 'changed');
      t.dialogs.confirmChanged.mockResolvedValue(true);
      const stuck = vi.spyOn(t.files, 'takeScripts').mockReturnValue(new Promise(() => undefined));
      void t.work.reopen();
      await vi.waitFor(() => {
        expect(stuck).toHaveBeenCalled();
      });
      expect(await t.work.settle('Quit anyway')).toBe(false);
      expect(t.dialogs.giveUp).toHaveBeenCalledWith('Writing its scripts took too long.', 'Quit anyway');
    });

    it('still saves the project when only its scripts are given up', async () => {
      const t = setup();
      await t.work.openPath(apk);
      const { session: now } = await session(t.work);
      const stuck = vi.spyOn(ApprovedScripts.prototype, 'add').mockReturnValue(new Promise(() => undefined));
      try {
        void t.work.addScript(now, 'a.js', 'a');
        await vi.waitFor(() => {
          expect(stuck).toHaveBeenCalled();
        });
        t.work.marksChanged(now, { notes: { set: [note('not lost')], remove: [] } });
        t.dialogs.giveUp.mockResolvedValue(true);
        expect(await t.work.settle('Quit anyway')).toBe(true);
        expect(await readFile(auto(), 'utf8')).toContain('not lost');
      } finally {
        stuck.mockRestore();
      }
    });

    it('goes on with another version of the APK with them', async () => {
      const t = setup();
      await t.work.openPath(apk);
      await add(t.work, 'a.js');
      await writeFile(apk, 'changed');
      t.dialogs.confirmChanged.mockResolvedValue(true);
      await t.work.reopen();
      const { session: now } = await session(t.work);
      expect(await t.work.scripts(now)).toMatchObject([{ file: 'a.js', text: 'a.js' }]);
      expect(told(t.work)).toBe('');
    });
  });
});

describe('the notes and bookmarks the window sends', () => {
  it('are a session and a change, or nothing', () => {
    const change = { notes: { set: [], remove: ['a'] }, bookmarks: { set: [], remove: ['b'] } };
    expect(parseMarksArgs([1, change])).toEqual([1, change]);
    const empty = { set: [], remove: [] };
    for (const bad of [
      [1],
      [1.5, { notes: empty }],
      [1, {}],
      [1, empty],
      [1, { notes: empty, more: 1 }],
      [1, { bookmarks: { set: [{}], remove: [] } }],
    ]) {
      expect(() => parseMarksArgs(bad)).toThrow();
    }
  });

  it('takes of a script only what each channel says', () => {
    const stamp = { mtimeMs: 1.5, size: 2 };
    expect(parseScriptsArgs([1])).toEqual([1]);
    expect(parseScriptArgs([1, 'a'])).toEqual([1, 'a']);
    expect(parseScriptTextArgs([1, 'a', ''])).toEqual([1, 'a', '']);
    expect(parseEnableArgs([1, 'a', false])).toEqual([1, 'a', false]);
    expect(parseWriteScriptArgs([1, 'a', 'x', { ...stamp, path: '/x' }])).toEqual([1, 'a', 'x', stamp]);
    expect(parseWriteScriptArgs([1, 'a', 'x', null])).toEqual([1, 'a', 'x', null]);
    const long = 'x'.repeat(5 * 1024 * 1024);
    // Refused later, once it is known that there is something not saved.
    expect(parseWriteScriptArgs([1, 'a', long, null])).toEqual([1, 'a', long, null]);
    for (const [parse, args] of [
      [parseScriptsArgs, []],
      [parseScriptsArgs, ['1']],
      [parseScriptArgs, [1, '']],
      [parseScriptArgs, [1, 'a', 'b']],
      [parseScriptTextArgs, [1, 'a', null]],
      [parseScriptTextArgs, [1, 'a', long]],
      [parseEnableArgs, [1, 'a', 1]],
      [parseWriteScriptArgs, [1, 'a', 'x']],
      [parseWriteScriptArgs, [1, 'a', null, null]],
      [parseWriteScriptArgs, [1, 'a', 'x', {}]],
      [parseWriteScriptArgs, [1, 'a', 'x', { mtimeMs: '1', size: 2 }]],
    ] as const) {
      expect(() => parse(args)).toThrow();
    }
  });
});
