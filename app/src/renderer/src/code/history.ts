import { isCodeNode, type TabNode } from './tabs';

/** Visits kept: past this, the oldest go. */
export const HISTORY_LIMIT = 100;

/** A class (or a graph, S3-16) the user jumped to, and where in it: the target it opened at, then where they left it. */
export interface Visit<T> {
  readonly node: TabNode;
  readonly target: T | null;
}

/**
 * Back and forward through the jumps (S2-03, RF-11). Only jumps are visits (decision of the PO):
 * opening a class, going to a definition or to a usage; moving the caret or scrolling is not.
 */
export interface History<T> {
  readonly visits: readonly Visit<T>[];
  /** The visit on screen; -1 before the first. */
  readonly index: number;
  /** Grows with each visit and step: with the visits at their limit, `index` stays (#196). */
  readonly moves: number;
}

export const emptyHistory: History<never> = { visits: [], index: -1, moves: 0 };

/**
 * The visits as the user leaves the current one: it keeps where they were, `here`, if that is
 * its class (one still loading has nothing on screen to remember yet).
 */
function leaving<T>(history: History<T>, here: Visit<T> | null): Visit<T>[] {
  const visits = [...history.visits];
  const current = visits[history.index];
  if (current && here?.node.id === current.node.id) {
    visits[history.index] = { node: current.node, target: here.target };
  }
  return visits;
}

/**
 * A jump to `to`, from `here`: what was ahead goes, as in a browser. Opening the class already on
 * screen at no particular place is not a new visit.
 */
export function visit<T>(history: History<T>, here: Visit<T> | null, to: Visit<T>): History<T> {
  const current = history.visits[history.index];
  if (current && to.target === null && current.node.id === to.node.id) return history;
  const visits = leaving(history, here).slice(0, history.index + 1);
  visits.push(to);
  const visitsKept = visits.slice(-HISTORY_LIMIT);
  return { visits: visitsKept, index: visitsKept.length - 1, moves: history.moves + 1 };
}

/** The visits with the places in changed code found anew (S3-01); see tabs' `renamed`. */
export function renamedVisits<T extends object>(
  history: History<T>,
  changed: (classId: string) => boolean,
  restored: (target: T) => T,
): History<T> {
  const visits = history.visits.map((v) =>
    v.target && changed(v.node.id) ? { ...v, target: restored(v.target) } : v,
  );
  return { ...history, visits };
}

/** The visits to graphs with their new names: Back opens their tabs from here (#163). */
export function retitledVisits<T>(
  history: History<T>,
  names: ReadonlyMap<string, string>,
): History<T> {
  const visits = history.visits.map((v) => {
    const name = names.get(v.node.id);
    return isCodeNode(v.node) || name === undefined ? v : { ...v, node: { ...v.node, name } };
  });
  return { ...history, visits };
}

export function canGoBack(history: History<unknown>): boolean {
  return history.index > 0;
}

export function canGoForward(history: History<unknown>): boolean {
  return history.index < history.visits.length - 1;
}

/** One visit back (or forward, `step` 1), from `here`; null if there is none. */
export function step<T>(
  history: History<T>,
  here: Visit<T> | null,
  by: -1 | 1,
): { readonly history: History<T>; readonly to: Visit<T> } | null {
  const index = history.index + by;
  const to = history.visits[index];
  if (index < 0 || !to) return null;
  return {
    history: { visits: leaving(history, here), index, moves: history.moves + 1 },
    to,
  };
}
