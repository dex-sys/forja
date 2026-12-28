import { describe, expect, it } from 'vitest';
import type { FilterNode, TreeNode } from '@shared/protocol';
import { ENGINE_STOPPED } from '@shared/project';
import { countMarked, filterExpandedKeys, firstMatch, firstRows, pathTo } from './tree-filter';
import { ipcErrorMessage } from '../../ipc';
import { LOAD_BATCH_MS, RESTORE_ROWS, ROWS_AT_ONCE, SLOW_LOAD_MS, TreeStore } from './tree-store';

const pkg = (id: string, classes = 1): TreeNode => ({
  id: `pkg:${id}`,
  kind: 'package',
  name: id,
  hasChildren: true,
  classes,
});
const cls = (name: string): TreeNode => ({
  id: `L${name};`,
  kind: 'class',
  name,
  hasChildren: false,
});

function setup(clock = { now: 0 }) {
  const pending = new Map<string, { resolve: (v: readonly TreeNode[] | null) => void; reject: (e: Error) => void }>();
  const timers: (() => void)[] = [];
  const delays: number[] = [];
  const store = new TreeStore(
    [pkg('com.a'), pkg('com.b')],
    (id) =>
      new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
      }),
    (fn, ms) => {
      timers.push(fn);
      delays.push(ms);
    },
    () => clock.now,
  );
  let emits = 0;
  store.subscribe(() => {
    emits++;
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { store, pending, timers, delays, emits: () => emits, settle };
}

describe('TreeStore', () => {
  it('loads the children of a node when it is expanded, once', async () => {
    const { store, pending, settle } = setup();
    store.setExpanded(['pkg:com.a']);
    expect(store.visibleChildren('pkg:com.a')).toEqual([]);
    store.setExpanded(['pkg:com.a']); // still loading: no second request
    expect([...pending.keys()]).toEqual(['pkg:com.a']);

    pending.get('pkg:com.a')?.resolve([cls('A')]);
    await settle();
    expect(store.visibleChildren('pkg:com.a')).toEqual([cls('A')]);
  });

  it('hides the children of a collapsed node but keeps them for later', async () => {
    const { store, pending, settle } = setup();
    store.setExpanded(['pkg:com.a']);
    pending.get('pkg:com.a')?.resolve([cls('A')]);
    await settle();
    const shown = store.visibleChildren('pkg:com.a');

    store.toggle('pkg:com.a');
    expect(store.visibleChildren('pkg:com.a')).toEqual([]);
    pending.clear();
    store.toggle('pkg:com.a');
    expect(pending.size).toBe(0);
    // The same array: rows that did not change are not re-rendered.
    expect(store.visibleChildren('pkg:com.a')).toBe(shown);
  });

  it('gives a new set of expanded keys on every change', () => {
    const { store } = setup();
    const before = store.expanded;
    store.toggle('pkg:com.a');
    expect(store.expanded).not.toBe(before);
    expect([...store.expanded]).toEqual(['pkg:com.a']);
  });

  it('gives one notice for loads that finish together, and one at once for the user', async () => {
    const { store, pending, timers, emits, settle } = setup();
    store.setExpanded(['pkg:com.a', 'pkg:com.b']);
    expect(emits()).toBe(1); // the expansion itself, at once
    timers.length = 0; // the slow-load timers
    pending.get('pkg:com.a')?.resolve([cls('A')]);
    pending.get('pkg:com.b')?.resolve([cls('B')]);
    await settle();
    expect(emits()).toBe(1);
    expect(timers).toHaveLength(1);
    timers[0]?.();
    expect(emits()).toBe(2);
    expect(store.visibleChildren('pkg:com.b')).toEqual([cls('B')]);
  });

  it('batches loads within LOAD_BATCH_MS of the last notice, and not after a quiet spell', async () => {
    const clock = { now: 1000 };
    const { store, pending, timers, delays, settle } = setup(clock);
    store.setExpanded(['pkg:com.a']); // a notice at t = 1000
    delays.length = 0;
    clock.now = 1010;
    pending.get('pkg:com.a')?.resolve([]);
    await settle();
    expect(delays).toEqual([LOAD_BATCH_MS - 10]);
    timers.splice(0).forEach((fire) => {
      fire();
    });

    clock.now = 5000;
    store.toggle('pkg:com.b'); // notice at t = 5000
    delays.length = 0;
    clock.now = 5200; // quiet for longer than the window
    pending.get('pkg:com.b')?.resolve([]);
    await settle();
    expect(delays).toEqual([0]);
  });

  it('gives one notice for many loads turning slow at once', () => {
    const { store, timers, emits } = setup();
    store.setExpanded(['pkg:com.a', 'pkg:com.b']);
    const before = emits();
    const slowTimers = timers.splice(0);
    slowTimers.forEach((fire) => {
      fire();
    });
    expect(store.isSlow('pkg:com.a') && store.isSlow('pkg:com.b')).toBe(true);
    expect(emits()).toBe(before); // not one each, synchronously
    expect(timers).toHaveLength(1); // a single batched notice
  });

  it('marks a load as slow only after SLOW_LOAD_MS', async () => {
    const { store, pending, timers, settle } = setup();
    expect(SLOW_LOAD_MS).toBe(150);
    store.setExpanded(['pkg:com.a']);
    expect(store.isSlow('pkg:com.a')).toBe(false);
    timers.forEach((fire) => {
      fire();
    });
    expect(store.isSlow('pkg:com.a')).toBe(true);
    pending.get('pkg:com.a')?.resolve([]);
    await settle();
    expect(store.isSlow('pkg:com.a')).toBe(false);
  });

  it('a fast load never shows as slow', async () => {
    const { store, pending, timers, settle } = setup();
    store.setExpanded(['pkg:com.a']);
    pending.get('pkg:com.a')?.resolve([]);
    await settle();
    timers.forEach((fire) => {
      fire();
    });
    expect(store.isSlow('pkg:com.a')).toBe(false);
  });

  it('collapses a node whose load failed and says why; expanding again retries', async () => {
    const { store, pending, settle } = setup();
    store.setExpanded(['pkg:com.a']);
    pending.get('pkg:com.a')?.reject(new Error('The engine stopped.'));
    await settle();
    expect(store.expanded.has('pkg:com.a')).toBe(false);
    expect(store.failure).toEqual({ nodeId: 'pkg:com.a', message: 'The engine stopped.' });

    store.dismissFailure();
    expect(store.failure).toBeNull();
    pending.clear();
    store.toggle('pkg:com.a');
    expect([...pending.keys()]).toEqual(['pkg:com.a']);
  });

  it('expands, once the engine is back, what it could not load without it (S3-11)', async () => {
    const { store, pending, settle } = setup();
    store.setExpanded(['pkg:com.a']);
    pending.get('pkg:com.a')?.reject(new Error(ENGINE_STOPPED));
    await settle();
    expect(store.failure?.message).toBe(ENGINE_STOPPED);
    pending.clear();
    store.engineBack();
    expect(store.failure).toBeNull();
    expect([...pending.keys()]).toEqual(['pkg:com.a']);
    pending.get('pkg:com.a')?.resolve([cls('A')]);
    await settle();
    expect(store.visibleChildren('pkg:com.a')).toEqual([cls('A')]);
  });

  it('reveals a path by loading and expanding each step in order', async () => {
    const { store, pending, settle } = setup();
    const done = store.reveal(['pkg:com.a', 'LOuter;']);
    await settle();
    expect([...pending.keys()]).toEqual(['pkg:com.a']); // one step at a time
    pending.get('pkg:com.a')?.resolve([cls('Outer')]);
    await settle();
    pending.get('LOuter;')?.resolve([cls('Outer$Inner')]);
    await expect(done).resolves.toBe(true);
    expect([...store.expanded]).toEqual(['pkg:com.a', 'LOuter;']);
  });

  it('stops revealing when the project changed', async () => {
    const { store, pending, settle } = setup();
    const done = store.reveal(['pkg:com.a', 'LOuter;']);
    await settle();
    pending.get('pkg:com.a')?.resolve(null);
    await expect(done).resolves.toBe(false);
    expect(store.expanded.size).toBe(0);
  });
});

describe('filtered tree helpers', () => {
  const f = (node: TreeNode, children: FilterNode[] = [], match?: [number, number]): FilterNode => ({
    node,
    children,
    ...(match ? { match: { start: match[0], end: match[1] } } : {}),
  });
  const inner = f(cls('Outer$Inner'), [], [0, 5]);
  const outer = f(cls('Outer'), [inner]);
  const dog = f(cls('Dog'), [], [0, 3]);
  const roots = [f(pkg('com.a'), [outer, dog])];

  it('opens every node that kept children', () => {
    expect([...filterExpandedKeys(roots)]).toEqual(['pkg:com.a', 'LOuter;']);
  });

  it('finds the path to a node', () => {
    expect(pathTo(roots, 'LOuter$Inner;')).toEqual(['pkg:com.a', 'LOuter;']);
    expect(pathTo(roots, 'pkg:com.a')).toEqual([]);
    expect(pathTo(roots, 'LNope;')).toBeNull();
  });

  it('counts the classes that carry a match', () => {
    expect(countMarked(roots)).toBe(2);
    expect(countMarked([])).toBe(0);
  });

  it('finds the first match in tree order', () => {
    expect(firstMatch(roots)).toBe(inner);
    expect(firstMatch([])).toBeNull();
  });

  it('strips the prefix Electron adds to errors from the main process', () => {
    const e = new Error("Error invoking remote method 'tree:children': Error: No APK is open.");
    expect(ipcErrorMessage(e)).toBe('No APK is open.');
    expect(ipcErrorMessage(new Error('plain'))).toBe('plain');
  });
});

describe('TreeStore.pathTo', () => {
  // de.m is compacted (de holds nothing else); Main holds an inner class; Top is in no package.
  const children: Record<string, readonly TreeNode[]> = {
    'pkg:de.m': [pkg('de.m.app'), cls('de/m/Util')],
    'pkg:de.m.app': [{ ...cls('de/m/app/Main'), hasChildren: true }],
    'Lde/m/app/Main;': [cls('de/m/app/Main$Inner')],
    'pkg:': [cls('Top')],
    'pkg:dex': [cls('dex/Z')],
  };
  const store = () =>
    new TreeStore([pkg('de.m'), pkg('dex'), pkg('')], (id) => Promise.resolve(children[id] ?? []));

  it('expands the packages and the classes down to a class', async () => {
    expect(await store().pathTo('Lde/m/app/Main;')).toEqual({
      expand: ['pkg:de.m', 'pkg:de.m.app'],
      row: 'Lde/m/app/Main;',
    });
    expect(await store().pathTo('Lde/m/app/Main$Inner;')).toEqual({
      expand: ['pkg:de.m', 'pkg:de.m.app', 'Lde/m/app/Main;'],
      row: 'Lde/m/app/Main$Inner;',
    });
  });

  it('does not take a package for another that starts the same (de.m, dex)', async () => {
    expect(await store().pathTo('Lde/m/Util;')).toEqual({ expand: ['pkg:de.m'], row: 'Lde/m/Util;' });
    expect(await store().pathTo('Ldex/Z;')).toEqual({ expand: ['pkg:dex'], row: 'Ldex/Z;' });
  });

  it('finds a class in the default package', async () => {
    expect(await store().pathTo('LTop;')).toEqual({ expand: ['pkg:'], row: 'LTop;' });
  });

  it('stops at the class that holds one the tree does not show', async () => {
    expect(await store().pathTo('Lde/m/app/Main$1;')).toEqual({
      expand: ['pkg:de.m', 'pkg:de.m.app'],
      row: 'Lde/m/app/Main;',
    });
  });

  it('takes the class itself over a sibling whose name starts it (obfuscated a and a$b)', async () => {
    const tree = new TreeStore([pkg('x')], (id) =>
      Promise.resolve(
        id === 'pkg:x'
          ? [
              { ...cls('x/a'), hasChildren: true },
              { ...cls('x/a$b'), hasChildren: true },
              cls('x/a$b$c'),
            ]
          : [],
      ),
    );
    expect(await tree.pathTo('Lx/a$b;')).toEqual({ expand: ['pkg:x'], row: 'Lx/a$b;' });
    expect(await tree.pathTo('Lx/a$b$c;')).toEqual({ expand: ['pkg:x'], row: 'Lx/a$b$c;' });
    // An inner class the tree does not show: the class that holds it most closely.
    expect(await tree.pathTo('Lx/a$b$1;')).toEqual({ expand: ['pkg:x'], row: 'Lx/a$b;' });
  });

  it('keeps the packages open when the holding class fails to load its children', async () => {
    const tree = new TreeStore([pkg('de.m')], (id) =>
      id === 'Lde/m/Main;'
        ? Promise.reject(new Error('engine'))
        : Promise.resolve(id === 'pkg:de.m' ? [{ ...cls('de/m/Main'), hasChildren: true }] : []),
    );
    expect(await tree.pathTo('Lde/m/Main$1;')).toEqual({ expand: ['pkg:de.m'], row: 'Lde/m/Main;' });
  });

  it('is null for a class the tree does not have', async () => {
    expect(await store().pathTo('Lorg/x/Y;')).toBeNull();
  });

  it('opens the resources and their folders down to a file (S2-10)', async () => {
    const node = (id: string, kind: TreeNode['kind'], name: string): TreeNode => ({
      id,
      kind,
      name,
      hasChildren: kind !== 'file',
    });
    const files: Record<string, readonly TreeNode[]> = {
      'res:': [
        node('res:AndroidManifest.xml', 'file', 'AndroidManifest.xml'),
        node('res:res/', 'folder', 'res'),
        // A folder whose name starts another's: values, values-es.
        node('res:resources/', 'folder', 'resources'),
      ],
      'res:res/': [node('res:res/values/', 'folder', 'values'), node('res:res/values-es/', 'folder', 'values-es')],
      'res:res/values-es/': [node('res:res/values-es/strings.xml', 'file', 'strings.xml')],
    };
    // A package named like the resources holds none of their files.
    const tree = new TreeStore([pkg('res'), node('res:', 'resources', '')], (id) =>
      Promise.resolve(files[id] ?? []),
    );
    expect(await tree.pathTo('res:res/values-es/strings.xml')).toEqual({
      expand: ['res:', 'res:res/', 'res:res/values-es/'],
      row: 'res:res/values-es/strings.xml',
    });
    expect(await tree.pathTo('res:AndroidManifest.xml')).toEqual({
      expand: ['res:'],
      row: 'res:AndroidManifest.xml',
    });
    // A file the tree does not have: no row, nothing to select.
    expect(await tree.pathTo('res:res/values/colors.xml')).toBeNull();
  });
});

describe('TreeStore, a saved tree (S3-03)', () => {
  const inner: TreeNode = pkg('com.a.in');

  it('expands parents before their children and skips what is not there', async () => {
    const { store, pending, timers, settle } = setup();
    const step = async (id: string, children: readonly TreeNode[]) => {
      while (timers.length) timers.shift()?.();
      await settle();
      pending.get(id)?.resolve(children);
      await settle();
    };
    const done = store.restore(['pkg:com.a.in', 'pkg:gone', 'pkg:com.a']);
    expect(store.expandedToKeep(10)).toEqual(['pkg:com.a.in', 'pkg:gone', 'pkg:com.a']);
    expect(pending.size).toBe(0); // off the first paint
    let notices = 0;
    store.subscribe(() => notices++);
    await step('pkg:com.a', [inner, cls('A')]);
    // Few rows are shown together: a notice for each level would draw the whole tree again.
    expect(store.expanded.size).toBe(0);
    expect(store.expandedToKeep(10)).toEqual(['pkg:com.a.in', 'pkg:gone', 'pkg:com.a']);
    await step('pkg:com.a.in', []);
    await done;
    expect(notices).toBeLessThanOrEqual(3); // one for the tree, one for each load that ended
    expect([...store.expanded]).toEqual(['pkg:com.a', 'pkg:com.a.in']);
    expect(store.expandedToKeep(10)).toEqual(['pkg:com.a', 'pkg:com.a.in']);
    expect([...pending.keys()]).toEqual(['pkg:com.a', 'pkg:com.a.in']);
    expect(store.expandedToKeep(1)).toEqual(['pkg:com.a']);
  });

  it('goes on when the engine is back, and keeps what is still to come', async () => {
    const { store, pending, timers, settle } = setup();
    const run = async () => {
      while (timers.length) timers.shift()?.();
      await settle();
    };
    const done = store.restore(['pkg:com.a']);
    await run();
    pending.get('pkg:com.a')?.reject(new Error(ENGINE_STOPPED));
    await done;
    expect(store.expandedToKeep(10)).toEqual(['pkg:com.a']);
    store.engineBack();
    await run();
    pending.get('pkg:com.a')?.resolve([cls('A')]);
    await settle();
    expect(store.visibleChildren('pkg:com.a')).toEqual([cls('A')]);
  });

  it('goes on with the rest when one node cannot be loaded, and does not keep that one', async () => {
    const roots = [pkg('bad'), pkg('good')];
    const files: Record<string, readonly TreeNode[]> = {
      'pkg:good': [pkg('good.in')],
      'pkg:good.in': [cls('A')],
    };
    const store = new TreeStore(roots, (id) =>
      files[id] ? Promise.resolve(files[id]) : Promise.reject(new Error('Broken')),
    );
    await store.restore(['pkg:bad', 'pkg:good', 'pkg:good.in', 'pkg:bad.in']);
    expect([...store.expanded]).toEqual(['pkg:good', 'pkg:good.in']);
    expect(store.failure?.nodeId).toBe('pkg:bad');
    expect(store.expandedToKeep(10)).toEqual(['pkg:good', 'pkg:good.in']);
  });

  it('puts a tree read again in place of the one there was', async () => {
    const store = new TreeStore([pkg('a'), pkg('b'), pkg('c')], () => Promise.resolve([]));
    await store.restore(['pkg:a', 'pkg:b']);
    // One still on its way gives up: what it was to expand is not of the new tree.
    const late = store.restore(['pkg:b', 'pkg:a'], true);
    await store.restore(['pkg:c'], true);
    await late;
    expect([...store.expanded]).toEqual(['pkg:c']);
    expect(store.expandedToKeep(10)).toEqual(['pkg:c']);
  });

  it('shows many rows a part at a time', async () => {
    const roots = Array.from({ length: 5 }, (_, i) => pkg(`p${String(i)}`));
    const some = Array.from({ length: RESTORE_ROWS / 2 }, (_, i) => cls(`C${String(i)}`));
    const store = new TreeStore(roots, () => Promise.resolve(some));
    const sizes = new Set<number>();
    store.subscribe(() => sizes.add(store.expanded.size));
    await store.restore(roots.map((r) => r.id));
    expect([...sizes].filter((n) => n > 0)).toEqual([2, 4, 5]);
  });
});

describe('after a rename (S3-01)', () => {
  it('reads the renamed level again, keeping the rows of what did not change', async () => {
    let names = ['A', 'B'];
    const asked: string[] = [];
    const store = new TreeStore([pkg('com.a'), pkg('com.b')], (id) => {
      asked.push(id);
      return Promise.resolve(names.map((n) => ({ ...cls(`com/a/${n}`), name: n })));
    });
    store.setExpanded(['pkg:com.a', 'pkg:com.b']);
    store.setExpanded(['pkg:com.a']);
    await new Promise((r) => setTimeout(r, 0));
    const [a, b] = store.visibleChildren('pkg:com.a');
    asked.length = 0;
    names = ['A', 'Token'];
    await store.refresh('Lcom/a/B;', new Set(['Lcom/a/B;']));
    expect(asked).toEqual(['pkg:com.a']);
    const after = store.visibleChildren('pkg:com.a');
    expect(after[0]).toBe(a);
    expect(after[1]).not.toBe(b);
    expect(after[1]?.name).toBe('Token');
    // Nothing new: the same list, and nothing to draw.
    await store.refresh('Lcom/a/B;', new Set(['Lcom/a/B;']));
    expect(store.visibleChildren('pkg:com.a')).toBe(after);
  });
});

describe('TreeStore, rows in parts (S3-08)', () => {
  const many = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => cls(`${prefix}${String(i)}`));

  /** A store whose timers run by hand, and the rows its tree shows at each notice. */
  function parts(children: Record<string, readonly TreeNode[]>) {
    const timers: (() => void)[] = [];
    const store = new TreeStore(
      [pkg('p')],
      (id) => Promise.resolve(children[id] ?? []),
      (fn) => timers.push(fn),
    );
    const rows = () => {
      const count = (nodes: readonly TreeNode[]): number =>
        nodes.reduce((n, node) => n + 1 + count(store.visibleChildren(node.id)), 0);
      return count(store.roots) - 1;
    };
    const seen: number[] = [];
    store.subscribe(() => seen.push(rows()));
    const settle = () => new Promise((r) => setTimeout(r, 0));
    /** Runs what is scheduled until nothing is. */
    const run = async () => {
      await settle();
      while (timers.length > 0) {
        timers.shift()?.();
        await settle();
      }
    };
    /** The most rows that one notice of `seen` added, from `before` on. */
    const largest = (before = 0) =>
      Math.max(...seen.map((n, i) => n - (i === 0 ? before : (seen[i - 1] ?? 0))));
    return { store, timers, seen, rows, settle, run, largest };
  }

  it('shows a large package a part at a time, whole and in order at the end', async () => {
    const all = many('C', 2639);
    const { store, seen, run, largest } = parts({ 'pkg:p': all });
    store.setExpanded(['pkg:p']);
    await run();
    expect(largest()).toBe(ROWS_AT_ONCE);
    expect(seen.at(-1)).toBe(2639);
    expect(store.visibleChildren('pkg:p')).toEqual(all);
    expect(store.filling).toBe(false);
  });

  it('counts the rows of the open packages under the one that opens', async () => {
    const inner = ['a', 'b', 'c'].map((n) => pkg(`p.${n}`));
    const { store, seen, rows, run, largest } = parts({
      'pkg:p': inner,
      ...Object.fromEntries(inner.map((p) => [p.id, many(p.name, 300)])),
    });
    store.setExpanded(['pkg:p', ...inner.map((p) => p.id)]);
    await run();
    expect(rows()).toBe(903);
    store.toggle('pkg:p');
    expect(rows()).toBe(0);
    seen.length = 0;
    store.toggle('pkg:p');
    await run();
    expect(largest()).toBe(ROWS_AT_ONCE);
    expect(rows()).toBe(903);
  });

  it('stops filling what is collapsed', async () => {
    const { store, timers, run } = parts({ 'pkg:p': many('C', 2639) });
    store.setExpanded(['pkg:p']);
    await new Promise((r) => setTimeout(r, 0));
    timers.pop()?.();
    expect(store.filling).toBe(true);
    store.toggle('pkg:p');
    expect(store.filling).toBe(false);
    await run();
    expect(store.visibleChildren('pkg:p')).toEqual([]);
  });

  it('reveals a class once its row is there', async () => {
    const all = many('C', 1000);
    const { store, run } = parts({ 'pkg:p': all });
    let atEnd = -1;
    void store.reveal(['pkg:p']).then(() => {
      atEnd = store.visibleChildren('pkg:p').length;
    });
    await run();
    expect(atEnd).toBe(1000);
  });

  it('does not wait for the rows of another package', async () => {
    const { store, timers, settle } = parts({
      'pkg:p': [pkg('p.a'), pkg('p.b')],
      'pkg:p.a': many('A', 10),
      'pkg:p.b': many('B', 2639),
    });
    store.setExpanded(['pkg:p', 'pkg:p.a', 'pkg:p.b']);
    const filling: boolean[] = [];
    void store.reveal(['pkg:p', 'pkg:p.a']).then(() => filling.push(store.filling));
    await settle();
    for (let i = 0; i < 3; i++) {
      timers.shift()?.();
      await settle();
    }
    expect(filling).toEqual([true]);
  });

  it('gives the same array while a part does not change', async () => {
    const { store, run, settle } = parts({ 'pkg:p': many('C', 1000) });
    store.setExpanded(['pkg:p']);
    await settle();
    const part = store.visibleChildren('pkg:p');
    expect(part).toHaveLength(ROWS_AT_ONCE);
    expect(store.visibleChildren('pkg:p')).toBe(part);
    await run();
    expect(store.visibleChildren('pkg:p')).not.toBe(part);
    expect(store.visibleChildren('pkg:p')).toBe(store.visibleChildren('pkg:p'));
  });

  it('fills again from the start when it comes back to the screen', async () => {
    const { store, seen, rows, run, largest } = parts({ 'pkg:p': many('C', 1000) });
    store.setExpanded(['pkg:p']);
    await run();
    store.hold();
    expect(rows()).toBe(0);
    // Off the screen nothing fills, and a reveal does not wait for it; `filled` does.
    await expect(store.reveal(['pkg:p'])).resolves.toBe(true);
    let filled = false;
    void store.filled().then(() => (filled = true));
    await run();
    expect(rows()).toBe(0);
    expect(filled).toBe(false);
    seen.length = 0;
    store.release();
    await run();
    expect(seen[0]).toBe(ROWS_AT_ONCE);
    expect(largest()).toBe(ROWS_AT_ONCE);
    expect(rows()).toBe(1000);
    expect(filled).toBe(true);
  });

  it('keeps its count when its names are read again', async () => {
    let names = 'Old';
    const timers: (() => void)[] = [];
    const store = new TreeStore(
      [pkg('p')],
      () => Promise.resolve(many('C', 1000).map((c) => ({ ...c, name: `${names}${c.name}` }))),
      (fn) => timers.push(fn),
    );
    const settle = () => new Promise((r) => setTimeout(r, 0));
    store.setExpanded(['pkg:p']);
    await settle();
    expect(store.visibleChildren('pkg:p')).toHaveLength(ROWS_AT_ONCE);
    names = 'New';
    await store.refresh('Lp/C0;', new Set());
    await settle();
    expect(store.visibleChildren('pkg:p')).toHaveLength(ROWS_AT_ONCE);
    expect(store.visibleChildren('pkg:p')[0]?.name).toBe('NewC0');
  });
});

describe('firstRows (S3-08)', () => {
  const f = (node: TreeNode, children: FilterNode[] = []): FilterNode => ({ node, children });
  const a = f(pkg('a'), [f(cls('A1')), f(cls('A2'))]);
  const b = f(pkg('b'), [f(cls('B1')), f(cls('B2'))]);
  const roots = [a, b, f(cls('C'))];
  const count = (nodes: readonly FilterNode[]): number =>
    nodes.reduce((n, node) => n + 1 + count(node.children), 0);

  it('takes the first rows in tree order, and branches that fit as they are', () => {
    const [first, cut, ...rest] = firstRows(roots, 5);
    expect(first).toBe(a);
    expect(rest).toEqual([]);
    expect(cut?.node).toBe(b.node);
    expect(cut?.children).toEqual([b.children[0]]);
    expect(cut?.children[0]).toBe(b.children[0]);
  });

  it('adds one row for each more of room, and ends with the very tree', () => {
    for (let room = 0; room <= 7; room++) expect(count(firstRows(roots, room))).toBe(room);
    expect(firstRows(roots, 7)).toBe(roots);
    expect(firstRows(roots, 100)).toBe(roots);
    expect(firstRows([], 0)).toEqual([]);
  });
});
