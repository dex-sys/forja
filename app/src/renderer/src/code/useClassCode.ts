import { useEffect, useState } from 'react';
import type { ClassCodeResult, TreeNode } from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';

/** A class still decompiling after this long shows "Decompiling…" (S1-10). */
export const SLOW_CODE_MS = 150;

/** What is on screen for a class: its code, or why there is none. */
export type ShownCode =
  | { readonly node: TreeNode; readonly attempt: number; readonly result: ClassCodeResult }
  | { readonly node: TreeNode; readonly attempt: number; readonly error: string };

export interface ClassCode {
  /** The class whose code (or failure) is on screen. */
  readonly shown: ShownCode | null;
  /** The class asked for, while its code has not arrived. */
  readonly pending: TreeNode | null;
  /** The pending class has taken longer than SLOW_CODE_MS. */
  readonly slow: boolean;
  /** Asks again for the class on screen (after a failure). */
  readonly retry: () => void;
}

/**
 * The decompiled code of `node`. The code on screen stays until the next one arrives, so a quick
 * class replaces it without a flash; past SLOW_CODE_MS the caller shows that it is decompiling.
 * Only the latest request counts: an older answer arriving late is dropped.
 */
export function useClassCode(node: TreeNode | null): ClassCode {
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [slowFor, setSlowFor] = useState<{ node: TreeNode; attempt: number } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!node) return;
    let live = true;
    const timer = setTimeout(() => {
      if (live) setSlowFor({ node, attempt });
    }, SLOW_CODE_MS);
    window.forja.code
      .classCode(node.id)
      .then(
        (result) => {
          // null: another project opened meanwhile, and this pane is about to go.
          if (live && result) setShown({ node, attempt, result });
        },
        (e: unknown) => {
          if (live) setShown({ node, attempt, error: ipcErrorMessage(e) });
        },
      )
      .finally(() => {
        clearTimeout(timer);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [node, attempt]);

  const pending = node && (shown?.node !== node || shown.attempt !== attempt) ? node : null;
  return {
    shown,
    pending,
    slow: pending !== null && slowFor?.node === pending && slowFor.attempt === attempt,
    retry: () => {
      setAttempt((a) => a + 1);
    },
  };
}
