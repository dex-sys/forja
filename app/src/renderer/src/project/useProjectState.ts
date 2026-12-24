import { useEffect, useState } from 'react';
import { NO_FILE, type FileState, type ProjectState, type RecentFile, type WorkAnswer } from '@shared/project';

export interface ProjectView {
  readonly state: ProjectState;
  /** The work kept for the open project (S3-02), as of its `session`. */
  readonly work: WorkAnswer | null;
  readonly file: FileState;
}

/**
 * The project as the main process sees it, kept up to date through the preload API. An open one
 * comes with its work: the screen is not drawn without it, and then again.
 */
export function useProjectState(): ProjectView {
  const [shown, setShown] = useState<{ state: ProjectState; work: WorkAnswer | null }>({
    state: { kind: 'none' },
    work: null,
  });
  const [file, setFile] = useState<FileState>(NO_FILE);
  useEffect(() => {
    let live = true;
    let pushed = false;
    let filePushed = false;
    let request = 0;
    let state: ProjectState = { kind: 'none' };
    let session: number | null = null;
    const put = () => {
      const mine = ++request;
      const next = state;
      if (next.kind !== 'open') {
        setShown((was) => ({ state: next, work: was.work }));
        return;
      }
      void window.forja.project.work().then((work) => {
        if (!live || mine !== request) return;
        session = work?.session ?? null;
        setShown({ state: next, work });
      });
    };
    const off = window.forja.project.onState((s) => {
      pushed = true;
      state = s;
      put();
    });
    const offFile = window.forja.project.onFileState((f) => {
      filePushed = true;
      setFile(f);
      // Another session, the same project: its file was read again.
      if (state.kind === 'open' && f.session !== null && f.session !== session) put();
    });
    // The initial queries must not overwrite a newer pushed state.
    void window.forja.project.state().then((s) => {
      if (!live || pushed) return;
      state = s;
      put();
    });
    void window.forja.project.fileState().then((f) => {
      if (live && !filePushed) setFile(f);
    });
    return () => {
      live = false;
      off();
      offFile();
    };
  }, []);
  return { ...shown, file };
}

/** The recent files, refreshed whenever the list changes. `null` until first loaded. */
export function useRecentFiles(): RecentFile[] | null {
  const [files, setFiles] = useState<RecentFile[] | null>(null);
  useEffect(() => {
    let live = true;
    let request = 0;
    const load = () => {
      const mine = ++request;
      void window.forja.recents.list().then((list) => {
        if (live && mine === request) setFiles(list);
      });
    };
    const off = window.forja.recents.onChange(load);
    load();
    return () => {
      live = false;
      off();
    };
  }, []);
  return files;
}
