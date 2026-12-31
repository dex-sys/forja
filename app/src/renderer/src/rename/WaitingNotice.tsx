import { Info } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MarksStore, Waiting } from '../marks/store';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { NoticeRow } from '../ui/NoticeRow';
import { OddName } from '../ui/OddName';
import styles from '../project/FailureNotice.module.css';

/** An undo that takes less than this says nothing: it is seen in the code. */
const SLOW_UNDO_MS = 500;

/** The undo or redo of a rename that waits for a class being decompiled, to cancel it (#210). */
export function WaitingNotice({ store }: { readonly store: MarksStore }) {
  const { waiting } = useSyncExternalStore(store.subscribe, store.snapshot);
  const [slow, setSlow] = useState<Waiting | null>(null);
  const [cancelled, setCancelled] = useState<Waiting | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setSlow(waiting);
    }, SLOW_UNDO_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [waiting]);
  if (!waiting || slow !== waiting) return null;
  return (
    <NoticeRow>
      <div className={cx(styles.notice, styles.info)} role="status">
        <Info className={cx(styles.icon)} size={16} strokeWidth={1.6} aria-hidden="true" />
        <div className={cx(styles.text)}>
          <p className={cx(styles.message)}>
            <OddName text={strings.rename.waiting[waiting.way](waiting.name)} />
          </p>
        </div>
        <Button
          onPress={() => {
            // It stays until the engine answers: what it has begun it finishes.
            setCancelled(waiting);
            store.cancelWaiting();
          }}
        >
          {cancelled === waiting ? strings.rename.cancelling : strings.rename.cancel}
        </Button>
      </div>
    </NoticeRow>
  );
}
