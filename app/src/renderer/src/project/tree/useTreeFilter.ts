import { startTransition, useEffect, useState } from 'react';
import type { TreeFilterResult } from '@shared/protocol';
import { ipcErrorMessage } from './tree-filter';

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
export function useTreeFilter(query: string): TreeFilter {
  const [answer, setAnswer] = useState<FilterAnswer | null>(null);
  const trimmed = query.trim();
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
  }, [trimmed]);

  return { active: trimmed !== '', answer: trimmed === '' ? null : answer };
}
