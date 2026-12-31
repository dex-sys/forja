import { Search, TriangleAlert, X } from 'lucide-react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import {
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
  TreeLoadMoreItem,
  Virtualizer,
  type Key,
  type PressEvent,
  type Selection,
} from 'react-aria-components';
import { MAX_EXPANDED, type TreeWork } from '@shared/project-file';
import type { FilterNode, TreeNode } from '@shared/protocol';
import { formatCount } from '../../format';
import { overlayOpen } from '../../shortcuts/overlay';
import { keysOf, matches } from '../../shortcuts/shortcuts';
import { strings } from '../../strings';
import { IconButton } from '../../ui/Button';
import { cx, iconProps } from '../../ui/cx';
import { Kbd } from '../../ui/Kbd';
import { hasOdd } from '../../ui/odd-chars';
import { TextField } from '../../ui/TextField';
import { treeClass, TreeRowContent } from '../../ui/TreeRow';
import styles from './ClassTree.module.css';
import { countMarked, filterExpandedKeys, firstMatch, firstRows, pathTo } from './tree-filter';
import { TreeLayout } from './tree-layout';
import { isBranch } from './node-kinds';
import { ROWS_AT_ONCE, TreeStore } from './tree-store';
import { useEngine } from '../../engine/engine-life';
import { useTreeFilter } from './useTreeFilter';

/** Fixed row height of trees and lists (design system §4, `--size-row`). */
const ROW_HEIGHT = 24;
const LAYOUT = { rowHeight: ROW_HEIGHT, loaderHeight: ROW_HEIGHT, padding: 4 };

/** The key that focuses the filter from anywhere but a text field. */
const FILTER_KEY = keysOf('filter').join('');

/**
 * How a class was opened from the tree (S2-01): a click shows it in the preview tab and leaves
 * the focus in the tree; Enter shows it there too, and the focus goes to its code; a double click
 * keeps its tab open.
 */
export type OpenHow = 'click' | 'enter' | 'double';

interface RowActions {
  readonly open: (node: TreeNode, how: OpenHow) => void;
  readonly toggle: (id: string) => void;
}
const RowActionsContext = createContext<RowActions | null>(null);
const StoreContext = createContext<TreeStore | null>(null);

function useRowActions(): RowActions {
  const actions = useContext(RowActionsContext);
  if (!actions) throw new Error('A tree row outside its tree');
  return actions;
}

const labelOf = (node: TreeNode) =>
  node.kind === 'resources'
    ? strings.tree.resources
    : node.name || strings.workbench.defaultPackage;

/** A row's name for screen readers, when it must say more than its text (S2-21). */
function spokenOf(node: TreeNode): { 'aria-label'?: string } {
  const odd = [labelOf(node), node.params, node.type].some((t) => t !== undefined && hasOdd(t));
  return odd ? { 'aria-label': strings.odd.named(labelOf(node)) } : {};
}

/**
 * The parts of a row that depend on its node: a file's type is its icon, not a type after its
 * name; the resources node is named by Forja but not in italics.
 */
function rowProps(node: TreeNode) {
  const file = node.kind === 'file';
  return {
    kind: node.kind,
    label: labelOf(node),
    unnamed: node.name === '' && node.kind !== 'resources',
    fileType: file ? node.type : undefined,
    type: file ? undefined : node.type,
  };
}

/**
 * Enter or a double click: a package, the resources or a folder opens or closes; a class or a
 * file opens in the editor.
 */
function act(actions: RowActions, node: TreeNode) {
  if (isBranch(node)) actions.toggle(node.id);
  else actions.open(node, 'enter');
}

/**
 * What a row does besides its action: a click previews a class (the keyboard's presses, Space
 * and Enter, are left to the tree), and a double click keeps it open.
 */
function rowPresses(actions: RowActions, node: TreeNode) {
  if (isBranch(node)) return {};
  return {
    onPress: (e: PressEvent) => {
      if (e.pointerType !== 'keyboard' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        actions.open(node, 'click');
      }
    },
    onDoubleClick: () => {
      actions.open(node, 'double');
    },
  };
}

// --- Browsing: the whole tree, loaded a level at a time ------------------------------------

function BrowseRow({ id, node }: { readonly id: string; readonly node: TreeNode }) {
  const store = useContext(StoreContext);
  if (!store) throw new Error('A tree row outside its tree');
  const actions = useRowActions();
  // Each row reads only its own children: expanding a node re-renders that row alone.
  const children = useSyncExternalStore(store.subscribe, () => store.visibleChildren(node.id));
  const slow = useSyncExternalStore(store.subscribe, () => store.isSlow(node.id));
  return (
    <TreeItem
      id={id}
      textValue={labelOf(node)}
      {...spokenOf(node)}
      hasChildItems={node.hasChildren}
      className={treeClass.row}
      onAction={() => {
        act(actions, node);
      }}
      {...rowPresses(actions, node)}
    >
      <TreeItemContent>
        {({ level, isExpanded }) => (
          <TreeRowContent
            {...rowProps(node)}
            level={level}
            hasChildren={node.hasChildren}
            count={!isExpanded && node.classes != null ? node.classes : undefined}
            params={node.params}
            synthetic={node.synthetic}
            onToggle={() => {
              actions.toggle(node.id);
            }}
          />
        )}
      </TreeItemContent>
      <Collection items={children}>{renderBrowseRow}</Collection>
      {slow && (
        <TreeLoadMoreItem isLoading className={cx(styles.loading)}>
          {({ level }) => (
            <span className={cx(styles.loadingText)} style={{ '--level': level } as CSSProperties}>
              {strings.tree.loading}
            </span>
          )}
        </TreeLoadMoreItem>
      )}
    </TreeItem>
  );
}

function renderBrowseRow(node: TreeNode) {
  return <BrowseRow id={node.id} node={node} />;
}

// --- Filtering: the engine's pruned tree, opened whole --------------------------------------

function FilterRow({ id, item }: { readonly id: string; readonly item: FilterNode }) {
  const actions = useRowActions();
  const { node, match, children } = item;
  const hasChildren = children.length > 0;
  return (
    <TreeItem
      id={id}
      textValue={labelOf(node)}
      {...spokenOf(node)}
      hasChildItems={hasChildren}
      className={treeClass.row}
      onAction={() => {
        act(actions, node);
      }}
      {...rowPresses(actions, node)}
    >
      <TreeItemContent>
        {({ level }) => (
          <TreeRowContent
            {...rowProps(node)}
            level={level}
            hasChildren={hasChildren}
            // A qualified query can match only the package part: nothing to mark in the name.
            match={match && match.end > match.start ? [match.start, match.end] : undefined}
            onToggle={() => {
              actions.toggle(node.id);
            }}
          />
        )}
      </TreeItemContent>
      <Collection items={children}>{renderFilterRow}</Collection>
    </TreeItem>
  );
}

function renderFilterRow(item: FilterNode) {
  return <FilterRow id={item.node.id} item={item} />;
}

/** A row of the tree's items (its empty state is a `row` too, one that cannot take the focus). */
const ITEM_ROW = '[role=row][data-key]';

/**
 * Focuses the tree once it shows the row expected to take the focus (or any row, or its empty
 * state). A tree just mounted fills its rows a frame later: focused empty, it would keep the
 * focus on its container. The expected row is focused itself; if it is not drawn, see
 * focusInstead. With `waitForRow` (after a reveal), it waits a few frames for the expected row;
 * without, a tree that shows rows is focused at once, so there is no wait during which the user
 * could move on. With `onlyIfLost`, it gives up as soon as the focus is somewhere else (the user
 * moved it). `isSelectedShown` says whether an id is the tree's selection and has a row in it,
 * drawn or not. While the tree is filling (`isFilling`, S3-08) the row may be still to come: that
 * wait is not counted, and ends if the user moves the focus or picks another row (`picks` counts
 * those). Returns the cancel.
 */
function focusWhenReady(
  treeRef: RefObject<HTMLDivElement | null>,
  id: string | null,
  isSelectedShown: (id: string) => boolean,
  isFilling: () => boolean,
  picks: RefObject<number>,
  { onlyIfLost = false, waitForRow = true } = {},
): () => void {
  let frame = 0;
  let tries = 0;
  const from = document.activeElement;
  const picksBefore = picks.current;
  let waited = false;
  const attempt = () => {
    const tree = treeRef.current;
    if (!tree) return;
    const now = document.activeElement;
    const elsewhere = now !== null && now !== document.body && !tree.contains(now);
    if (elsewhere && (onlyIfLost || (waited && now !== from))) return;
    if (waited && picks.current !== picksBefore) return;
    const row = id ? tree.querySelector<HTMLElement>(`${ITEM_ROW}[data-key="${CSS.escape(id)}"]`) : null;
    const ready = tree.querySelector('[role=row]') !== null;
    if (row) row.focus();
    // Not the tree itself: React Aria would select the row it picks, and nobody chose one (#198).
    else if (!id && ready) focusInstead(tree, false);
    else if (id && waitForRow && isFilling()) {
      waited = true;
      frame = requestAnimationFrame(attempt);
    }
    // A selected row far down is not in the DOM even once the tree is ready: give up waiting.
    else if ((!waitForRow && ready) || ++tries > 10) {
      focusInstead(tree, id !== null && isSelectedShown(id));
    }
    else frame = requestAnimationFrame(attempt);
  };
  attempt();
  return () => {
    cancelAnimationFrame(frame);
  };
}

/**
 * The expected row is not drawn. The tree's focused row takes the focus, the one Tab lands on
 * (its Virtualizer keeps it drawn). A tree without one, focused itself, lets React Aria pick a
 * row and select it: the selection, drawn and scrolled to, if it is in the tree (`toSelection`);
 * else the first or the last row, since coming from the code, after the tree, reads as Shift+Tab.
 * So without the selection to go to, the first row drawn takes the focus, and the selection does
 * not change. An empty tree takes it itself.
 */
function focusInstead(tree: HTMLElement, toSelection: boolean) {
  const focused = tree.querySelector<HTMLElement>(`${ITEM_ROW}[tabindex="0"]`);
  const first = tree.querySelector<HTMLElement>(ITEM_ROW);
  if (focused) focused.focus();
  else if (toSelection || !first) tree.focus();
  else first.focus();
}

/** The row of `id` in the browse tree, counting from 0; -1 if it has none. */
function rowIndex(store: TreeStore, id: string): number {
  let index = 0;
  const walk = (nodes: readonly TreeNode[]): boolean => {
    for (const node of nodes) {
      if (node.id === id) return true;
      index++;
      if (walk(store.visibleChildren(node.id))) return true;
    }
    return false;
  };
  return walk(store.roots) ? index : -1;
}

function scrollToRow(tree: HTMLElement, index: number) {
  const top = LAYOUT.padding + index * ROW_HEIGHT;
  if (top < tree.scrollTop || top + ROW_HEIGHT > tree.scrollTop + tree.clientHeight) {
    tree.scrollTop = Math.max(0, top - (tree.clientHeight - ROW_HEIGHT) / 2);
  }
}

/** The node of `id` in the filtered tree. */
function filteredNode(roots: readonly FilterNode[], id: string): TreeNode | null {
  for (const { node, children } of roots) {
    const found = node.id === id ? node : filteredNode(children, id);
    if (found) return found;
  }
  return null;
}

/** The row of `id` in the filtered tree as it opens, whole; -1 if it has none. */
function filteredRowIndex(roots: readonly FilterNode[], id: string): number {
  let index = 0;
  const walk = (nodes: readonly FilterNode[]): boolean =>
    nodes.some((n) => {
      if (n.node.id === id) return true;
      index++;
      return walk(n.children);
    });
  return walk(roots) ? index : -1;
}

/** Whether `id` has a row in a tree: each of its ancestors expanded, so drawn or scrolled to. */
function hasRow<N>(
  roots: readonly N[],
  idOf: (node: N) => string,
  childrenOf: (node: N) => readonly N[],
  expanded: ReadonlySet<string>,
  id: string,
): boolean {
  const stack = [...roots];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    const nodeId = idOf(node);
    if (nodeId === id) return true;
    if (expanded.has(nodeId)) stack.push(...childrenOf(node));
  }
  return false;
}

// --- The panel ------------------------------------------------------------------------------

export interface ClassTreeProps {
  readonly roots: readonly TreeNode[];
  /** A class was opened: clicked, Enter, or double-clicked (S2-01). */
  readonly onOpen: (node: TreeNode, how: OpenHow) => void;
  readonly ref?: Ref<ClassTreeHandle>;
  /** The tree of the project's saved work (S3-03), once it is read; `session` tells them apart. */
  readonly saved?: SavedTree | undefined;
  /** What the project keeps of the tree may have changed. */
  readonly onWork?: () => void;
  /** F2 on a class's row (S3-01): the node, its name, where it is and how to come back. */
  readonly onRename?: (node: TreeNode, row: HTMLElement) => void;
}

export interface SavedTree {
  readonly session: number;
  readonly tree: TreeWork | undefined;
}

export interface ClassTreeHandle {
  /**
   * Focuses the selected row: the class opened last, unless the user picked another since. A
   * tree with no selection (remounted, the project opened again) focuses `classId`, if given.
   * A row in the tree but not drawn: the tree's focused row takes the focus, else the selection,
   * scrolled to. One that is not in the tree, its package folded: the tree opens down to it and it
   * takes the focus, unless the user has moved it meanwhile. If it cannot, the first row drawn.
   */
  focus(classId?: string | null): void;
  /** The filter, its text selected: what "/" does. */
  focusFilter(): void;
  /**
   * Selects the class the code shows and opens the tree down to it, scrolled into view, without
   * taking the focus (S2-03, decision of the PO: the tree follows the navigation).
   */
  show(classId: string): void;
  /** What the project keeps of the tree (S3-03); nothing before the saved one is taken. */
  work(): TreeWork | undefined;
  /** `node` was renamed, and the classes `changed` have other code (S3-01). */
  refresh(node: string, changed: ReadonlySet<string>): void;
}

/**
 * The package and class tree with its filter (S1-09). Virtualized; browsing loads a level at a
 * time and filtering asks the engine, which searches the whole APK.
 */
export function ClassTree({ roots, onOpen, ref, saved, onWork, onRename }: ClassTreeProps) {
  const [store] = useState(() => new TreeStore(roots, (id) => window.forja.tree.children(id)));

  // Row actions are a context value: a new object on every render would re-render every row,
  // which is what the store's per-row subscriptions avoid. `open` always calls the latest onOpen.
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });
  const open = useCallback((node: TreeNode, how: OpenHow) => {
    onOpenRef.current(node, how);
  }, []);
  const browseActions = useMemo<RowActions>(
    () => ({
      open,
      toggle: (id) => {
        store.toggle(id);
      },
    }),
    [open, store],
  );
  const { life } = useEngine();
  useEffect(() => {
    if (life > 0) store.engineBack();
  }, [life, store]);
  const expanded = useSyncExternalStore(store.subscribe, () => store.expanded);
  const failure = useSyncExternalStore(store.subscribe, () => store.failure);

  const [query, setQuery] = useState('');
  const [renames, setRenames] = useState(0);
  const filter = useTreeFilter(query, renames);
  const answer = filter.answer;
  const filtered = filter.active && answer?.result ? answer.result : null;

  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  });
  // The rows the user has picked: what was asked before, and had to wait for its row, gives up.
  const picks = useRef(0);
  const pick = useCallback((id: string | null) => {
    if (id !== selectedRef.current) picks.current++;
    setSelected(id);
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);

  // Whether an id is the selection and has a row in the tree shown, drawn or not (see
  // focusInstead). The filtered tree answers for itself: it keeps which of its branches are open.
  const filteredTree = useRef<FilteredRows | null>(null);
  const isFilling = useCallback(() => filteredTree.current?.filling ?? store.filling, [store]);
  const isSelectedShown = useCallback(
    (id: string) =>
      id === selectedRef.current &&
      (filteredTree.current?.hasRow(id) ??
        hasRow(
          store.roots,
          (node) => node.id,
          (node) => store.visibleChildren(node.id),
          store.expanded,
          id,
        )),
    [store],
  );

  // Focus moves to the tree after the render that shows it (and after a reveal finishes). Each
  // request names the row expected to take the focus (the selected one), if any, and whether to
  // wait for it to be drawn (see focusWhenReady).
  const [focusRequest, setFocusRequest] = useState<{
    readonly id: string | null;
    readonly waitForRow?: boolean;
  } | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    const { id, waitForRow } = focusRequest;
    return focusWhenReady(treeRef, id, isSelectedShown, isFilling, picks, { waitForRow });
  }, [focusRequest, isSelectedShown, isFilling]);
  const focusTree = (id: string | null) => {
    setFocusRequest({ id });
  };

  // A filter answer replaces the tree, and the browse tree and the filtered one take turns: the
  // focus must follow the tree, not fall to <body> with the one removed under it.
  const focusInTree = useRef(false);
  // The latest show() wins: one still loading the levels of an earlier class gives up.
  const showCount = useRef(0);
  const [scrollTo, setScrollTo] = useState<{ readonly id: string; readonly picks: number } | null>(null);
  // The saved work arrived (S3-03): its selection and filter at once, its expansion after.
  const [taken, setTaken] = useState<SavedTree & { readonly replaces: boolean }>();
  if (saved && saved.session !== taken?.session) {
    // A later one (the file was read again) takes the place of all there was, even with nothing.
    const replaces = taken !== undefined;
    setTaken({ ...saved, replaces });
    if (replaces || saved.tree?.selected !== undefined) setSelected(saved.tree?.selected ?? null);
    if (replaces || saved.tree?.filter !== undefined) setQuery(saved.tree?.filter ?? '');
  }
  // Whether the project has a tree to keep: not until there is something to say of it.
  const keeps = useRef(false);
  const [restored, setRestored] = useState<SavedTree>();
  useEffect(() => {
    if (!taken) return;
    keeps.current = taken.tree !== undefined;
    void store.restore(taken.tree?.expanded ?? [], taken.replaces).then(() => {
      setRestored(taken);
    });
  }, [taken, store]);
  // The selected row comes into sight once, unless the user has picked another meanwhile.
  const toScroll = useRef<SavedTree>(undefined);
  useEffect(() => {
    const id = restored?.tree?.selected;
    if (id !== undefined && selectedRef.current === id) setScrollTo({ id, picks: picks.current });
  }, [restored]);
  useEffect(() => {
    onWork?.();
  }, [expanded, selected, query, onWork]);
  // With a saved filter, the selected row is in the filtered tree, which is open whole.
  useEffect(() => {
    const wanted = taken?.tree;
    if (!filtered || !wanted?.selected || toScroll.current === taken) return;
    toScroll.current = taken;
    if (answer?.query !== wanted.filter?.trim()) return;
    const id = wanted.selected;
    const scroll = () => {
      // Its row may be still to come.
      if (isFilling()) {
        frame = requestAnimationFrame(scroll);
        return;
      }
      const tree = treeRef.current;
      const index = filteredRowIndex(filtered.roots, id);
      if (tree && index >= 0) scrollToRow(tree, index);
    };
    let frame = requestAnimationFrame(scroll);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [taken, filtered, answer, isFilling]);

  useImperativeHandle(
    ref,
    () => ({
      work: () => {
        if (!taken) return undefined;
        const ids = store.expandedToKeep(MAX_EXPANDED);
        const tree = {
          expanded: ids,
          ...(selected !== null && { selected }),
          ...(query !== '' && { filter: query }),
        };
        keeps.current ||= ids.length > 0 || selected !== null || query !== '';
        return keeps.current ? tree : undefined;
      },
      focus: (classId) => {
        const id = selectedRef.current ?? classId ?? null;
        const atOnce = () => {
          setFocusRequest({ id, waitForRow: false });
        };
        if (id === null || filteredTree.current || rowIndex(store, id) >= 0) {
          atOnce();
          return;
        }
        // Its package is folded, or was never opened: the tree opens down to it first (#69), and
        // the focus goes there if the user has not moved it meanwhile.
        const before = document.activeElement;
        const count = ++showCount.current;
        void store.pathTo(id).then(async (found) => {
          const shown = found !== null && (await store.reveal(found.expand));
          // On <body> it was not moved: what had it, as the last tab, has gone (#198).
          const now = document.activeElement;
          const moved = now !== before && now !== null && now !== document.body;
          if (count !== showCount.current || moved) return;
          if (!shown) {
            atOnce();
            return;
          }
          setSelected(found.row);
          setScrollTo({ id: found.row, picks: picks.current });
          setFocusRequest({ id: found.row });
        });
      },
      focusFilter: () => {
        focusField(inputRef.current);
      },
      refresh: (node, changed) => {
        setRenames((n) => n + 1);
        const row = () =>
          treeRef.current?.querySelector<HTMLElement>(`${ITEM_ROW}[data-key="${CSS.escape(node)}"]`);
        const had = row();
        const focused = had !== null && had !== undefined && had === document.activeElement;
        void store.refresh(node, changed).then(() => {
          // A renamed class moves among its siblings: in sight again, if the user is still on it.
          if (focused && document.activeElement === row()) setScrollTo({ id: node, picks: picks.current });
        });
      },
      show: (classId) => {
        const count = ++showCount.current;
        const before = picks.current;
        void store.pathTo(classId).then(async (found) => {
          if (!found || count !== showCount.current) return;
          if (!(await store.reveal(found.expand)) || count !== showCount.current) return;
          if (picks.current !== before) return;
          setSelected(found.row);
          setScrollTo({ id: found.row, picks: picks.current });
        });
      },
    }),
    [store, taken, selected, query],
  );
  // The row shown, scrolled to the middle if it is out of sight. Its place is known without
  // drawing it: rows are ROW_HEIGHT tall, after the layout's padding.
  useEffect(() => {
    if (!scrollTo || filtered) return;
    let frame = 0;
    let live = true;
    // The rows above it, filling, would move it.
    void store.filled().then(() => {
      if (!live || scrollTo.picks !== picks.current) return;
      frame = requestAnimationFrame(() => {
        const tree = treeRef.current;
        const index = rowIndex(store, scrollTo.id);
        if (tree && index >= 0) scrollToRow(tree, index);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [scrollTo, filtered, store]);
  const shownTree = filtered && answer ? `filtered ${String(answer.version)}` : 'browse';
  // Out of the screen, the whole tree is to fill again: else all its rows would mount at once.
  const browsing = shownTree === 'browse';
  useLayoutEffect(() => {
    if (browsing) return;
    store.hold();
    return () => {
      store.release();
    };
  }, [browsing, store]);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!focusInTree.current || (active !== null && active !== document.body)) return;
    return focusWhenReady(treeRef, selectedRef.current, isSelectedShown, isFilling, picks, {
      onlyIfLost: true,
    });
  }, [shownTree, isSelectedShown, isFilling]);

  // Esc reveals the pick in the whole tree, one engine call per level, then focuses it. Typing
  // in the filter meanwhile, or moving the focus elsewhere, cancels that focus.
  const leaveCount = useRef(0);

  useFilterKey(inputRef);

  /** Back to the whole tree, opened down to the class picked in the filtered one. */
  const leaveFilter = (thenFocusTree: boolean) => {
    const path = selected && answer?.result ? pathTo(answer.result.roots, selected) : null;
    const leave = ++leaveCount.current;
    const focusBefore = document.activeElement;
    const picksBefore = picks.current;
    setQuery('');
    const rows = path && path.length > 0 ? store.reveal(path) : Promise.resolve(true);
    if (selected !== null) {
      // The whole tree comes back a part at a time: its row may be in the last one.
      void rows.then(() => store.filled()).then(() => {
        if (!thenFocusTree || leave !== leaveCount.current || picks.current !== picksBefore) return;
        const now = document.activeElement;
        const waiting =
          now === focusBefore ||
          now === null ||
          now === document.body ||
          treeRef.current?.contains(now) === true;
        if (waiting) focusTree(selected);
      });
    } else if (thenFocusTree) {
      focusTree(selected);
    }
  };

  const onFieldKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query) leaveFilter(true);
      else focusTree(selected);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      let target = selected;
      if (filtered) {
        // Into the results: the class picked before, if it is still there, or the first match.
        const keep = selected && pathTo(filtered.roots, selected) !== null;
        const first = firstMatch(filtered.roots);
        if (!keep && first) target = first.node.id;
        pick(target);
      }
      focusTree(target);
    }
  };

  const onTreeKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // A held Esc: only the first one leaves the filter (the repeats may come from the code).
    if (e.key === 'Escape' && filter.active && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      leaveFilter(true);
      return;
    }
    if (onRename && matches(e.nativeEvent, 'renameInTree')) {
      const row = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>('[role="row"]') : null;
      const id = row?.getAttribute('data-key');
      if (row && id) {
        e.preventDefault();
        e.stopPropagation();
        const node = filtered ? filteredNode(filtered.roots, id) : store.node(id);
        if (node) onRename(node, row);
        return;
      }
    }
    // WAI-ARIA tree: → on an open node moves to its first child, which is the next row.
    if (e.key !== 'ArrowRight' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const row = e.target instanceof HTMLElement ? e.target.closest('[role="row"]') : null;
    if (row?.getAttribute('aria-expanded') !== 'true') return;
    e.preventDefault();
    e.stopPropagation();
    // Children still loading: the next row is a sibling, not the first child. Stay put.
    const id = row.getAttribute('data-key');
    const loaded = filtered !== null || (id !== null && store.visibleChildren(id).length > 0);
    if (!loaded) return;
    row.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }),
    );
  };


  return (
    <div className={cx(styles.panel)} data-area="tree">
      <div className={cx(styles.top)}>
        <TextField
          label={strings.tree.filterLabel}
          hideLabel
          placeholder={strings.tree.filterPlaceholder}
          value={query}
          onChange={(value) => {
            leaveCount.current++;
            setFocusRequest(null);
            if (value.trim() === '' && query.trim() !== '') leaveFilter(false);
            else setQuery(value);
          }}
          onKeyDown={onFieldKeyDown}
          inputRef={inputRef}
          icon={<Search {...iconProps} />}
          trailing={query === '' && <Kbd>{FILTER_KEY}</Kbd>}
          aria-keyshortcuts={FILTER_KEY}
          autoComplete="off"
          spellCheck="false"
        />
        <FilterStatus filter={filter} />
      </div>
      {failure && (
        <div className={cx(styles.alert)} role="alert">
          <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
          <p className={cx(styles.alertText)}>{strings.tree.loadFailed(failure.message)}</p>
          <IconButton
            label={strings.failure.dismiss}
            onPress={() => {
              store.dismissFailure();
              focusTree(selected);
            }}
          >
            <X {...iconProps} />
          </IconButton>
        </div>
      )}
      {/* Capture: these keys must be seen before React Aria's own handling. */}
      <div
        className={cx(styles.body)}
        onKeyDownCapture={onTreeKeyDown}
        onFocus={() => {
          focusInTree.current = true;
        }}
        onBlur={(e) => {
          // A focused row removed with its tree takes no part: the focus was still in the tree.
          if (e.target.isConnected) focusInTree.current = e.currentTarget.contains(e.relatedTarget);
        }}
      >
        {filtered && answer ? (
          <FilteredTree
            key={answer.version}
            treeRef={treeRef}
            rowsRef={filteredTree}
            roots={filtered.roots}
            query={answer.query}
            selected={selected}
            onSelect={pick}
            onOpen={open}
          />
        ) : (
          <BrowseTree treeRef={treeRef} store={store} actions={browseActions} selected={selected} onSelect={pick} />
        )}
      </div>
    </div>
  );
}

/**
 * The whole tree. On its own, as the filtered one (#241): React Aria draws every row on screen
 * again each time that its tree is rendered, whatever for, and the panel is rendered for much more.
 */
const BrowseTree = memo(function BrowseTree({
  treeRef,
  store,
  actions,
  selected,
  onSelect,
}: {
  readonly treeRef: Ref<HTMLDivElement>;
  readonly store: TreeStore;
  readonly actions: RowActions;
  readonly selected: string | null;
  readonly onSelect: (id: string | null) => void;
}) {
  const expanded = useSyncExternalStore(store.subscribe, () => store.expanded);
  return (
    <StoreContext.Provider value={store}>
      <RowActionsContext.Provider value={actions}>
        <Virtualizer layout={TreeLayout} layoutOptions={LAYOUT}>
          <Tree
            ref={treeRef}
            aria-label={strings.tree.label}
            className={cx(treeClass.tree, styles.tree)}
            items={store.roots}
            selectionMode="single"
            selectionBehavior="replace"
            escapeKeyBehavior="none"
            selectedKeys={selected ? [selected] : []}
            onSelectionChange={(keys) => {
              onSelect(onlyKey(keys));
            }}
            expandedKeys={expanded}
            onExpandedChange={(keys) => {
              store.setExpanded(stringKeys(keys));
            }}
          >
            {renderBrowseRow}
          </Tree>
        </Virtualizer>
      </RowActionsContext.Provider>
    </StoreContext.Provider>
  );
});

/** What the panel asks the filtered tree while it is shown. */
interface FilteredRows {
  /** Whether a class has a row in it already, its branches open; drawn or not. */
  readonly hasRow: (id: string) => boolean;
  /** Whether rows are still to come. */
  readonly filling: boolean;
}

const FilteredTree = memo(function FilteredTree({
  treeRef,
  rowsRef,
  roots,
  query,
  selected,
  onSelect,
  onOpen,
}: {
  readonly treeRef: Ref<HTMLDivElement>;
  /** Set while this tree is shown. */
  readonly rowsRef: RefObject<FilteredRows | null>;
  readonly roots: readonly FilterNode[];
  readonly query: string;
  readonly selected: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly onOpen: (node: TreeNode, how: OpenHow) => void;
}) {
  // Opened whole; the user may still close branches.
  const [expanded, setExpanded] = useState(() => filterExpandedKeys(roots));
  // Its rows come a part at a time (S3-08), as in the whole tree.
  const [room, setRoom] = useState(ROWS_AT_ONCE);
  const shown = useMemo(() => firstRows(roots, room), [roots, room]);
  const filling = shown !== roots;
  useEffect(() => {
    if (!filling) return;
    const timer = setTimeout(() => {
      setRoom(room + ROWS_AT_ONCE);
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [filling, room]);
  useLayoutEffect(() => {
    rowsRef.current = {
      hasRow: (id) =>
        hasRow(
          shown,
          (node) => node.node.id,
          (node) => node.children,
          expanded,
          id,
        ),
      filling,
    };
    return () => {
      rowsRef.current = null;
    };
  }, [rowsRef, shown, expanded, filling]);
  const actions = useMemo<RowActions>(
    () => ({
      open: onOpen,
      toggle: (id) => {
        setExpanded((keys) => {
          const next = new Set(keys);
          if (!next.delete(id)) next.add(id);
          return next;
        });
      },
    }),
    [onOpen],
  );
  return (
    <RowActionsContext.Provider value={actions}>
      <Virtualizer layout={TreeLayout} layoutOptions={LAYOUT}>
        <Tree
          ref={treeRef}
          aria-label={strings.tree.filteredLabel(query)}
          className={cx(treeClass.tree, styles.tree)}
          items={shown}
          selectionMode="single"
          selectionBehavior="replace"
          escapeKeyBehavior="none"
          selectedKeys={selected ? [selected] : []}
          onSelectionChange={(keys) => {
            onSelect(onlyKey(keys));
          }}
          expandedKeys={expanded}
          onExpandedChange={(keys) => {
            setExpanded(new Set(stringKeys(keys)));
          }}
          renderEmptyState={() => (
            <div className={cx(styles.empty)}>
              <p className={cx(styles.emptyTitle)}>{strings.tree.noMatches(query)}</p>
              <p className={cx(styles.emptyHint)}>
                {strings.tree.noMatchesHint}{' '}
                <span className="ident">{strings.tree.noMatchesExample}</span>.
              </p>
            </div>
          )}
        >
          {renderFilterRow}
        </Tree>
      </Virtualizer>
    </RowActionsContext.Provider>
  );
});

/** How many classes match, read out as the filter changes. */
function FilterStatus({ filter }: { readonly filter: ReturnType<typeof useTreeFilter> }) {
  const answer = filter.active ? filter.answer : null;
  let text = '';
  if (answer?.error) text = strings.tree.filterFailed(answer.error);
  else if (answer?.result && answer.result.matches > 0) {
    const { matches, truncated } = answer.result;
    text = truncated
      ? strings.tree.truncated(formatCount(countMarked(answer.result.roots)), formatCount(matches))
      : strings.tree.matches(matches, formatCount(matches));
  }
  return (
    <p
      className={cx(
        styles.status,
        filter.active && styles.statusActive,
        answer?.error && styles.statusError,
      )}
      aria-live="polite"
    >
      {text}
      {/* The tree says it on screen (#198). */}
      {answer?.result?.matches === 0 && (
        <span className="visually-hidden">{strings.tree.noMatches(answer.query)}</span>
      )}
    </p>
  );
}

/** The "/" key focuses the filter, unless the user is typing in a field. */
function focusField(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

function useFilterKey(inputRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== FILTER_KEY || e.ctrlKey || e.altKey || e.metaKey || overlayOpen()) return;
      // The real target: the code view lives in a shadow root, which hides its fields. The code
      // itself is editable for its caret but read only, so "/" there goes to the filter too.
      const t = e.composedPath()[0] ?? e.target;
      const typing =
        t instanceof HTMLElement &&
        (t.closest('input, textarea') !== null ||
          (t.isContentEditable && t.getAttribute('aria-readonly') !== 'true'));
      // A pane with a filter of its own takes "/" for it (S2-11).
      if (typing || (t instanceof HTMLElement && t.closest('[data-own-filter]'))) return;
      e.preventDefault();
      e.stopPropagation();
      focusField(inputRef.current);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, [inputRef]);
}

function onlyKey(keys: Selection): string | null {
  if (keys === 'all') return null;
  const [first] = keys;
  return first === undefined ? null : String(first);
}

function stringKeys(keys: Iterable<Key>): string[] {
  return [...keys].map(String);
}
