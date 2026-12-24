import type { TreeNode } from '@shared/protocol';
import { engineStopped } from '../../engine/engine-life';
import { ipcErrorMessage } from '../../ipc';
import { isBranch, isResourceId } from './node-kinds';

/** Loads the children of a node; `null` when the project changed meanwhile. */
export type ChildLoader = (nodeId: string) => Promise<readonly TreeNode[] | null>;

/** A load that is still running after this long shows a loading row. */
export const SLOW_LOAD_MS = 150;

/** Loads that finish within this window of the last notice share the next one. */
export const LOAD_BATCH_MS = 50;

/** Nodes of a saved tree that are loaded and expanded together (S3-03). */
export const RESTORE_BATCH = 20;

const EMPTY: readonly TreeNode[] = Object.freeze([]);

/**
 * The browsing tree of one project: which nodes are expanded and the children loaded so far.
 *
 * Rows read their own children with `useSyncExternalStore`, so expanding a node re-renders that
 * row only, not the 50 000 around it. Snapshots are stable arrays: the same array until that
 * node's children change.
 */
export class TreeStore {
  readonly roots: readonly TreeNode[];
  readonly #load: ChildLoader;
  readonly #schedule: (fn: () => void, ms: number) => unknown;
  readonly #now: () => number;
  readonly #children = new Map<string, readonly TreeNode[]>();
  readonly #loading = new Map<string, Promise<boolean>>();
  readonly #slow = new Set<string>();
  /** Loads that found the engine stopped, to do when it is back (S3-11). */
  readonly #waiting = new Set<string>();
  readonly #listeners = new Set<() => void>();
  #expanded: ReadonlySet<string> = new Set();
  /** Of a saved tree, what is still to expand (S3-03). */
  #wanted = new Set<string>();
  #restoring: Promise<void> | null = null;
  #failure: { readonly nodeId: string; readonly message: string } | null = null;
  #emitScheduled = false;
  #lastEmit = Number.NEGATIVE_INFINITY;

  constructor(
    roots: readonly TreeNode[],
    load: ChildLoader,
    // A plain call: the browser's setTimeout throws when called as a method of another object.
    schedule: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
    now: () => number = () => performance.now(),
  ) {
    this.roots = roots;
    this.#load = load;
    this.#schedule = schedule;
    this.#now = now;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Expanded nodes; a new set on every change, as React Aria's `expandedKeys` wants. */
  get expanded(): ReadonlySet<string> {
    return this.#expanded;
  }

  /** The children to show under a node: none while it is collapsed or still loading. */
  visibleChildren(nodeId: string): readonly TreeNode[] {
    return this.#expanded.has(nodeId) ? (this.#children.get(nodeId) ?? EMPTY) : EMPTY;
  }

  /** Whether an expanded node has been loading for longer than SLOW_LOAD_MS. */
  isSlow(nodeId: string): boolean {
    return this.#slow.has(nodeId) && this.#expanded.has(nodeId);
  }

  /** The last load that failed, if it has not been dismissed. */
  get failure(): { readonly nodeId: string; readonly message: string } | null {
    return this.#failure;
  }

  dismissFailure(): void {
    if (this.#failure === null) return;
    this.#failure = null;
    this.#emit();
  }

  /** The engine is back: the nodes it could not load are expanded now. */
  engineBack(): void {
    if (this.#wanted.size > 0) void this.restore([]);
    if (this.#waiting.size === 0) return;
    const ids = [...this.#waiting];
    this.#waiting.clear();
    this.#failure = null;
    this.setExpanded([...this.#expanded, ...ids]);
  }

  /**
   * Expands the nodes of a saved tree (S3-03), a level at a time, so parents before their
   * children, and a few at a time, so the window stays free between them. A node the tree does not
   * have is never reached. Stopped by a load that fails; engineBack goes on with it.
   */
  restore(ids: readonly string[]): Promise<void> {
    for (const id of ids) this.#wanted.add(id);
    this.#restoring ??= this.#restore().finally(() => {
      this.#restoring = null;
    });
    return this.#restoring;
  }

  async #restore(): Promise<void> {
    const queue = [...this.roots];
    for (let at = 0; at < queue.length && this.#wanted.size > 0; ) {
      const batch: TreeNode[] = [];
      for (; at < queue.length && batch.length < RESTORE_BATCH; at++) {
        const node = queue[at];
        if (!node) continue;
        if (this.#wanted.has(node.id)) batch.push(node);
        // Expanded already (by the user, or a reveal): what it holds may be wanted.
        else if (this.#expanded.has(node.id)) queue.push(...(this.#children.get(node.id) ?? EMPTY));
      }
      if (batch.length === 0) continue;
      await new Promise<void>((done) => this.#schedule(done, 0));
      const loaded = await Promise.all(batch.map((n) => this.#ensureLoaded(n.id)));
      // Collapsed by the user while it loaded: not wanted any more.
      const open = batch.filter((n, i) => loaded[i] && this.#wanted.has(n.id));
      if (open.length > 0) {
        this.#expanded = new Set([...this.#expanded, ...open.map((n) => n.id)]);
        this.#emit();
      }
      for (const node of open) {
        this.#wanted.delete(node.id);
        queue.push(...(this.#children.get(node.id) ?? EMPTY));
      }
      if (loaded.includes(false)) return;
    }
    // What is left is not in this APK.
    this.#wanted.clear();
  }

  /** What the project keeps: the nodes seen expanded, level by level, and those still to come. */
  expandedToKeep(max: number): string[] {
    const keep = new Set<string>();
    const queue = [...this.roots];
    for (let at = 0; at < queue.length && keep.size < max; at++) {
      const node = queue[at];
      if (!node || !this.#expanded.has(node.id)) continue;
      keep.add(node.id);
      for (const child of this.#children.get(node.id) ?? EMPTY) queue.push(child);
    }
    for (const id of this.#wanted) if (keep.size < max) keep.add(id);
    return [...keep];
  }

  /** Applies React Aria's new set of expanded keys; loads what was just expanded. */
  setExpanded(keys: Iterable<string>): void {
    const next = new Set(keys);
    for (const id of this.#expanded) if (!next.has(id)) this.#wanted.delete(id);
    this.#expanded = next;
    this.#emit();
    for (const id of next) if (!this.#children.has(id)) void this.#ensureLoaded(id);
  }

  toggle(nodeId: string): void {
    const next = new Set(this.#expanded);
    if (!next.delete(nodeId)) next.add(nodeId);
    this.setExpanded(next);
  }

  /**
   * Expands the nodes of `path` in order (ancestors of a class, root first), loading each one
   * before the next. False if a step failed or the project changed.
   */
  async reveal(path: readonly string[]): Promise<boolean> {
    for (const id of path) {
      if (!(await this.#ensureLoaded(id))) return false;
      if (!this.#expanded.has(id)) {
        this.#expanded = new Set([...this.#expanded, id]);
        this.#emit();
      }
    }
    return true;
  }

  /**
   * Where a class is in the tree (S2-03): the nodes to expand down to it, and its row. Each level
   * is loaded on the way (as the rows load it). The row is the class itself, or the deepest class
   * holding it if it has none (an anonymous class); null if the tree does not have it.
   */
  async pathTo(
    classId: string,
  ): Promise<{ readonly expand: readonly string[]; readonly row: string } | null> {
    const pkg = classPackage(classId);
    const expand: string[] = [];
    let row: string | null = null;
    let level = this.roots;
    for (;;) {
      const next = holderIn(level, classId, pkg);
      if (!next) break;
      if (next.id === classId) return { expand, row: classId };
      if (!isBranch(next)) row = next.id;
      if (!(await this.#ensureLoaded(next.id))) break;
      expand.push(next.id);
      level = this.#children.get(next.id) ?? EMPTY;
    }
    // Not down to the class itself: up to the deepest class that holds it, which is not expanded
    // (it is not in `expand` if its own children failed to load).
    if (row === null) return null;
    const at = expand.indexOf(row);
    return { expand: at < 0 ? expand : expand.slice(0, at), row };
  }

  #ensureLoaded(nodeId: string): Promise<boolean> {
    if (this.#children.has(nodeId)) return Promise.resolve(true);
    const running = this.#loading.get(nodeId);
    if (running) return running;
    const task = this.#fetch(nodeId);
    this.#loading.set(nodeId, task);
    return task;
  }

  async #fetch(nodeId: string): Promise<boolean> {
    this.#schedule(() => {
      if (this.#loading.has(nodeId)) {
        this.#slow.add(nodeId);
        // Batched too: with the main thread busy, thousands of these fire at once.
        this.#emitSoon();
      }
    }, SLOW_LOAD_MS);
    try {
      const children = await this.#load(nodeId);
      if (children === null) return false;
      this.#children.set(nodeId, children);
      return true;
    } catch (e) {
      // Collapse it so that expanding again retries, and say what happened.
      const next = new Set(this.#expanded);
      next.delete(nodeId);
      this.#expanded = next;
      this.#failure = { nodeId, message: ipcErrorMessage(e) };
      if (engineStopped(e)) this.#waiting.add(nodeId);
      return false;
    } finally {
      this.#loading.delete(nodeId);
      this.#slow.delete(nodeId);
      this.#emitSoon();
    }
  }

  /**
   * One notice for the loads that finish together: a thousand nodes expanded at once must not
   * mean a thousand renders of a tree of 50 000 rows (each costs as much as the rows shown).
   * At most one notice every LOAD_BATCH_MS; after a quiet spell it goes out at once, so a single
   * expansion does not wait. What the user does (expanding, collapsing) is notified at once
   * instead, because React Aria's `expandedKeys` must not lag a frame.
   */
  #emitSoon(): void {
    if (this.#emitScheduled) return;
    this.#emitScheduled = true;
    const wait = Math.max(0, this.#lastEmit + LOAD_BATCH_MS - this.#now());
    this.#schedule(() => {
      this.#emitScheduled = false;
      this.#emit();
    }, wait);
  }

  #emit(): void {
    this.#lastEmit = this.#now();
    for (const listener of this.#listeners) listener();
  }
}

/** `Lcom/a/B$C;` → `com.a` (the default package is ''). */
function classPackage(classId: string): string {
  const slash = classId.lastIndexOf('/');
  return slash < 0 ? '' : classId.slice(1, slash).replaceAll('/', '.');
}

/**
 * The node of a level on the way to a class: the class itself, else the one that holds it most
 * closely. Obfuscated APKs have top-level classes `a` and `a$b` side by side: `a` would seem to
 * hold `a$b`, and `a$b$c` is held by `a$b` before `a`.
 */
function holderIn(level: readonly TreeNode[], classId: string, pkg: string): TreeNode | undefined {
  let best: TreeNode | undefined;
  for (const node of level) {
    if (node.id === classId) return node;
    if (holds(node, classId, pkg) && (!best || node.id.length > best.id.length)) best = node;
  }
  return best;
}

/**
 * Whether a tree node is, or holds, a class: its package or a package above, or a class above.
 * A file of resources is held by its folders and the resources node, whose ids start its id.
 */
function holds(node: TreeNode, classId: string, pkg: string): boolean {
  if (isResourceId(classId) || isResourceId(node.id)) {
    return node.id === classId || (isBranch(node) && classId.startsWith(node.id));
  }
  if (node.kind === 'package') {
    const name = node.id.slice('pkg:'.length);
    return name === pkg || (name !== '' && pkg.startsWith(`${name}.`));
  }
  return node.id === classId || classId.startsWith(`${node.id.slice(0, -1)}$`);
}
