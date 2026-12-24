import { useEffect, useRef, useState } from 'react';
import { engineStopped, useEngine } from '../engine/engine-life';
import type { ClassCodeResult, ResourceContentResult, TreeNode } from '@shared/protocol';
import { declarationOf, type CodeTarget, type CodeViewKind } from './code-model';
import { ipcErrorMessage } from '../ipc';

/** A class still decompiling after this long shows "Decompiling…" (S1-10). */
export const SLOW_CODE_MS = 150;
/** Answers kept to show again while the engine is stopped (S3-11). */
const KEPT = 30;

type Answer = ClassCodeResult | ResourceContentResult;

/** The answer kept for `nodeId`: its own, or that of the class it is declared in. */
export function keptFor(
  answers: ReadonlyMap<string, Answer>,
  view: CodeViewKind,
  nodeId: string,
): Answer | undefined {
  const own = answers.get(`${view} ${nodeId}`);
  if (own) return own;
  for (const [key, answer] of answers) {
    if (!key.startsWith(`${view} `) || 'nodeId' in answer) continue;
    if (!nodeId.startsWith(`${answer.classId.slice(0, -1)}$`)) continue;
    if (declarationOf(answer.annotations, nodeId)) return answer;
  }
  return undefined;
}

/** What is on screen for a class: its code, or why there is none; or a file of the APK. */
export type ShownCode =
  | {
      readonly node: TreeNode;
      readonly request: number;
      /** A file of the APK's resources (S2-10): its text, its image, or what it is. */
      readonly resource: ResourceContentResult;
      readonly view: CodeViewKind;
      /** Where to show its text: a place in it, when the history comes back to it. */
      readonly target: CodeTarget | null;
    }
  | {
      readonly node: TreeNode;
      readonly request: number;
      readonly result: ClassCodeResult;
      /** Java or smali (S2-09). */
      readonly view: CodeViewKind;
      /** The definition that opened it (S2-02), shown with it until another class replaces it. */
      readonly target: CodeTarget | null;
    }
  | {
      readonly node: TreeNode;
      readonly request: number;
      readonly view: CodeViewKind;
      readonly error: string;
    };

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
 * The decompiled code of `node`, or its smali (`view`, S2-09); for a file of the APK (S2-10),
 * what it holds. The code on screen stays until the next one arrives, so a quick
 * class replaces it without a flash; past SLOW_CODE_MS the caller shows that it is decompiling.
 * Only the latest request counts: an older answer arriving late is dropped.
 *
 * Each request has its own number: a new class and a retry both get one. "Slow" belongs to the
 * request that took long, so a class that was slow once is not slow again when it comes back
 * from the cache (the tree hands back the same node object).
 */
export function useClassCode(
  node: TreeNode | null,
  view: CodeViewKind = 'java',
  target: CodeTarget | null = null,
): ClassCode {
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [request, setRequest] = useState({ node, view, target, number: 0 });
  const [slowRequest, setSlowRequest] = useState<number | null>(null);
  const { life } = useEngine();
  const [seen, setSeen] = useState(life);
  if (seen !== life) setSeen(life);
  if (request.node !== node || request.view !== view) {
    setRequest({ node, view, target, number: request.number + 1 });
  } else if (seen !== life && shown && ('error' in shown || shown.request !== request.number)) {
    // The engine is back: what it could not answer is asked again.
    setRequest({ ...request, number: request.number + 1 });
  }
  const kept = useRef(new Map<string, Answer>());
  const number = request.number;
  const requestTarget = request.target;
  const requestView = request.view;

  useEffect(() => {
    if (!node) return;
    let live = true;
    const timer = setTimeout(() => {
      if (live) setSlowRequest(number);
    }, SLOW_CODE_MS);
    const code = window.forja.code;
    const shown = (result: ClassCodeResult | ResourceContentResult): ShownCode =>
      'nodeId' in result
        ? { node, request: number, resource: result, view: requestView, target: requestTarget }
        : { node, request: number, result, view: requestView, target: requestTarget };
    const asked: Promise<ClassCodeResult | ResourceContentResult | null> =
      node.kind === 'file'
        ? code.resourceContent(node.id)
        : requestView === 'smali'
          ? code.classSmali(node.id)
          : code.classCode(node.id);
    const answers = kept.current;
    const key = `${requestView} ${node.id}`;
    asked
      .then(
        (result) => {
          // null: another project opened meanwhile, or a newer request replaced this one.
          if (!live || !result) return;
          // The last used go last; the oldest makes room.
          answers.delete(key);
          answers.set(key, result);
          const [oldest] = answers.keys();
          if (answers.size > KEPT && oldest !== undefined) answers.delete(oldest);
          setShown(shown(result));
        },
        (e: unknown) => {
          if (!live) return;
          const before = engineStopped(e) ? keptFor(answers, requestView, node.id) : undefined;
          if (before) setShown(shown(before));
          else setShown({ node, request: number, view: requestView, error: ipcErrorMessage(e) });
        },
      )
      .finally(() => {
        clearTimeout(timer);
      });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [node, number, requestTarget, requestView]);

  const pending = node && shown?.request !== number ? node : null;
  return {
    shown,
    pending,
    slow: pending !== null && slowRequest === number,
    retry: () => {
      setRequest((r) => ({ ...r, number: r.number + 1 }));
    },
  };
}
