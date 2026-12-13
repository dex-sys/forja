import { useEffect, useState } from 'react';
import type { ClassCodeResult, TreeNode } from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';

/** A class still decompiling after this long shows "Decompiling…" (S1-10). */
export const SLOW_CODE_MS = 150;

/** What is on screen for a class: its code, or why there is none. */
export type ShownCode =
  | { readonly node: TreeNode; readonly request: number; readonly result: ClassCodeResult }
  | { readonly node: TreeNode; readonly request: number; readonly error: string };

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
 *
 * Each request has its own number: a new class and a retry both get one. "Slow" belongs to the
 * request that took long, so a class that was slow once is not slow again when it comes back
 * from the cache (the tree hands back the same node object).
 */
export function useClassCode(node: TreeNode | null): ClassCode {
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [request, setRequest] = useState({ node, number: 0 });
  const [slowRequest, setSlowRequest] = useState<number | null>(null);
  if (request.node !== node) setRequest({ node, number: request.number + 1 });
  const number = request.number;

  useEffect(() => {
    if (!node) return;
    let live = true;
    const timer = setTimeout(() => {
      if (live) setSlowRequest(number);
    }, SLOW_CODE_MS);
    window.forja.code
      .classCode(node.id)
      .then(
        (result) => {
          // null: another project opened meanwhile, or a newer request replaced this one.
          if (live && result) setShown({ node, request: number, result });
        },
        (e: unknown) => {
          if (live) setShown({ node, request: number, error: ipcErrorMessage(e) });
        },
      )
      .finally(() => {
        clearTimeout(timer);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [node, number]);

  const pending = node && shown?.request !== number ? node : null;
  return {
    shown,
    pending,
    slow: pending !== null && slowRequest === number,
    retry: () => {
      setRequest((r) => ({ node: r.node, number: r.number + 1 }));
    },
  };
}
