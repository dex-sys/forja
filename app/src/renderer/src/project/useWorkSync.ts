// Sends the work to the main process as it changes (S3-02): soon after the tabs do, and once the
// caret has been still for a while; and at once when it asks.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { CodeTarget } from '../code/code-model';
import type { Visit } from '../code/history';
import type { TabSet } from '../code/tabs';
import { saveDrafts } from '../marks/drafts';
import type { TreeWork } from '@shared/project-file';
import { withTree, workOf } from './work';

export const TABS_DELAY_MS = 300;
export const CARET_DELAY_MS = 1000;

interface Work {
  /** Of the project on screen, once its work is in the tabs; null otherwise. */
  readonly session: number | null;
  readonly set: TabSet<CodeTarget>;
  readonly here: () => Visit<CodeTarget> | null;
  readonly tree: () => TreeWork | undefined;
}

/** Returns what to call when the caret or the tree changes. */
export function useWorkSync(work: Work): () => void {
  const latest = useRef(work);
  useLayoutEffect(() => {
    latest.current = work;
  });
  const sent = useRef('');
  const now = useCallback(() => {
    const { session, set, here, tree } = latest.current;
    return session === null ? null : { session, ui: withTree(workOf(set, here()), tree()) };
  }, []);
  const send = useCallback(() => {
    const work = now();
    if (!work) return;
    const text = JSON.stringify(work);
    if (text === sent.current) return;
    sent.current = text;
    void window.forja.project.workChanged(work.session, work.ui);
  }, [now]);

  const { session, set } = work;
  useEffect(() => {
    const timer = setTimeout(send, TABS_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [send, session, set]);

  useEffect(
    () =>
      window.forja.project.onCollect(() => {
        // At once: the scripts may take longer than it waits.
        send();
        void saveDrafts().then(() => window.forja.project.collected(now()));
      }),
    [now, send],
  );

  const caret = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(caret.current);
    },
    [],
  );
  return useCallback(() => {
    clearTimeout(caret.current);
    caret.current = setTimeout(send, CARET_DELAY_MS);
  }, [send]);
}
