import { startTransition, useEffect, useState } from 'react';
import type { TreeFilterResult } from '@shared/protocol';
import { useEngine } from '../../engine/engine-life';
import { ipcErrorMessage } from '../../ipc';

/** Typing pauses this long before the engine is asked: one request per burst of keys. */
export const FILTER_DELAY_MS = 80;

export interface FilterAnswer {
  readonly query: string;
  readonly result: TreeFilterResult | null;
  readonly error: string | null;
  /** Grows with every answer: a new filtered tree. */
  readonly version: number;
}

export interface TreeFilter {
  /** Whether there is a query (the filtered tree is shown once the first answer arrives). */
  readonly active: boolean;
  /** The latest answer while there is a query; the previous one stays up while typing. */
  readonly answer: FilterAnswer | null;
}

/**
 * Asks the engine for the filtered tree as the query changes. The main process cancels the
 * previous request, which answers `null` and is ignored here.
 */
export function useTreeFilter(query: string, renames = 0): TreeFilter {
  const [answer, setAnswer] = useState<FilterAnswer | null>(null);
  const trimmed = query.trim();
  // A filter that failed is asked again when the engine is back (S3-11).
  const { life } = useEngine();
  const [again, setAgain] = useState({ life, times: 0 });
  if (again.life !== life) {
    setAgain({ life, times: again.times + (answer?.error ? 1 : 0) });
  }
  const { times } = again;
  // An emptied query ends the filter: its answer must not show up when the next one starts.
  if (trimmed === '' && answer !== null) setAnswer(null);

  useEffect(() => {
    if (trimmed === '') return;
    let live = true;
    const timer = setTimeout(() => {
      window.forja.tree.filter(trimmed).then(
        (result) => {
          if (live && result) {
            // A transition: React may build the new filtered tree in slices, between keys.
            // It still ends in a 70-90 ms task on Element (React Aria lays out the tree
            // synchronously); see the S1-09 notes in the sprint log.
            startTransition(() => {
              setAnswer((a) => ({ query: trimmed, result, error: null, version: (a?.version ?? 0) + 1 }));
            });
          }
        },
        (e: unknown) => {
          if (live) {
            setAnswer((a) => ({
              query: trimmed,
              result: null,
              error: ipcErrorMessage(e),
              version: (a?.version ?? 0) + 1,
            }));
          }
        },
      );
    }, FILTER_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // A rename (S3-01) changes what the rows say and what matches.
  }, [trimmed, times, renames]);

  return { active: trimmed !== '', answer: trimmed === '' ? null : answer };
}
