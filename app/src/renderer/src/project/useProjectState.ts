import { useEffect, useState } from 'react';
import type { ProjectState, RecentFile } from '@shared/project';

/** The project as the main process sees it, kept up to date through the preload API. */
export function useProjectState(): ProjectState {
  const [state, setState] = useState<ProjectState>({ kind: 'none' });
  useEffect(() => {
    let live = true;
    let pushed = false;
    const off = window.forja.project.onState((s) => {
      pushed = true;
      setState(s);
    });
    // The initial query must not overwrite a newer pushed state.
    void window.forja.project.state().then((s) => {
      if (live && !pushed) setState(s);
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return state;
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
