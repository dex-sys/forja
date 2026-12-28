import type { TreeNode } from '@shared/protocol';
import { isIn } from '../../code/code-model';
import { engineStopped } from '../../engine/engine-life';
import { ipcErrorMessage } from '../../ipc';
import { isBranch, isResourceId } from './node-kinds';

/** Loads the children of a node; `null` when the project changed meanwhile. */
export type ChildLoader = (nodeId: string) => Promise<readonly TreeNode[] | null>;

/** A load that is still running after this long shows a loading row. */
export const SLOW_LOAD_MS = 150;

/** Loads that finish within this window of the last notice share the next one. */
export const LOAD_BATCH_MS = 50;

/** Nodes of a saved tree that are loaded together (S3-03). */
export const RESTORE_BATCH = 20;

/** Rows of a saved tree that are shown together, or those of one node if it has more. */
export const RESTORE_ROWS = 300;

/**
 * Rows added in one notice, in the whole tree (S3-08): each one is a task of the window, and
 * React Aria copies every row of the tree in each. The rest of a large package comes after.
 */
export const ROWS_AT_ONCE = 150;

const EMPTY: readonly TreeNode[] = Object.freeze([]);

/**
 * The browsing tree of one project: which nodes are expanded and the children loaded so far.
 *
 * Rows read their own children with `useSyncExternalStore`, so expanding a node re-renders that
 * row only, not the 50 000 around it. Snapshots are stable arrays: the same array until that
 * node's children change. A node that opens fills a part at a time, ROWS_AT_ONCE rows for all of
 * them in each notice.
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
  /** Loaded ones with old names, to read again when the engine is back (S3-01). */
  readonly #old = new Set<string>();
  readonly #listeners = new Set<() => void>();
  #expanded: ReadonlySet<string> = new Set();
  /** Of a saved tree, what is still to expand (S3-03). */
  #wanted = new Set<string>();
  /** The latest restore: an earlier one gives up. */
  #run = 0;
  #failure: { readonly nodeId: string; readonly message: string } | null = null;
  /** The nodes still filling and how many of their rows show; each one after its ancestors. */
  readonly #filling = new Map<string, number>();
  /** The rows of those nodes: the same array until their source or their count changes. */
  readonly #parts = new Map<string, { from: readonly TreeNode[]; rows: readonly TreeNode[] }>();
  /** Rows that may still be added before the next notice. */
  #room = ROWS_AT_ONCE;
  #partScheduled = false;
  /** Out of the screen: nothing fills. */
  #held = false;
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

  /**
   * `node` has another name, and the classes `changed` other code (S3-01). The nodes that show
   * names of those are read again, keeping their rows until then; the collapsed ones are
   * forgotten, to be read when they open.
   */
  refresh(node: string, changed: ReadonlySet<string>): Promise<void> {
    // A renamed top-level class is a row of its package.
    const pkg = node.includes('->') || node.includes('#') ? null : `pkg:${classPackage(node)}`;
    const old = (id: string) => id === pkg || (!id.startsWith('pkg:') && isIn(id, changed));
    const open: string[] = [];
    for (const id of new Set([...this.#children.keys(), ...this.#loading.keys()])) {
      if (!old(id)) continue;
      if (this.#expanded.has(id)) open.push(id);
      else if (!this.#loading.has(id)) this.#children.delete(id);
    }
    return this.#reload(open);
  }

  async #reload(ids: readonly string[]): Promise<void> {
    for (let at = 0; at < ids.length; at += RESTORE_BATCH) {
      if (at > 0) await this.#pause();
      await Promise.all(ids.slice(at, at + RESTORE_BATCH).map((id) => this.#readAgain(id)));
    }
  }

  async #readAgain(id: string): Promise<void> {
    // A load under way may bring the old names: after it, once more.
    await this.#loading.get(id);
    this.#old.delete(id);
    let children;
    try {
      children = await this.#load(id);
    } catch (e) {
      if (engineStopped(e)) this.#old.add(id);
      return;
    }
    if (children === null) return;
    const before = this.#children.get(id);
    // A row whose node says the same keeps the object, and is not drawn again.
    const kept = new Map(before?.map((n) => [n.id, n]));
    const next = children.map((n) => {
      const was = kept.get(n.id);
      return was && sameNode(was, n) ? was : n;
    });
    if (before?.length === next.length && next.every((n, i) => n === before[i])) return;
    this.#children.set(id, next);
    this.#emitSoon();
  }

  /**
   * The children to show under a node: none while it is collapsed or still loading, the first ones
   * while it is filling.
   */
  visibleChildren(nodeId: string): readonly TreeNode[] {
    const all = this.#expanded.has(nodeId) ? (this.#children.get(nodeId) ?? EMPTY) : EMPTY;
    const shown = this.#filling.get(nodeId);
    if (shown === undefined || shown >= all.length) return all;
    if (shown === 0) return EMPTY;
    const part = this.#parts.get(nodeId);
    if (part?.from === all && part.rows.length === shown) return part.rows;
    const rows = all.slice(0, shown);
    this.#parts.set(nodeId, { from: all, rows });
    return rows;
  }

  /** Whether rows are still to be added to what is expanded. */
  get filling(): boolean {
    return this.#held || this.#filling.size > 0;
  }

  /** The tree is on screen with all its rows. */
  filled(): Promise<void> {
    return this.#until(() => !this.filling);
  }

  /** The tree leaves the screen (the filtered one takes its place): all of it is to fill again. */
  hold(): void {
    this.#held = true;
    this.#filling.clear();
    this.#parts.clear();
    for (const { id } of this.roots) this.#fillFrom(id);
    this.#emit();
  }

  /** The tree is back on the screen: its rows mount again, a part at a time. */
  release(): void {
    this.#held = false;
    this.#room = ROWS_AT_ONCE;
    this.#fill();
    this.#emit();
  }

  /** Waits for a notice that finds `done`. */
  #until(done: () => boolean): Promise<void> {
    if (done()) return Promise.resolve();
    return new Promise((resolve) => {
      const off = this.subscribe(() => {
        if (!done()) return;
        off();
        resolve();
      });
    });
  }

  /** What is expanded and loaded from `id` down, parents first: those rows mount together. */
  #openFrom(id: string, isOpen: (id: string) => boolean): string[] {
    const open: string[] = [];
    const stack = [id];
    for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
      const children = this.#children.get(at);
      if (!children || !isOpen(at)) continue;
      open.push(at);
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i];
        if (child && isOpen(child.id)) stack.push(child.id);
      }
    }
    return open;
  }

  /** `id` and what is open under it are to fill from their first row. */
  #fillFrom(id: string): void {
    for (const open of this.#openFrom(id, (n) => this.#expanded.has(n))) {
      this.#filling.delete(open);
      this.#filling.set(open, 0);
    }
  }

  /** Adds rows while there is room for them in the next notice. */
  #fill(): void {
    if (this.#held) return;
    for (const [id, shown] of this.#filling) {
      const total = this.#children.get(id)?.length ?? 0;
      const next = Math.min(total, shown + this.#room);
      this.#room -= Math.max(0, next - shown);
      if (next < total) {
        this.#filling.set(id, next);
        return;
      }
      this.#filling.delete(id);
      this.#parts.delete(id);
    }
  }

  /** Changes what is expanded: what opens starts to fill, and what closes stops. */
  #expandOnly(next: ReadonlySet<string>): void {
    const before = this.#expanded;
    this.#expanded = next;
    if (this.#filling.size > 0) {
      for (const id of before) {
        if (next.has(id)) continue;
        for (const open of this.#openFrom(id, (n) => before.has(n))) {
          this.#filling.delete(open);
          this.#parts.delete(open);
        }
      }
    }
    // One under another that opens too is there already, after it.
    for (const id of next) if (!before.has(id) && !this.#filling.has(id)) this.#fillFrom(id);
    this.#fill();
  }

  /** The node of a row, among the roots and what is loaded. */
  node(id: string): TreeNode | null {
    for (const level of [this.roots, ...this.#children.values()]) {
      const found = level.find((n) => n.id === id);
      if (found) return found;
    }
    return null;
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
    if (this.#old.size > 0) void this.#reload([...this.#old]);
    if (this.#wanted.size > 0) void this.restore([]);
    if (this.#waiting.size === 0) return;
    const ids = [...this.#waiting];
    this.#waiting.clear();
    this.#failure = null;
    this.setExpanded([...this.#expanded, ...ids]);
  }

  /**
   * Expands the nodes of a saved tree (S3-03); with `replace`, in place of those expanded now. It
   * loads parents before their children, a few at a time, and shows them RESTORE_ROWS rows at a
   * time: drawing the new ones is what takes long, and the window is free in between. A node the
   * tree does not have is never reached. With the engine stopped, engineBack goes on.
   */
  restore(ids: readonly string[], replace = false): Promise<void> {
    if (replace) {
      this.#wanted.clear();
      this.#expandOnly(new Set());
      this.#emit();
    }
    for (const id of ids) this.#wanted.add(id);
    return this.#restore(++this.#run);
  }

  async #restore(run: number): Promise<void> {
    const left = new Set(this.#wanted);
    const queue = [...this.roots];
    let toShow: string[] = [];
    let rows = 0;
    for (let at = 0; at < queue.length && left.size > 0; ) {
      const batch: string[] = [];
      for (; at < queue.length && batch.length < RESTORE_BATCH; at++) {
        const id = queue[at]?.id ?? '';
        if (left.delete(id)) batch.push(id);
        // Expanded already (by the user, or a reveal): what it holds may be wanted.
        else if (this.#expanded.has(id)) queue.push(...(this.#children.get(id) ?? EMPTY));
      }
      if (batch.length === 0) continue;
      await this.#pause();
      const loaded = await Promise.all(batch.map((id) => this.#ensureLoaded(id)));
      // A later restore took over: it finds loaded what this one has loaded.
      if (run !== this.#run) return;
      for (const [i, id] of batch.entries()) {
        if (!loaded[i]) {
          // Any other failure is that node's: the rest go on.
          if (!this.#waiting.has(id)) continue;
          this.#show(toShow);
          return;
        }
        const children = this.#children.get(id) ?? EMPTY;
        queue.push(...children);
        toShow.push(id);
        rows += children.length;
        if (rows < RESTORE_ROWS) continue;
        this.#show(toShow);
        toShow = [];
        rows = 0;
        await this.#pause();
        if (run !== this.#run) return;
      }
    }
    this.#show(toShow);
    // What is left is not in this APK, or could not be loaded.
    this.#wanted.clear();
    await this.#shown();
  }

  /** The rows of what is expanded are there; nothing to wait for with the tree off the screen. */
  #shown(): Promise<void> {
    return this.#until(() => this.#held || this.#filling.size === 0);
  }

  #pause(): Promise<void> {
    return new Promise((done) => this.#schedule(done, 0));
  }

  /** Expands loaded nodes of the saved tree, unless the user has collapsed them meanwhile. */
  #show(ids: readonly string[]): void {
    const shown = ids.filter((id) => this.#wanted.delete(id));
    if (shown.length === 0) return;
    this.#expandOnly(new Set([...this.#expanded, ...shown]));
    this.#emit();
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
    this.#expandOnly(next);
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
   * before the next, and waits for their rows. False if a step failed or the project changed.
   */
  async reveal(path: readonly string[]): Promise<boolean> {
    for (const id of path) {
      if (!(await this.#ensureLoaded(id))) return false;
      if (!this.#expanded.has(id)) {
        this.#expandOnly(new Set([...this.#expanded, id]));
        this.#emit();
      }
    }
    // Only its own: another large package may be still filling.
    await this.#until(() => this.#held || !path.some((id) => this.#filling.has(id)));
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
      if (this.#expanded.has(nodeId)) {
        this.#fillFrom(nodeId);
        this.#fill();
      }
      return true;
    } catch (e) {
      // Collapse it so that expanding again retries, and say what happened.
      const next = new Set(this.#expanded);
      next.delete(nodeId);
      this.#expandOnly(next);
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
    this.#room = ROWS_AT_ONCE;
    if (!this.#held && this.#filling.size > 0) this.#nextPart();
  }

  /** The next rows, in another task: the window answers in between. */
  #nextPart(): void {
    if (this.#partScheduled) return;
    this.#partScheduled = true;
    this.#schedule(() => {
      this.#partScheduled = false;
      if (this.#held || this.#filling.size === 0) return;
      this.#fill();
      this.#emit();
    }, 0);
  }
}

function sameNode(a: TreeNode, b: TreeNode): boolean {
  const keys = Object.keys(a) as (keyof TreeNode)[];
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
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
