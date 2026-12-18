import { useEffect, useRef, useState } from 'react';
import type { SymbolHit, SymbolSearchResult } from '@shared/protocol';
import type { Definition } from './code-model';

/** A run of a name: the letters the query matched are marked. */
export interface Piece {
  readonly text: string;
  readonly marked: boolean;
}

/** The name in runs, marked where the query's letters fell; marks out of range are ignored. */
export function pieces(text: string, marks: readonly number[]): Piece[] {
  const marked = new Set(marks.filter((m) => m >= 0 && m < text.length));
  const out: Piece[] = [];
  for (let i = 0; i < text.length; ) {
    const on = marked.has(i);
    let j = i + 1;
    while (j < text.length && marked.has(j) === on) j++;
    out.push({ text: text.slice(i, j), marked: on });
    i = j;
  }
  return out;
}

/** Where a hit leads: its declaration, in the class that holds it. */
export function definitionOfHit(hit: SymbolHit): Definition {
  return { nodeId: hit.id, classId: hit.classId, name: hit.name };
}

/**
 * The hits answered for exactly `query`, or null while the answer on show is for an earlier one:
 * Enter then waits for it, so a fast typist does not open a hit of the query before.
 */
export function freshHits(search: SymbolSearch, query: string): readonly SymbolHit[] | null {
  return search.kind === 'done' && search.query === query.trim() ? search.result.hits : null;
}

/** What the box shows for the query typed. */
export type SymbolSearch =
  | { readonly kind: 'empty' }
  | { readonly kind: 'searching' }
  | { readonly kind: 'done'; readonly query: string; readonly result: SymbolSearchResult }
  | { readonly kind: 'failed'; readonly message: string };

/**
 * The hits for `query`, from the engine. Each keystroke asks again: the main process cancels the
 * search still running, and an answer for an older query is dropped. The last hits stay on show
 * until the new ones come, so the list does not flicker while typing.
 */
export function useSymbolSearch(query: string): SymbolSearch {
  // The latest answer, for whichever query it was: shown until the next one arrives.
  const [answer, setAnswer] = useState<Exclude<SymbolSearch, { kind: 'empty' | 'searching' }>>();
  const asked = useRef(0);
  const trimmed = query.trim();
  useEffect(() => {
    const ask = ++asked.current;
    if (trimmed.length === 0) return;
    window.forja.code.symbols(trimmed).then(
      (result) => {
        if (ask === asked.current && result) setAnswer({ kind: 'done', query: trimmed, result });
      },
      (e: unknown) => {
        if (ask !== asked.current) return;
        setAnswer({ kind: 'failed', message: e instanceof Error ? e.message : String(e) });
      },
    );
  }, [trimmed]);
  if (trimmed.length === 0) return { kind: 'empty' };
  return answer ?? { kind: 'searching' };
}
