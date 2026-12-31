import { useEffect, useRef, useState } from 'react';
import { engineStopped, useEngine } from '../engine/engine-life';
import type { ClassCodeResult, ResourceContentResult, TreeNode } from '@shared/protocol';
import { declarationOf, staleSpot, type CodeTarget, type CodeViewKind } from './code-model';
import { ipcErrorMessage } from '../ipc';
import { nextRequest } from '../marks/useMarkPlaces';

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

/** The note or bookmark `target` is the line of, if a rename may have moved it unseen (#212). */
const movedMark = (target: CodeTarget | null) =>
  target && 'at' in target && target.restored && !target.position ? target.mark : undefined;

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
      /** Asked again because names changed (S3-01): it takes the place of the same code. */
      readonly refresh?: boolean;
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
  /** How far the pending class is (#263): from 0 to 1, or `null` if it is not known yet. */
  readonly whole: number | null;
  /** When the pending class was asked for. */
  readonly since: number;
  /** Asks again for the class on screen (after a failure). */
  readonly retry: () => void;
  /** The code on screen is of before a rename, and the new one is on its way. */
  readonly refreshing: boolean;
  /** The code on screen is of before a rename, whatever is on its way (#196). */
  readonly outdated: boolean;
}

/** The classes whose code a rename changed; `n` counts the renames. */
export interface Stale {
  readonly n: number;
  readonly classes: ReadonlySet<string>;
}

export const NOT_STALE: Stale = { n: 0, classes: new Set() };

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
  stale: Stale = NOT_STALE,
): ClassCode {
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [request, setRequest] = useState({
    node,
    view,
    target,
    number: 0,
    refresh: false,
    /** The renames its target knows of. */
    renames: stale.n,
  });
  /** The same, asked once more; a rename since may have moved its line. */
  const again = (r: typeof request): typeof request => ({
    ...r,
    target: r.renames === stale.n ? r.target : r.target && staleSpot(r.target),
    number: r.number + 1,
    renames: stale.n,
  });
  const [outdated, setOutdated] = useState<ShownCode | null>(null);
  const [seenStale, setSeenStale] = useState(stale.n);
  const [slowRequest, setSlowRequest] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ request: number; whole: number | null; since: number }>(
    { request: -1, whole: null, since: 0 },
  );
  const { life } = useEngine();
  const [seen, setSeen] = useState(life);
  if (seen !== life) setSeen(life);
  if (request.node !== node || request.view !== view) {
    setRequest({
      node,
      view,
      target,
      number: request.number + 1,
      refresh: false,
      renames: stale.n,
    });
  } else if (stale.n !== seenStale) {
    setSeenStale(stale.n);
    // Smali and files keep the names of the APK.
    const pending = shown?.request !== request.number;
    const onScreen = shown && 'result' in shown && stale.classes.has(shown.result.classId);
    if (onScreen && shown.view === 'java') setOutdated(shown);
    if (view === 'java' && node && node.kind !== 'file' && (pending || onScreen)) {
      // One on its way is asked again as it was.
      setRequest({
        ...again(request),
        refresh: !pending || request.refresh,
      });
    }
  } else if (seen !== life && shown && ('error' in shown || shown.request !== request.number)) {
    // The engine is back: what it could not answer is asked again.
    setRequest(again(request));
  }
  const kept = useRef(new Map<string, Answer>());
  const number = request.number;
  const requestTarget = request.target;
  const requestView = request.view;
  const refresh = request.refresh;

  // Before the request: what is kept of those classes is of their old names.
  useEffect(() => {
    for (const [key, answer] of kept.current) {
      if (!key.startsWith('java ') || 'nodeId' in answer) continue;
      if (stale.classes.has(answer.classId)) kept.current.delete(key);
    }
  }, [stale]);

  useEffect(() => {
    if (!node) return;
    let live = true;
    const isLive = () => live;
    /** The line asked for, to cancel it. */
    let asking: number | null = null;
    // The same code is on screen: nothing to say while it is brought up to date.
    const since = Date.now();
    const timer = setTimeout(() => {
      if (!live || refresh) return;
      setSlowRequest(number);
      setProgress((p) => (p.request === number ? p : { request: number, whole: null, since }));
    }, SLOW_CODE_MS);
    const stopHearing = window.forja.code.onClassProgress(({ classId, whole }) => {
      if (live && classId === node.id) setProgress({ request: number, whole, since });
    });
    const code = window.forja.code;
    const shown = (result: Answer, target = requestTarget): ShownCode =>
      'nodeId' in result
        ? { node, request: number, resource: result, view: requestView, target }
        : { node, request: number, result, view: requestView, target, refresh };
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
        async (result) => {
          // null: another project opened meanwhile, or a newer request replaced this one.
          if (!live || !result) return;
          // The last used go last; the oldest makes room.
          answers.delete(key);
          answers.set(key, result);
          const [oldest] = answers.keys();
          if (answers.size > KEPT && oldest !== undefined) answers.delete(oldest);
          const mark = refresh || 'nodeId' in result ? undefined : movedMark(requestTarget);
          if (!mark || 'nodeId' in result) {
            setShown(shown(result));
            return;
          }
          asking = nextRequest();
          const places = await window.forja.notes
            .places(asking, result.classId, 'java', [mark])
            .catch((e: unknown) => {
              if (engineStopped(e)) return ipcErrorMessage(e);
              return null;
            });
          asking = null;
          if (!isLive()) return;
          // Its line is asked again when the engine is back.
          if (typeof places === 'string') {
            setShown({ node, request: number, view: requestView, error: places });
            return;
          }
          const at = places?.[0]?.start;
          // Not known: its class, not another line.
          setShown(shown(result, at === undefined ? null : { at }));
        },
        (e: unknown) => {
          // The old code stays; it is asked again when the engine is back.
          if (!live || (refresh && engineStopped(e))) return;
          const before =
            engineStopped(e) && !movedMark(requestTarget)
              ? keptFor(answers, requestView, node.id)
              : undefined;
          if (before) setShown(shown(before));
          else setShown({ node, request: number, view: requestView, error: ipcErrorMessage(e) });
        },
      )
      .finally(() => {
        clearTimeout(timer);
        stopHearing();
      });
    return () => {
      live = false;
      stopHearing();
      clearTimeout(timer);
      if (asking !== null) void window.forja.notes.cancel(asking);
    };
  }, [node, number, requestTarget, requestView, refresh]);

  const pending = node && shown?.request !== number ? node : null;
  return {
    shown,
    pending,
    slow: pending !== null && slowRequest === number,
    whole: progress.request === number ? progress.whole : null,
    since: progress.since,
    refreshing: pending !== null && refresh,
    outdated: shown !== null && outdated === shown,
    retry: () => {
      setRequest(again);
    },
  };
}
