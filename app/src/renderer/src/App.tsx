import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { TabPanel } from 'react-aria-components';
import type { TracePlaceResult, UsagePlace } from '@shared/protocol';
import { ENGINE_STOPPED, projectKeyOf } from '@shared/project';
import { AboutDialog, type AboutDialogHandle } from './about/AboutDialog';
import { SettingsDialog, type SettingsDialogHandle } from './settings/SettingsDialog';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import {
  isIn,
  placesOf,
  renameTargetOf,
  staleSpot,
  symbolIdOf,
  viewOfTarget,
  type CodeTarget,
  type TraceSymbol,
  type ClassSymbol,
} from './code/code-model';
import { NOT_STALE, type Stale } from './code/useClassCode';
import { renameKindOf } from './rename/original';
import { errorText, refusedText, RenameBox, type RenameBoxHandle } from './rename/RenameBox';
import { classesNamed, renamed, retitled } from './code/tabs';
import type { RenameStep } from './project/edits';
import type { RenameAnswer } from '@shared/project';
import type { ClassCodeResult } from '@shared/protocol';
import { plainText } from './ui/odd-chars';
import type { Renamed } from './marks/store';
import { classNodeOf, memberVisit } from './code/visits';
import { ClassTabs, frontPanel } from './code/ClassTabs';
import { CodePane, type CodePaneHandle } from './code/CodePane';
import {
  canGoBack,
  canGoForward,
  emptyHistory,
  renamedVisits,
  retitledVisits,
  step,
  visit,
  type History,
  type Visit,
} from './code/history';
import { GoToSymbol, type GoToSymbolHandle } from './code/GoToSymbol';
import { definitionOfHit } from './code/symbol-search';
import {
  activeTab,
  closeOtherTabs,
  closeTab,
  codeTabOf,
  fixTab,
  isCodeNode,
  learn,
  leaveTab,
  moveTab,
  noTabs,
  openTab,
  switchView,
  type GraphNode,
  type OpenTab,
  type TabNode,
  type TabSet,
} from './code/tabs';
import { firstUse, lostLocal, type UsagesRequest } from './code/usages';
import { UsagesPanel } from './code/UsagesPanel';
import { formatCount } from './format';
import { isResourceId } from './project/tree/node-kinds';
import { CallsPane, type CallsPaneHandle } from './graph/CallsPane';
import { CallsStore } from './graph/calls-store';
import { EgoPane, type EgoPaneHandle } from './graph/EgoPane';
import { EgoStore } from './graph/ego-store';
import { callsInWorker, drawInWorker, egoInWorker, flowInWorker } from './graph/draw-client';
import type { FlowTarget } from './code/code-editor';
import { FlowPane, type FlowPaneHandle } from './graph/FlowPane';
import type { FlowText } from './graph/flow-model';
import { FlowStore } from './graph/flow-store';
import { TracePane, type TracePaneHandle } from './graph/TracePane';
import { TraceStore } from './graph/trace-store';
import { DropZone } from './project/DropZone';
import { FailureNotice } from './project/FailureNotice';
import { Opening } from './project/Opening';
import { ClassTree, type ClassTreeHandle } from './project/tree/ClassTree';
import {
  useActionShortcuts,
  useOpenShortcut,
  useTabKeys,
  useWindowKeys,
  type AppActions,
  type TabKey,
} from './project/useAppShortcuts';
import { useProjectState, useRecentFiles } from './project/useProjectState';
import { EngineContext, engineStopped } from './engine/engine-life';
import { RecoveryBanner } from './engine/RecoveryBanner';
import { ProjectNotice } from './project/ProjectNotice';
import { useWorkSync } from './project/useWorkSync';
import { restore } from './project/work';
import { SearchPane, type SearchFocus } from './search/SearchPane';
import { SearchStore } from './search/store';
import {
  CLOSED_SEARCH,
  isSearchInFront,
  neighbourInBar,
  SEARCH_TAB,
  type SearchTab,
} from './search/tab-order';
import { overlayOpen } from './shortcuts/overlay';
import { matches } from './shortcuts/shortcuts';
import { ShortcutsSheet, type ShortcutsSheetHandle } from './shortcuts/ShortcutsSheet';
import { useAreaKeys } from './shortcuts/useAreaKeys';
import { AppHeader } from './shell/AppHeader';
import { Shell } from './shell/Shell';
import { cx } from './ui/cx';
import { deepActiveElement } from './ui/focus';
import { useFocusBack } from './ui/useFocusBack';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { MenuBar, type MenuBarState } from './menu/MenuBar';
import { CommandPalette, type CommandPaletteHandle } from './menu/CommandPalette';
import { MarksPanel, type MarksSide } from './marks/MarksPanel';
import { listMarks, stepFrom, type BookmarkCursor, type Mark } from './marks/list';
import { MarksStore, type MarksWork } from './marks/store';
import { nextRequest } from './marks/useMarkPlaces';
import type { NodeDescription } from '@shared/protocol';
import { PanelSplitter } from './ui/PanelSplitter';
import { FridaPane } from './frida/FridaPane';
import { FridaStore } from './frida/frida-store';
import { HookDialog } from './frida/HookDialog';
import { ScriptsStore } from './frida/scripts-store';
import { SessionSaid } from './frida/SessionBar';
import { takesHook, whyRefused, type MadeHook } from './frida/scripts-view';
import { onSaveDrafts } from './marks/drafts';
import { SummaryPane } from './summary/SummaryPane';
import { SummaryStore } from './summary/summary-store';
import { StringsPane, type StringsPaneHandle } from './table/StringsPane';
import { HermesStore } from './table/hermes-store';
import { bundlePath, ReactNativeNotice } from './project/ReactNativeNotice';
import { resourceName } from './table/table-model';
import { TableStore } from './table/table-store';
import type { StringRow } from '@shared/protocol';
import { Welcome } from './welcome/Welcome';

const USAGES_PANEL_ID = 'forja-usages';
/** The splitter over the panel, in pixels. */
const SPLITTER = 1;
/** Height of the usages panel (S2-04), for this session. */
const USAGES_HEIGHT = { initial: 240, min: 96, max: 640 };

/**
 * Alt+← and Alt+→, and the mouse's back and forward buttons (S2-03). Caught on the way down, before
 * the editor, whose own Alt+arrows move by syntax: here they go through the history.
 */
function useHistoryKeys(travel: { readonly current: ((by: -1 | 1) => void) | null }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const by = matches(e, 'back') ? -1 : matches(e, 'forward') ? 1 : 0;
      if (by === 0 || !travel.current || overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      travel.current(by);
    };
    // Buttons 4 and 5 are 3 and 4 in the DOM. Their press does nothing else here.
    const onMouse = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (e.type === 'mouseup' && !overlayOpen()) travel.current?.(e.button === 3 ? -1 : 1);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    window.addEventListener('mouseup', onMouse, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      window.removeEventListener('mouseup', onMouse, true);
    };
  }, [travel]);
}


const noStore = () => () => undefined;

/** What was said of the bookmarks, while they stay as they were; alone to follow their changes. */
function BookmarkSaid({
  store,
  said,
}: {
  readonly store: MarksStore | undefined;
  readonly said: { readonly text: string; readonly of: object } | null;
}) {
  // Of the renames too (S3-01): anything done, undone or redone takes it away.
  const edits = useSyncExternalStore(store?.subscribe ?? noStore, () => store?.snapshot().edits);
  return said !== null && said.of === edits ? said.text : null;
}

/** A notice over the work: dismissed with the keyboard, the focus goes back where it was. */
function NoticeRow({ children }: { readonly children: ReactNode }) {
  return (
    <div ref={useFocusBack()} className={styles.notice}>
      {children}
    </div>
  );
}

/** A search over the app's own calls, for one project (S2-07). */
function newSearchStore(): SearchStore {
  return new SearchStore({
    searchStart: (query) => window.forja.code.searchStart(query),
    searchNames: (search) => window.forja.code.searchNames(search),
    searchText: (...args) => window.forja.code.searchText(...args),
    searchStop: () => window.forja.code.searchStop(),
  });
}

/** What the window does about a rename, as of its latest render. */
interface RenameHandlers {
  readonly renamed: (done: Renamed) => void;
  readonly failed: (step: RenameStep, why: RenameAnswer | { readonly error: unknown }) => void;
  /** A note or a bookmark did not get to the project. */
  readonly unsaved: () => void;
}

/** A store outlives the render it was made in: it calls through here. */
class RenameRelay implements RenameHandlers {
  #now: RenameHandlers | null = null;
  set(now: RenameHandlers | null) {
    this.#now = now;
  }
  readonly renamed = (done: Renamed) => {
    this.#now?.renamed(done);
  };
  readonly unsaved = () => {
    this.#now?.unsaved();
  };
  readonly failed = (step: RenameStep, why: RenameAnswer | { readonly error: unknown }) => {
    this.#now?.failed(step, why);
  };
}

/** The notes and bookmarks of one project (S3-05, S3-04): each change goes to main at once. */
function newMarks(
  session: number,
  work: MarksWork,
  on: RenameHandlers,
): MarksStore {
  return new MarksStore(work, {
    rename: (node, name) => window.forja.project.rename(session, node, name),
    cancelRename: () => {
      void window.forja.project.cancelRename(session);
    },
    onRenamed: on.renamed,
    onRenameFailed: on.failed,
    send: (change) => {
      window.forja.project.marksChanged(session, change).catch(on.unsaved);
    },
    describe: (ids) => window.forja.notes.describe(nextRequest(), ids),
  });
}

/** The Frida scripts of one project (S5-05), read again as the window comes to the front. */
function newScripts(session: number, before: ScriptsStore | undefined): ScriptsStore {
  const api = {
    ...window.forja.scripts,
    onChanged: (listener: () => void) => {
      window.addEventListener('focus', listener);
      const stop = window.forja.scripts.onChanged(listener);
      return () => {
        window.removeEventListener('focus', listener);
        stop();
      };
    },
  };
  return new ScriptsStore(session, api, before);
}

/** The bookmarks the APK has, in the order of the panel; empty while their names are unknown. */
function inPanelOrder(store: MarksStore) {
  const { edits, names } = store.snapshot();
  return listMarks(edits.bookmarks, names, '', () => '')
    .groups.flatMap((g) => g.rows)
    .flatMap(({ mark, found }) => (found ? [{ mark, found }] : []));
}

/** The graphs of one project (S3-16, S2-17), by the id of their tab's node. */
function newGraphs(project: string | null) {
  return {
    project,
    stores: new Map<GraphNode['id'], TraceStore>(),
    flows: new Map<GraphNode['id'], { readonly store: FlowStore; readonly owner: string }>(),
    calls: new Map<GraphNode['id'], CallsStore>(),
    egos: new Map<GraphNode['id'], EgoStore>(),
    // One strings table (S2-11): closed, its state stays for when it is opened again.
    tables: new Map<GraphNode['id'], TableStore>(),
    // One summary (S2-14), as the strings table.
    summaries: new Map<GraphNode['id'], SummaryStore>(),
    // One Frida panel (S5-03): its tab closed, nothing of Frida is left running.
    fridas: new Map<GraphNode['id'], FridaStore>(),
    // The tables of the Hermes files (S3-14), by their node.
    hermes: new Map<string, HermesStore>(),
  };
}

export function App() {
  const engine = describeEngine(useEngineStatus());
  const { state: project, work, file: projectFile } = useProjectState();
  const recents = useRecentFiles();
  const [dismissed, setDismissed] = useState<number>();
  // The open classes (S2-01), for the project they were opened in.
  const [tabs, setTabs] = useState<{ readonly project: string; readonly set: TabSet<CodeTarget> }>();
  // The session whose saved work is in the tabs (S3-02).
  const [restored, setRestored] = useState<number | null>(null);
  // The notes and bookmarks of that session (S3-05, S3-04), and which of the two their panel
  // shows, when it is on show in place of the usages one.
  const [marksOf, setMarks] = useState<{
    readonly project: string;
    readonly store: MarksStore;
    /** Its Frida scripts (S5-05). */
    readonly scripts: ScriptsStore;
  }>();
  // A hook that waits for the script it goes to (S5-05).
  const [hookFor, setHookFor] = useState<{
    readonly scripts: ScriptsStore;
    readonly hook: MadeHook;
    readonly say: (text: string) => void;
  } | null>(null);
  const showFridaRef = useRef<(() => void) | null>(null);
  let frontFrida: (() => void) | null = null;
  const [marksOpen, setMarksOpen] = useState<{
    readonly project: string;
    readonly side: MarksSide;
  } | null>(null);
  // The bookmark Alt+PageDown went to last, and what it said of it, while they stay as they were.
  const cursor = useRef<(BookmarkCursor & { readonly project: string }) | null>(null);
  const [bookmarkSaid, setBookmarkSaid] = useState<{
    readonly text: string;
    readonly of: object;
  } | null>(null);
  // The notice about the project's file that was closed, by its session.
  const [noticed, setNoticed] = useState<ReadonlySet<number>>(new Set());
  // The React Native notice closed (S3-14), by the session it was closed in: once per opening.
  const [rnNoticed, setRnNoticed] = useState<number | null>(null);
  const [leftOutNoticed, setLeftOutNoticed] = useState<number | null>(null);
  // Counts the openings that take the focus to the code: the class already on screen still moves it.
  const [openings, setOpenings] = useState(0);
  const tree = useRef<ClassTreeHandle>(null);
  const codePane = useRef<CodePaneHandle>(null);
  // The usages panel (S2-04): the search on show, for the project it was asked in.
  const [usages, setUsages] = useState<{ readonly project: string; readonly request: UsagesRequest }>();
  const [usagesHeight, setUsagesHeight] = useState(USAGES_HEIGHT.initial);
  // Back and forward (S2-03), for the project they were made in.
  const [history, setHistory] = useState<{
    readonly project: string;
    readonly history: History<CodeTarget>;
  }>();
  const travelRef = useRef<((by: -1 | 1) => void) | null>(null);
  let travel: ((by: -1 | 1) => void) | null = null;
  // Go to class or symbol (S2-05), mounted with the open project.
  const goTo = useRef<GoToSymbolHandle>(null);
  // Where a note or a bookmark lands (S3-05, S3-04): how to go, from the last render, and where
  // the user is.
  interface Landing { readonly place: string; readonly go: (to: Visit<CodeTarget>) => void }
  const landingRef = useRef<Landing | null>(null);
  let landing: Landing | null = null;
  const markTurn = useRef(0);
  const tabKeyRef = useRef<((key: TabKey) => boolean) | null>(null);
  let onTabKey: ((key: TabKey) => boolean) | null = null;
  // What the other shortcuts do with the project on screen (none without one).
  const actionsRef = useRef<AppActions>({});
  let actions: AppActions = {};
  useOpenShortcut();
  useHistoryKeys(travelRef);
  useTabKeys(tabKeyRef);
  useActionShortcuts(actionsRef);
  useWindowKeys();
  // What the menu bar (S2-23) can do on the screen on show: the same functions as the keys.
  const menuRef = useRef<() => MenuBarState>(() => ({ run: {}, view: null }));
  const readMenu = useCallback(() => menuRef.current(), []);
  let projectMenu: (() => MenuBarState) | null = null;
  // The shortcuts sheet (S2-12), on every screen.
  const sheet = useRef<ShortcutsSheetHandle>(null);
  // "About Forja" (S3-10), from the Help menu.
  const about = useRef<AboutDialogHandle>(null);
  // Settings (S3-07), on every screen.
  const settings = useRef<SettingsDialogHandle>(null);
  // The command palette (S2-06), on every screen too.
  const palette = useRef<CommandPaletteHandle>(null);
  const areas = useAreaKeys({
    menu: (area) => area.querySelector<HTMLElement>('[role=menuitem][tabindex="0"]')?.focus(),
    banner: (area) => area.querySelector('button')?.focus(),
    tree: () => tree.current?.focus(undefined),
    tabs: (area) => area.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus(),
    main: (area) => {
      // Search and the screens without a project: their first field or button.
      if (area.hasAttribute('data-code')) codePane.current?.focus();
      // A graph's box, or the strings table's row, before the buttons of its toolbar.
      else {
        const box = area.querySelector<HTMLElement>(
          '[data-box][tabindex="0"], [role=row][tabindex="0"]',
        );
        const field = 'input:enabled, select:enabled, button:enabled';
        (box ?? area.querySelector<HTMLElement>(field) ?? area).focus();
      }
    },
    usages: (area) => {
      (
        area.querySelector<HTMLElement>('[role=row][tabindex="0"]') ??
        area.querySelector<HTMLElement>('[role=row][data-key]') ??
        area
      ).focus();
    },
    status: (area) => {
      area.focus();
    },
  });
  const giveFocusBack = areas.giveBack;
  // Renaming (S3-01): its box, what the code has to be read again for, and what to do when done.
  const renameBox = useRef<RenameBoxHandle>(null);
  const [relay] = useState(() => new RenameRelay());
  const [stale, setStale] = useState<Stale>(NOT_STALE);
  let renameHandlers: RenameHandlers | null = null;
  let frontScope = '';
  const menuBar = (
    <MenuBar
      read={readMenu}
      recents={recents}
      onGiveBack={giveFocusBack}
      fromRef={areas.menuFromRef}
    />
  );
  // Global search (S2-07): its tab and, apart, its query and results, for the project they are in.
  const [searchTab, setSearchTab] = useState<SearchTab & { readonly project: string }>();
  const [searchFocus, setSearchFocus] = useState<SearchFocus>({ n: 0, how: 'query' });
  const openProject =
    project.kind === 'open' ? projectKeyOf(project) : null;
  // Kept while another file is opening: if that fails, this one is still here.
  const [searched, setSearched] = useState<{
    readonly project: string | null;
    readonly store: SearchStore;
  }>(() => ({ project: null, store: newSearchStore() }));
  if (openProject !== null && openProject !== searched.project) {
    setSearched({ project: openProject, store: newSearchStore() });
  }
  const searchStore = searched.store;
  useEffect(
    () => () => {
      searchStore.stop();
    },
    [searchStore, openProject],
  );

  // The traces (S3-16), flow graphs (S2-17) and calls graphs (S2-18, S2-19): each keeps its graph while its tab, or the
  // history, may bring it back.
  const [traced, setTraced] = useState(() => newGraphs(null));
  if (openProject !== null && openProject !== traced.project) setTraced(newGraphs(openProject));
  const traceCount = useRef(0);
  const tracePane = useRef<TracePaneHandle>(null);
  const callsPane = useRef<CallsPaneHandle>(null);
  const egoPane = useRef<EgoPaneHandle>(null);
  const flowPane = useRef<FlowPaneHandle>(null);
  const tablePane = useRef<StringsPaneHandle>(null);
  useEffect(
    () => () => {
      for (const store of traced.stores.values()) store.close();
      for (const { store } of traced.flows.values()) store.close();
      for (const store of traced.calls.values()) store.close();
      for (const store of traced.egos.values()) store.close();
      for (const store of traced.tables.values()) store.close();
      for (const store of traced.summaries.values()) store.close();
      for (const store of traced.fridas.values()) store.close();
      for (const store of traced.hermes.values()) store.close();
    },
    [traced],
  );
  // A graph whose tab is gone, however it went: what it has under way goes too.
  useEffect(() => {
    const open = new Set(tabs?.set.tabs.map((t) => t.node.id));
    for (const [id, store] of traced.stores) if (!open.has(id)) store.close();
    for (const [id, { store }] of traced.flows) if (!open.has(id)) store.close();
    for (const [id, store] of traced.calls) if (!open.has(id)) store.close();
    for (const [id, store] of traced.egos) if (!open.has(id)) store.close();
    for (const [id, store] of traced.tables) if (!open.has(id)) store.close();
    for (const [id, store] of traced.summaries) if (!open.has(id)) store.close();
    for (const [id, store] of traced.fridas) if (!open.has(id)) store.close();
    for (const [id, store] of traced.hermes) {
      if (open.has(id)) store.resume();
      else store.close();
    }
  }, [tabs, traced]);
  // The last code tab in front: its code stays behind a graph.
  const [lastCode, setLastCode] = useState<number | null>(null);
  // A project just opened, or read again: its saved work goes to the tabs and the history.
  if (openProject !== null && work && work.session !== restored) {
    const set = restore(work.ui);
    const tab = activeTab(set);
    setRestored(work.session);
    setStale(NOT_STALE);
    // Also of the same APK opened again: its tabs and history go, and what failed without an engine.
    setTraced(newGraphs(openProject));
    setMarks({
      project: openProject,
      store: newMarks(work.session, work, relay),
      scripts: newScripts(work.session, marksOf?.scripts),
    });
    setTabs({ project: openProject, set });
    setHistory({
      project: openProject,
      history: tab
        ? visit(emptyHistory, null, { node: tab.node, target: tab.target })
        : emptyHistory,
    });
  }
  const scriptsNow = marksOf?.scripts;
  useEffect(() => {
    if (!scriptsNow) return;
    if (scriptsNow.inherits) scriptsNow.run();
    const forget = onSaveDrafts(() => scriptsNow.writeAll());
    return () => {
      forget();
      scriptsNow.close();
    };
  }, [scriptsNow]);
  // Back where the user was, in the code (S3-03): the pane holds the focus until it is there.
  // Without a tab, in the tree, if the screen of opening left the focus nowhere (#198).
  const onRestored = useEffectEvent(() => {
    if (tabs && activeTab(tabs.set)) codePane.current?.focus();
    else if (!deepActiveElement()) tree.current?.focus(undefined);
  });
  useEffect(() => {
    if (restored !== null) onRestored();
  }, [restored]);
  useEffect(() => {
    if (restored !== null) searchStore.reopened();
  }, [restored, searchStore]);
  // The tabs were saved with the names of then: jadx may give others now (S3-07).
  const restoredTabs = useRef<readonly string[]>([]);
  useEffect(() => {
    if (tabs) restoredTabs.current = tabs.set.tabs.filter((t) => isCodeNode(t.node)).map((t) => t.classId);
  }, [tabs]);
  useEffect(() => {
    const ids = restoredTabs.current.filter((id) => !isResourceId(id));
    if (restored === null || ids.length === 0) return;
    let gone = false;
    void window.forja.notes.describe(nextRequest(), ids).then(
      (nodes) => {
        if (gone) return;
        const names = new Map((nodes ?? []).flatMap((n) => (n ? [[n.id, n.name] as const] : [])));
        setTabs((t) => t && { ...t, set: classesNamed(t.set, names) });
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [restored]);
  const caretMoved = useWorkSync({
    session: openProject !== null && restored === work?.session ? restored : null,
    set: tabs?.project === openProject ? tabs.set : noTabs,
    here: () => codePane.current?.here() ?? null,
    tree: () => tree.current?.work(),
  });
  // The engine of the project on screen (S3-11).
  const ready = project.kind !== 'open' || project.engine === 'ready';
  const life = project.kind === 'open' ? project.life : 0;
  const engineLife = useMemo(() => ({ ready, life }), [ready, life]);
  useEffect(() => {
    if (ready) return;
    // The traces are numbers in the engine that went.
    for (const store of traced.stores.values()) store.engineLost();
    searchStore.engineLost();
  }, [ready, traced, searchStore]);
  // What was waiting for the engine and is still on screen is asked again.
  useEffect(() => {
    if (life === 0 || !ready) return;
    const open = new Set(tabs?.set.tabs.map((t) => t.node.id));
    for (const [id, store] of traced.stores) if (open.has(id)) store.engineBack();
    for (const [id, { store }] of traced.flows) if (open.has(id)) store.engineBack();
    for (const [id, store] of traced.calls) if (open.has(id)) store.engineBack();
    for (const [id, store] of traced.egos) if (open.has(id)) store.engineBack();
    for (const [id, store] of traced.tables) if (open.has(id)) store.engineBack();
    for (const [id, store] of traced.summaries) if (open.has(id)) store.engineBack();
    for (const [id, store] of traced.hermes) if (open.has(id)) store.engineBack();
    searchStore.engineBack();
  }, [life, ready, tabs, traced, searchStore]);
  /**
   * The titles of the graphs (#163), asked of the engine; one that is not known stays as it is. If
   * the engine stops meanwhile, they are asked for again when it is back.
   */
  const titleTurn = useRef(0);
  const oldTitles = useRef(false);
  const retitleGraphs = useCallback(async () => {
    const turn = ++titleTurn.current;
    const of = new Map<GraphNode['id'], string>();
    for (const [id, store] of traced.calls) of.set(id, store.of.id);
    for (const [id, store] of traced.egos) of.set(id, store.of.id);
    for (const [id, { store }] of traced.flows) of.set(id, store.method.id);
    if (of.size === 0) return;
    oldTitles.current = true;
    const classOf = (method: string) => method.slice(0, method.indexOf('->'));
    const ids = new Set(of.values());
    for (const { store } of traced.flows.values()) ids.add(classOf(store.method.id));
    const nodes = await window.forja.notes
      .describe(nextRequest(), [...ids])
      .catch(() => null);
    // Another rename has asked since.
    if (!nodes || turn !== titleTurn.current) return;
    oldTitles.current = false;
    // An initializer has no name: its tab says what the code writes.
    const named = nodes.filter((n) => n !== null && n.kind !== 'initializer');
    const byId = new Map(named.flatMap((n) => (n ? [[n.id, n] as const] : [])));
    for (const [id, { store, owner }] of traced.flows) {
      const cls = byId.get(classOf(store.method.id));
      // From another graph it came with its outer classes, and keeps them.
      const now = owner.includes('.') ? cls?.owner : cls?.name;
      traced.flows.set(id, { store, owner: now ?? owner });
    }
    const names = new Map(
      [...of].flatMap(([id, node]) => {
        const name = byId.get(node)?.name;
        return name === undefined ? [] : [[id, name] as const];
      }),
    );
    // Another project may be open by now.
    const { project } = traced;
    setTabs((t) => t && (t.project === project ? { ...t, set: retitled(t.set, names) } : t));
    setHistory(
      (h) => h && (h.project === project ? { ...h, history: retitledVisits(h.history, names) } : h),
    );
  }, [traced]);
  useEffect(() => {
    if (life > 0 && ready && oldTitles.current) void retitleGraphs();
  }, [life, ready, retitleGraphs]);
  // The graph in front, once a name changes, asks for the new ones (#163); the rest, when shown.
  const inFront = tabs?.project === openProject ? activeTab(tabs.set)?.node : undefined;
  const frontGraph = inFront && !isCodeNode(inFront) ? inFront.id : null;
  useEffect(() => {
    if (!ready || frontGraph === null) return;
    traced.calls.get(frontGraph)?.refresh();
    traced.flows.get(frontGraph)?.store.refresh();
    traced.egos.get(frontGraph)?.refresh();
  }, [frontGraph, stale.n, ready, traced]);
  const markNames = marksOf?.store;
  useEffect(() => {
    if (life > 0) markNames?.retry();
  }, [life, markNames]);
  const front = tabs ? activeTab(tabs.set) : null;
  if (front && isCodeNode(front.node) && front.id !== lastCode) setLastCode(front.id);

  const engineAlert = engine.alert && <EngineBanner alert={engine.alert} />;
  const statusBar = (
    <StatusBar
      engine={engine}
      said={<BookmarkSaid store={marksOf?.store} said={bookmarkSaid} />}
      frida={[...traced.fridas].map(([id, { live }]) => (
        <SessionSaid key={id} store={live} />
      ))}
      jadxVersion={project.kind === 'open' ? project.project.jadxVersion : undefined}
      onShortcuts={() => sheet.current?.open()}
      unsaved={
        projectFile.status === 'failed' || projectFile.status === 'conflict'
          ? (projectFile.reason ?? '')
          : undefined
      }
      onRetrySave={() => void window.forja.project.retrySave()}
    />
  );

  let screen;
  switch (project.kind) {
    case 'none':
      screen = (
        <Shell header={<AppHeader menu={menuBar} />} banner={engineAlert} statusBar={statusBar}>
          <Welcome recents={recents} failure={project.failure} />
        </Shell>
      );
      break;
    case 'opening':
      screen = (
        <Shell header={<AppHeader menu={menuBar} />} banner={engineAlert} statusBar={statusBar}>
          <Opening state={project} />
        </Shell>
      );
      break;
    case 'open': {
      const { failure, refusal } = project;
      // The same file keeps its tree; another file (or the same path, changed, or opened with
      // other options) gets a new one.
      const projectKey = projectKeyOf(project);
      const tabsHere = tabs?.project === projectKey ? tabs.set : noTabs;
      const active = activeTab(tabsHere);
      const usagesHere = usages?.project === projectKey ? usages.request : undefined;
      const historyHere = history?.project === projectKey ? history.history : emptyHistory;
      const marks = marksOf?.project === projectKey ? marksOf.store : null;
      // `active` stays the class under the Search tab: its code stays mounted behind it.
      const searchHere = searchTab?.project === projectKey ? searchTab : CLOSED_SEARCH;
      const searching = isSearchInFront(searchHere, tabsHere.tabs.length);
      // A graph (S3-16) covers the code, as Search does: what is behind takes no keys.
      const graph = active && !isCodeNode(active.node) ? active.node : null;
      const graphStore = graph ? traced.stores.get(graph.id) : undefined;
      const flowGraph = graph ? traced.flows.get(graph.id) : undefined;
      const callsStore = graph ? traced.calls.get(graph.id) : undefined;
      const egoStore = graph ? traced.egos.get(graph.id) : undefined;
      const table = graph ? traced.tables.get(graph.id) : undefined;
      const summary = graph ? traced.summaries.get(graph.id) : undefined;
      const fridaStore = graph ? traced.fridas.get(graph.id) : undefined;
      const covered = searching || graph !== null;
      // The usages panel stays in reach under the strings table (S2-11), which asks for it.
      const panelCovered = covered && !(table && !searching);
      const hasResources = project.roots.some((n) => n.kind === 'resources');
      const coded = codeTabOf(tabsHere, lastCode);
      /** The tree knows nothing of graphs. */
      const showInTree = (node: TabNode) => {
        if (isCodeNode(node)) tree.current?.show(node.id);
      };
      const putSearch = (next: SearchTab) => {
        setSearchTab({ project: projectKey, ...next });
      };
      const toCode = () => {
        if (searchHere.open) putSearch({ open: true, front: false });
      };
      const focusSearch = (how: SearchFocus['how']) => {
        setSearchFocus((f) => ({ n: f.n + 1, how }));
      };
      const showSearch = (how: SearchFocus['how']) => {
        putSearch({ open: true, front: true });
        focusSearch(how);
      };
      const record = (next: History<CodeTarget>) => {
        setHistory({ project: projectKey, history: next });
      };
      const changeTabs = (change: (set: TabSet<CodeTarget>) => TabSet<CodeTarget>) => {
        setTabs((t) => ({
          project: projectKey,
          set: change(t?.project === projectKey ? t.set : noTabs),
        }));
      };
      const focusCode = () => {
        setOpenings((n) => n + 1);
      };
      // Where the user is in the code on screen, and the tabs with the active one keeping it.
      const leaving = () => {
        const here = codePane.current?.here() ?? null;
        const keep = (set: TabSet<CodeTarget>) => {
          const now = activeTab(set);
          return now && here?.target && here.node === now.node
            ? leaveTab(set, now.id, here.target, viewOfTarget(here.target))
            : set;
        };
        return { here, keep };
      };
      // A jump (S2-03): the history keeps where the user leaves, and the tree follows, unless
      // the jump came from it. The class shows in its tab, or in the preview one (S2-01), and
      // the focus goes to its code, unless a click in the tree asked to stay there.
      const go = (
        to: Visit<CodeTarget>,
        { fromTree = false, fixed = false, focus = true } = {},
      ) => {
        const { here, keep } = leaving();
        toCode();
        record(visit(historyHere, here, to));
        changeTabs((set) => openTab(keep(set), to.node, to.target, fixed, viewOfTarget(to.target)));
        if (focus) focusCode();
        if (!fromTree) showInTree(to.node);
      };
      // The class under the Search tab comes back as it was; after closing tabs behind Search, it
      // may be one the history has not seen.
      const uncover = (tab: OpenTab<CodeTarget>) => {
        if (historyHere.visits[historyHere.index]?.node.id !== tab.node.id) {
          record(visit(historyHere, null, { node: tab.node, target: tab.target }));
        }
        focusCode();
        showInTree(tab.node);
      };
      // Another tab comes to the front: a jump to where it was left.
      const showTab = (tab: OpenTab<CodeTarget>) => {
        if (tab.id !== active?.id) go({ node: tab.node, target: tab.target });
        else if (searching) {
          toCode();
          uncover(tab);
        }
      };
      const closeSearch = () => {
        searchStore.stop();
        putSearch(CLOSED_SEARCH);
        if (!searching) return;
        if (active) uncover(active);
        else tree.current?.focus(undefined);
      };
      const close = (id: number) => {
        if (id !== active?.id || searching) {
          changeTabs((set) => closeTab(set, id));
          return;
        }
        // The tab on screen: its right neighbour (or left) shows, a jump from where it was.
        const { here } = leaving();
        const after = closeTab(tabsHere, id);
        const next = activeTab(after);
        changeTabs((set) => closeTab(set, id));
        if (!next) {
          if (searchHere.open) focusSearch('restore');
          else tree.current?.focus(undefined);
          return;
        }
        record(visit(historyHere, here, { node: next.node, target: next.target }));
        focusCode();
        showInTree(next.node);
      };
      const closeOthers = (id: number) => {
        const keepOpen = tabsHere.tabs.find((t) => t.id === id);
        if (!keepOpen) return;
        showTab(keepOpen);
        changeTabs((set) => closeOtherTabs(set, id));
      };
      onTabKey = (key) => {
        if (!active && !searching) return false;
        switch (key) {
          case 'close':
            if (searching) closeSearch();
            else if (active) close(active.id);
            break;
          case 'next':
          case 'previous': {
            const ids = tabsHere.tabs.map((t) => t.id);
            const by = key === 'next' ? 1 : -1;
            const next = neighbourInBar(ids, active?.id ?? null, searchHere, by);
            if (next === SEARCH_TAB) showSearch('restore');
            else {
              const tab = tabsHere.tabs.find((t) => t.id === next);
              if (tab) showTab(tab);
            }
            break;
          }
          case 'moveRight':
          case 'moveLeft': {
            // Search is pinned where it is.
            if (searching || !active) break;
            const at = tabsHere.tabs.indexOf(active);
            const id = active.id;
            changeTabs((set) => moveTab(set, id, at + (key === 'moveRight' ? 1 : -1)));
            break;
          }
        }
        return true;
      };
      const openAt = (classId: string, target: CodeTarget) => {
        // A file of the APK (S2-10) is not a class: its node is the file's.
        const name = classId.slice(classId.lastIndexOf('/') + 1);
        go({
          node: isResourceId(classId)
            ? { id: classId, kind: 'file', name, hasChildren: false, type: 'xml' }
            : classNodeOf(classId),
          target,
        });
      };
      const panelShown = marksOpen?.project === projectKey && marks ? marksOpen.side : null;
      const showPanel = (side: MarksSide) => {
        setUsages(undefined);
        setMarksOpen({ project: projectKey, side });
      };
      /** To the work a panel is of: the strings table, the code, or the tree without a tab. */
      const focusWork = () => {
        if (table) tablePane.current?.focus();
        else if (active) codePane.current?.focus();
        else tree.current?.focus(undefined);
      };
      const closePanel = () => {
        setMarksOpen(null);
        focusWork();
      };
      /** Its shortcut: a second time closes it; one panel at a time. */
      const togglePanel = (side: MarksSide) => {
        if (covered) return false;
        if (panelShown === side) closePanel();
        else showPanel(side);
        return true;
      };
      // From a note or a bookmark to its line: in Java if it is exact there, else in smali.
      // Where the user is once the engine has answered, and another one asked for meanwhile, are
      // of a later render: if either changed, there is nowhere to take them.
      const place = `${projectKey} ${String(restored)} ${String(active?.id)} ${String(historyHere.moves)} ${String(searching)}`;
      landing = { place, go };
      /** The `go` to use for what was asked at `turn`, unless the user is elsewhere by now. */
      const still = (turn: number) => {
        const now = landingRef.current;
        return turn === markTurn.current && now?.place === place ? now.go : null;
      };
      const openMark = async (
        { node, offset }: Mark,
        { classId }: NodeDescription,
        turn = ++markTurn.current,
      ) => {
        const anchors = [{ node, offset: offset ?? null }];
        let stopped = !ready;
        const at = async (view: 'java' | 'smali') => {
          if (stopped) return null;
          const asked = window.forja.notes.places(nextRequest(), classId, view, anchors);
          const places = await asked.catch((e: unknown) => {
            stopped ||= engineStopped(e);
            return null;
          });
          return places?.[0] ?? null;
        };
        const java = await at('java');
        const smali = java?.exact ? null : await at('smali');
        const jump = still(turn);
        if (!jump) return;
        // Its line is not known without the engine (S3-11): not its class instead.
        if (stopped) {
          if (marks) sayOfBookmarks(marks, ENGINE_STOPPED);
          return;
        }
        const view = smali?.exact || !java ? 'smali' : 'java';
        const start = (view === 'java' ? java : smali)?.start;
        // With neither, its class says what is wrong with it.
        jump({
          node: classNodeOf(classId),
          target: start === undefined ? null : { at: start, view },
        });
      };
      /** From a use only the smali shows (#100) to it. */
      const openSmaliUse = async (classId: string, nodeId: string) => {
        const turn = ++markTurn.current;
        // Without it, its tab says what is wrong with it.
        const smali = await window.forja.code.smaliBeside(classId).catch(() => null);
        still(turn)?.({
          node: classNodeOf(classId),
          target: { at: smali ? firstUse(smali.annotations, nodeId) : 0, view: 'smali' },
        });
      };
      const sayOfBookmarks = (store: MarksStore, text: string) => {
        setBookmarkSaid({ text, of: store.snapshot().edits });
      };
      // Everything that shows a name, when one changes (S3-01).
      // The class too: the preview tab takes another one (#196). Not `classId`, which its code tells.
      frontScope = `${projectKey} ${String(restored)} ${String(active?.id)} ${String(active?.node.id)} ${String(searching)}`;
      renameHandlers = {
        renamed: ({ node, was, now, changed, family }) => {
          const tops = new Set(changed);
          // The graphs and searches made before (#163). A local is only in the code.
          const local = node.includes('#');
          for (const store of traced.stores.values()) store.renamed(tops, local);
          for (const { store } of traced.flows.values()) store.renamed(tops, local);
          // A trace is called as what it was started from.
          const traces = new Map(
            [...traced.stores].flatMap(([id, { nodeId }]) =>
              nodeId !== undefined && (nodeId === node || family.includes(nodeId))
                ? [[id, now] as const]
                : [],
            ),
          );
          if (!local) {
            for (const store of traced.calls.values()) store.renamed();
            for (const store of traced.egos.values()) store.renamed();
            void retitleGraphs();
          }
          searchStore.renamed(local);
          setStale((s) => ({ n: s.n + 1, classes: tops }));
          changeTabs((set) => retitled(renamed(set, node, now, tops, staleSpot), traces));
          setHistory((h) =>
            h && {
              ...h,
              history: retitledVisits(
                renamedVisits(h.history, (id) => isIn(id, tops), staleSpot),
                traces,
              ),
            },
          );
          // The tree has no locals.
          if (!local) tree.current?.refresh(node, tops);
          // A search of the engine's is run again. A local's is redone with the new code of the
          // class on screen; that of another class has no code to come, and goes.
          const here = codePane.current?.here();
          const smali = here?.target != null && 'view' in here.target && here.target.view === 'smali';
          const onScreen = here && !smali ? here.node.id : null;
          setUsages((u) => {
            if (!u) return u;
            const { target, local: ofLocal } = u.request;
            if (ofLocal) return lostLocal(ofLocal.classNode.id, tops, onScreen) ? undefined : u;
            const name = target.nodeId === node || family.includes(target.nodeId) ? now : target.name;
            return { ...u, request: { ...u.request, target: { ...target, name }, again: true } };
          });
          if (marks) {
            const also = family.length > 0 ? ` ${strings.rename.also(family.length)}` : '';
            sayOfBookmarks(marks, strings.rename.done(plainText(was), plainText(now)) + also);
          }
        },
        unsaved: () => {
          if (marks) sayOfBookmarks(marks, strings.notes.notSaved);
        },
        failed: (step, why) => {
          const text =
            'error' in why ? errorText(why.error) : 'refused' in why ? refusedText(why).text : '';
          if (marks) sayOfBookmarks(marks, strings.rename.notUndone(plainText(step.name), text));
        },
      };
      // Alt+PageDown and Alt+PageUp (S3-04): through them all, in the order of the panel.
      const stepBookmark = async (store: MarksStore, by: -1 | 1) => {
        const turn = ++markTurn.current;
        // Where the keys go on from stays: nothing was gone to.
        if (!ready) {
          sayOfBookmarks(store, ENGINE_STOPPED);
          return;
        }
        const nodes = () => store.snapshot().edits.bookmarks.map((b) => b.node);
        if (nodes().length === 0) {
          sayOfBookmarks(store, strings.bookmarks.none);
          return;
        }
        // Their order needs their names, which the panel may never have asked for.
        if (store.snapshot().failed) store.retry();
        await store.describe(nodes());
        if (!still(turn)) return;
        const order = inPanelOrder(store);
        if (order.length === 0) {
          const { names } = store.snapshot();
          const unnamed = nodes().some((n) => !names.has(n));
          sayOfBookmarks(store, unnamed ? strings.bookmarks.failed : strings.bookmarks.nowhere);
          return;
        }
        const last = cursor.current?.project === projectKey ? cursor.current : null;
        const at = stepFrom(
          order.map((r) => r.mark.id),
          last,
          by,
        );
        const next = order[at];
        if (!next) return;
        cursor.current = { project: projectKey, id: next.mark.id, at };
        sayOfBookmarks(
          store,
          strings.bookmarks.at(formatCount(at + 1), formatCount(order.length)),
        );
        await openMark(next.mark, next.found, turn);
      };
      const toBookmark = (by: -1 | 1) => {
        if (!marks) return false;
        void stepBookmark(marks, by);
        return true;
      };
      /** From the panel: a bookmark gone to there is where the keys go on from. */
      const openFromPanel = (mark: Mark, found: NodeDescription) => {
        if (marks && !('text' in mark)) {
          const at = inPanelOrder(marks).findIndex((r) => r.mark.id === mark.id);
          cursor.current = { project: projectKey, id: mark.id, at };
        }
        void openMark(mark, found);
      };
      // A trace (S3-16): a graph tab of its own, which the history can come back to.
      const startTrace = (symbol: TraceSymbol & { readonly classId: string }) => {
        const id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
        const store = new TraceStore(symbol, window.forja.trace, drawInWorker);
        traced.stores.set(id, store);
        go({
          node: { id, kind: 'graph', what: 'trace', name: symbol.name, hasChildren: false },
          target: null,
        });
        void store.run();
      };
      // A method's flow graph (S2-17): the same method goes to its tab, at the caret's block.
      const showFlow = ({
        nodeId,
        name,
        owner,
        at,
      }: Omit<FlowTarget, 'at' | 'inside'> & { readonly at: FlowTarget['at'] | null }) => {
        for (const tab of tabsHere.tabs) {
          if (isCodeNode(tab.node)) continue;
          const open = traced.flows.get(tab.node.id);
          if (open?.store.method.id !== nodeId) continue;
          open.store.reveal(at);
          go({ node: tab.node, target: null });
          return;
        }
        const id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
        const store = new FlowStore({ id: nodeId, name }, at, window.forja.flow, flowInWorker);
        traced.flows.set(id, { store, owner });
        go({
          node: { id, kind: 'graph', what: 'flow', name, hasChildren: false },
          target: null,
        });
        void store.load();
      };
      // A class's calls (S2-18): the same class goes to its tab, at the caret's function.
      const showCalls = ({ classId, name, method }: ClassSymbol) => {
        for (const tab of tabsHere.tabs) {
          if (isCodeNode(tab.node)) continue;
          const open = traced.calls.get(tab.node.id);
          if (open?.of.id !== classId) continue;
          open.reveal(method);
          go({ node: tab.node, target: null });
          return;
        }
        const id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
        const of = { id: classId, name };
        const store = new CallsStore(of, method, window.forja.calls, callsInWorker);
        traced.calls.set(id, store);
        go({
          node: { id, kind: 'graph', what: 'calls', name, hasChildren: false },
          target: null,
        });
        void store.load();
      };
      // A method's call graph (S2-19): the same method goes to its tab.
      const showCallGraph = ({ nodeId, name }: { readonly nodeId: string; readonly name: string }) => {
        for (const tab of tabsHere.tabs) {
          if (isCodeNode(tab.node)) continue;
          const open = traced.egos.get(tab.node.id);
          if (!open?.is(nodeId)) continue;
          open.reveal();
          go({ node: tab.node, target: null });
          return;
        }
        const id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
        const store = new EgoStore({ id: nodeId, name }, window.forja.calls, egoInWorker);
        traced.egos.set(id, store);
        go({
          node: { id, kind: 'graph', what: 'ego', name, hasChildren: false },
          target: null,
        });
        void store.load();
      };
      // The strings table (S2-11): one per project; `locale`: the language to show in it.
      const showTable = (locale: string | null) => {
        let [id] = traced.tables.keys();
        if (id) {
          if (locale !== null) traced.tables.get(id)?.setLocale(locale);
        } else {
          id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
          traced.tables.set(id, new TableStore(window.forja.table, locale));
        }
        go({
          node: { id, kind: 'graph', what: 'table', name: '', hasChildren: false },
          target: null,
        });
      };
      // What the Manifest says of the APK (S2-14): one tab per project.
      const showSummary = () => {
        let [id] = traced.summaries.keys();
        if (!id) {
          id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
          traced.summaries.set(id, new SummaryStore(window.forja.table));
        }
        go({
          node: { id, kind: 'graph', what: 'summary', name: '', hasChildren: false },
          target: null,
        });
      };
      // Frida and the devices (S5-03): one tab per project.
      const showFrida = () => {
        let [id] = traced.fridas.keys();
        if (!id) {
          id = `graph:${String(++traceCount.current)}` as GraphNode['id'];
          traced.fridas.set(id, new FridaStore(window.forja.frida));
        }
        go({
          node: { id, kind: 'graph', what: 'frida', name: '', hasChildren: false },
          target: null,
        });
      };
      frontFrida = showFrida;
      const scripts = marksOf?.project === projectKey ? marksOf.scripts : null;
      const takeHook = async (
        to: ScriptsStore,
        { name, text, file }: MadeHook,
        id: string | null,
        say: (text: string) => void,
      ) => {
        const done = id === null ? await to.add(file, text) : ((await to.append(id, text)) ?? { id });
        if (!done) return;
        if ('refused' in done) {
          to.dismissRefusal();
          say(`${strings.code.hook.notAdded(name)} ${whyRefused(done)}`);
        } else showFridaRef.current?.();
      };
      const addHook = (hook: MadeHook, say: (text: string) => void) => {
        if (!scripts) return;
        scripts.run();
        void scripts.refresh().then(() => {
          // Nothing to choose from: to a new one.
          if (scripts.snapshot().items.some(takesHook)) setHookFor({ scripts, hook, say });
          else void takeHook(scripts, hook, null, say);
        });
      };
      // From a row to its line in the XML (the XML as resource/content serves it).
      const openString = ({ file, line }: StringRow) => {
        openAt(file, { at: 0, view: 'java', position: { line, column: 1 }, restored: true });
      };
      const findStringUsages = (row: StringRow) => {
        if (!row.field) return;
        setMarksOpen(null);
        setUsages({
          project: projectKey,
          request: {
            target: { nodeId: row.field, name: resourceName(row), kind: 'field' },
            local: null,
          },
        });
      };
      // From a block to its line in the code, in the view the line is of.
      const openLine = (classId: string, { view, start: at, text }: FlowText) => {
        openAt(classId, { at, view, expect: { text, from: 0, to: text.length } });
      };
      // From a graph to the code: a jump to the place, marked as a search's is.
      const openPlaced = ({ classId, view, place }: TracePlaceResult) => {
        const { start: at, text, from, to } = place;
        openAt(classId, { at, view, expect: { text, from, to } });
      };
      // Over a graph or the search a note would be undone out of sight; a name is in the tree too.
      const nextIsRename = (way: 'undo' | 'redo') =>
        marks?.snapshot().edits[way].at(-1)?.kind === 'rename';
      const travelEdits = (way: 'undo' | 'redo') => {
        const at = deepActiveElement();
        if (at?.matches('input, textarea')) return false;
        const inTree = Boolean(at?.closest('[data-area=tree]'));
        if (!covered || (inTree && nextIsRename(way))) return !!marks?.[way]() || inTree;
        // Taken all the same: the browser would bring back the text last typed in the filter.
        return inTree;
      };
      actions = {
        saveProject: () => {
          void window.forja.project.save();
          return true;
        },
        goTo: () => {
          goTo.current?.open();
          return true;
        },
        search: () => {
          if (!covered) searchStore.seed(codePane.current?.selectedText() ?? '');
          showSearch('query');
          return true;
        },
        switchView: () => {
          if (flowGraph && !searching) {
            const { store } = flowGraph;
            void store.show(store.snapshot().view === 'java' ? 'smali' : 'java');
            return true;
          }
          if (!active || covered) return false;
          codePane.current?.switchView();
          return true;
        },
        keepTab: () => {
          if (!active || searching || active.fixed) return false;
          changeTabs((set) => fixTab(set, active.id));
          return true;
        },
        closeOthers: () => {
          if (!active || searching || tabsHere.tabs.length < 2) return false;
          closeOthers(active.id);
          // The focus was on a tab that closed: to the one that stays.
          requestAnimationFrame(() => {
            if (deepActiveElement()) return;
            document.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
          });
          return true;
        },
        stringsTable: () => {
          if (!hasResources) return false;
          showTable(null);
          return true;
        },
        closeUsages: () => {
          // Notes and bookmarks hidden under the strings table are not what is closed.
          if ((!usagesHere && (!panelShown || covered)) || panelCovered) return false;
          const inPanel = document.activeElement?.closest('[data-usages]') != null;
          setUsages(undefined);
          setMarksOpen(null);
          if (inPanel) focusWork();
          return true;
        },
        notes: () => togglePanel('notes'),
        bookmarks: () => togglePanel('bookmarks'),
        nextBookmark: () => toBookmark(1),
        previousBookmark: () => toBookmark(-1),
        // In a field the keys stay the field's, and over the code a graph's: nothing is undone
        // out of sight.
        undo: () => travelEdits('undo'),
        redo: () => travelEdits('redo'),
      };
      travel = (by) => {
        const moved = step(historyHere, codePane.current?.here() ?? null, by);
        if (!moved) return;
        toCode();
        record(moved.history);
        // A new node object: asked for again, the cache answers, and the place comes with it.
        const { keep } = leaving();
        const { node, target } = moved.to;
        changeTabs((set) => openTab(keep(set), { ...node }, target, false, viewOfTarget(target)));
        focusCode();
        showInTree(moved.to.node);
      };
      projectMenu = () => {
        const run: MenuBarState['run'] = {
          saveProject: actions.saveProject,
          saveProjectAs: () => void window.forja.project.saveAs(),
          ...(ready && { importJadx: () => void window.forja.project.importJadx() }),
          goTo: actions.goTo,
          search: actions.search,
          filter: () => tree.current?.focusFilter(),
          frida: showFrida,
          ...(hasResources && { stringsTable: actions.stringsTable, summary: showSummary }),
        };
        // The code behind Search or a graph is out of reach, as its keys are.
        const onTab = active !== null && !searching;
        if (!covered && active) Object.assign(run, codePane.current?.commands());
        // A graph in front has its own Find (S3-18).
        if (graph && !searching) {
          Object.assign(
            run,
            tracePane.current?.commands(),
            callsPane.current?.commands(),
            egoPane.current?.commands(),
            flowPane.current?.commands(),
            tablePane.current?.commands(),
          );
        }
        // A file of the APK has one view (S2-10).
        // A flow graph has both too (S2-17).
        const view =
          flowGraph && !searching
            ? flowGraph.store.snapshot().view
            : !covered && active && active.node.kind !== 'file'
              ? active.view
              : null;
        if (view !== null) {
          const to = (wanted: typeof view) => () => {
            if (wanted !== view) actions.switchView?.();
          };
          run.java = to('java');
          run.smali = to('smali');
        }
        if ((usagesHere || (panelShown && !covered)) && !panelCovered) run.closeUsages = actions.closeUsages;
        if (!covered) {
          run.notes = actions.notes;
          run.bookmarks = actions.bookmarks;
        }
        const steps = marks?.snapshot().edits;
        const label = (way: 'undo' | 'redo') => {
          const last = steps?.[way].at(-1);
          if (!last) return undefined;
          return last.kind === 'rename'
            ? strings.marks[way].rename(plainText(last.label))
            : strings.marks[way][last.kind];
        };
        if (steps?.bookmarks.length) {
          run.nextBookmark = actions.nextBookmark;
          run.previousBookmark = actions.previousBookmark;
        }
        if (steps?.undo.length && (!covered || nextIsRename('undo'))) run.undo = () => marks?.undo();
        if (steps?.redo.length && (!covered || nextIsRename('redo'))) run.redo = () => marks?.redo();
        // What the next step is of.
        const undoes = label('undo');
        const redoes = label('redo');
        const labels: MenuBarState['labels'] = {
          ...(panelShown && { closeUsages: strings[panelShown].closePanel }),
          ...(!covered && codePane.current?.noteAtCaret() && { note: strings.notes.editLabel }),
          ...(!covered &&
            codePane.current?.bookmarkAtCaret() && { bookmark: strings.bookmarks.editLabel }),
          ...(undoes && { undo: undoes }),
          ...(redoes && { redo: redoes }),
        };
        if (canGoBack(historyHere)) run.back = () => travel?.(-1);
        if (canGoForward(historyHere)) run.forward = () => travel?.(1);
        const tab = (key: TabKey) => () => onTabKey?.(key);
        const count = tabsHere.tabs.length;
        const inBar = count + (searchHere.open ? 1 : 0);
        if (inBar > 1) {
          run.nextTab = tab('next');
          run.previousTab = tab('previous');
        }
        if (searching) run.closeTab = tab('close');
        if (onTab) {
          const at = tabsHere.tabs.indexOf(active);
          run.closeTab = tab('close');
          if (at > 0) run.moveTabLeft = tab('moveLeft');
          if (at < count - 1) run.moveTabRight = tab('moveRight');
          if (!active.fixed) run.keepTab = actions.keepTab;
          if (count > 1) run.closeOthers = actions.closeOthers;
        }
        return { run, view, labels };
      };
      const { reactNative, leftOut } = project.project;
      const hermesOf = (nodeId: string) => {
        let store = traced.hermes.get(nodeId);
        if (!store) {
          store = new HermesStore(window.forja.table, nodeId);
          traced.hermes.set(nodeId, store);
        }
        return store;
      };
      const openBundle = (nodeId: string) => {
        setRnNoticed(projectFile.session);
        const path = bundlePath(nodeId);
        const name = path.slice(path.lastIndexOf('/') + 1);
        go({ node: { id: nodeId, kind: 'file', name, hasChildren: false, type: 'other' }, target: null });
      };
      const { classCount } = project.project;
      const classes = strings.workbench.classes(classCount, formatCount(classCount));
      screen = (
        <Shell
          header={
            <AppHeader
              menu={menuBar}
              file={{
                name: project.project.name,
                meta: reactNative ? `${classes} · ${strings.hermes.badge}` : classes,
                project: projectFile.name,
              }}
            />
          }
          banner={
            <>
              {/* Not the engine's alert: its restart would not bring the project back. */}
              {project.engine !== 'ready' && (
                <RecoveryBanner
                  state={project}
                  onChangeMemory={() => settings.current?.open()}
                />
              )}
              <p className="visually-hidden" role="status">
                {project.engine === 'ready' && project.life > 0 ? strings.engine.back : ''}
              </p>
              {projectFile.notices
                .filter((n) => !noticed.has(n.id))
                .map((n) => (
                  <NoticeRow key={n.id}>
                    <ProjectNotice
                      message={n.text}
                      onDismiss={() => {
                        setNoticed((ids) => new Set([...ids, n.id]));
                      }}
                    />
                  </NoticeRow>
                ))}
              {leftOut && projectFile.session !== leftOutNoticed && (
                <NoticeRow>
                  <ProjectNotice
                    message={strings.workbench.leftOut(leftOut.count, leftOut.names)}
                    onDismiss={() => {
                      setLeftOutNoticed(projectFile.session);
                    }}
                  />
                </NoticeRow>
              )}
              {reactNative && projectFile.session !== rnNoticed && (
                <NoticeRow>
                  <ReactNativeNotice
                    app={reactNative}
                    onOpen={openBundle}
                    onDismiss={() => {
                      setRnNoticed(projectFile.session);
                    }}
                  />
                </NoticeRow>
              )}
              {failure && refusal !== dismissed && (
                <NoticeRow>
                  <FailureNotice
                    failure={failure}
                    onDismiss={() => {
                      setDismissed(refusal);
                    }}
                  />
                </NoticeRow>
              )}
            </>
          }
          sidebar={
            <ClassTree
              key={projectKey}
              ref={tree}
              roots={project.roots}
              saved={
                work?.session === restored
                  ? { session: work.session, tree: work.ui.tree }
                  : undefined
              }
              onWork={caretMoved}
              onRename={(node, row) => {
                if (!isCodeNode(node) || node.kind === 'file') return;
                if (node.kind === 'package' || node.kind === 'resources') {
                  if (marks) sayOfBookmarks(marks, strings.rename.noPackages);
                  return;
                }
                const { kind } = node;
                // A member (S2-20) is its own; a constructor is its class.
                const found = renameTargetOf(node.name, [
                  0,
                  node.name.length,
                  renameKindOf(kind),
                  node.id,
                  true,
                ]);
                if (found) {
                  renameBox.current?.open({
                    ...found,
                    rect: row.getBoundingClientRect(),
                    back: () => {
                      row.focus();
                    },
                  });
                }
              }}
              onOpen={(node, how) => {
                // A member (S2-20) opens its class at its declaration, like a definition.
                const to = memberVisit(node) ?? { node, target: null };
                go(to, { fromTree: true, fixed: how === 'double', focus: how !== 'click' });
              }}
            />
          }
          statusBar={statusBar}
        >
          <div className={styles.work}>
            <ClassTabs
              key={projectKey}
              className={cx(styles.tabs)}
              tabs={tabsHere.tabs}
              active={searching ? SEARCH_TAB : (active?.id ?? null)}
              search={searchHere.open}
              onSelectSearch={() => {
                showSearch('restore');
              }}
              onCloseSearch={closeSearch}
              onSelect={(id) => {
                const tab = tabsHere.tabs.find((t) => t.id === id);
                if (tab) showTab(tab);
              }}
              onClose={close}
              onCloseOthers={closeOthers}
              onFix={(id) => {
                changeTabs((set) => fixTab(set, id));
              }}
              onMove={(id, index) => {
                changeTabs((set) => moveTab(set, id, index));
              }}
            >
              {/* One panel, the front tab's, kept mounted: the code view stays as tabs change. */}
              <TabPanel
                id={searching ? SEARCH_TAB : (active?.id ?? 'none')}
                shouldForceMount
                render={frontPanel}
                className={cx(styles.panel)}
              >
                {/* Behind Search the code is hidden, not removed: it keeps its size and scroll. */}
                <div className={styles.layer} data-behind={covered || undefined}>
                  <CodePane
                    ref={codePane}
                    node={coded?.node ?? null}
                    view={coded?.view ?? 'java'}
                    onSwitchView={(view, target) => {
                      if (coded) changeTabs((set) => switchView(set, coded.id, view, target));
                    }}
                    target={coded?.target ?? null}
                    onDefinition={(definition) => {
                      // The class that declares it (a new object: asked for again, the cache answers).
                      if (definition.classId !== null) openAt(definition.classId, definition);
                    }}
                    onFindUsages={(request) => {
                      setMarksOpen(null);
                      setUsages({ project: projectKey, request });
                    }}
                    opening={openings}
                    notes={marks}
                    stale={stale}
                    onRename={(request) => {
                      renameBox.current?.open(request);
                    }}
                    onRefreshed={(classId: string, result: ClassCodeResult) => {
                      // A local's usages were read from the code that was there.
                      setUsages((u) => {
                        const local = u?.request.local;
                        if (!u || local?.classNode.id !== classId) return u;
                        const { nodeId } = u.request.target;
                        const a = result.annotations.find((x) => symbolIdOf(x) === nodeId);
                        const name = a ? result.code.slice(a[0], a[1]) : u.request.target.name;
                        const places = placesOf(result.code, result.annotations, nodeId);
                        return {
                          ...u,
                          request: {
                            target: { ...u.request.target, name },
                            local: { ...local, places },
                            again: true,
                          },
                        };
                      });
                    }}
                    onCaret={caretMoved}
                    onClose={() => {
                      if (coded) close(coded.id);
                    }}
                    onLeave={() => {
                      tree.current?.focus(coded?.node.id);
                    }}
                    onTrace={startTrace}
                    onFlow={showFlow}
                    onCalls={showCalls}
                    onCallGraph={showCallGraph}
                    onAddHook={addHook}
                    onShowTable={showTable}
                    hermesOf={hermesOf}
                    onJump={(to) => {
                      record(visit(historyHere, codePane.current?.here() ?? null, to));
                    }}
                    history={{
                      canGoBack: canGoBack(historyHere),
                      canGoForward: canGoForward(historyHere),
                      onBack: () => travel?.(-1),
                      onForward: () => travel?.(1),
                    }}
                    onArrive={(node, classId, name, declared) => {
                      changeTabs((set) => learn(set, node, classId, name, declared));
                    }}
                  />
                </div>
                {graph && graphStore && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <TracePane
                      ref={tracePane}
                      key={graph.id}
                      store={graphStore}
                      name={graph.name}
                      project={project.project}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpen={openPlaced}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && flowGraph && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <FlowPane
                      ref={flowPane}
                      key={graph.id}
                      store={flowGraph.store}
                      name={graph.name}
                      owner={flowGraph.owner}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpen={openLine}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && callsStore && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <CallsPane
                      ref={callsPane}
                      key={graph.id}
                      store={callsStore}
                      name={graph.name}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpen={openPlaced}
                      onFlow={({ id, name, owner }) => {
                        showFlow({ nodeId: id, name, owner, at: null });
                      }}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && egoStore && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <EgoPane
                      ref={egoPane}
                      key={graph.id}
                      store={egoStore}
                      name={graph.name}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpen={openPlaced}
                      onFlow={({ id, name, owner }) => {
                        showFlow({ nodeId: id, name, owner, at: null });
                      }}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && table && (
                  <div
                    className={styles.search}
                    data-behind={searching || undefined}
                    // Over the code alone: the usages panel stays under it.
                    style={
                      usagesHere && !panelShown ? { bottom: usagesHeight + SPLITTER } : undefined
                    }
                  >
                    <StringsPane
                      ref={tablePane}
                      key={graph.id}
                      store={table}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpen={openString}
                      onFindUsages={findStringUsages}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && summary && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <SummaryPane
                      key={graph.id}
                      store={summary}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onOpenClass={(classId) => {
                        go({ node: classNodeOf(classId), target: null });
                      }}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {graph && fridaStore && scripts && (
                  <div className={styles.search} data-behind={searching || undefined}>
                    <FridaPane
                      key={graph.id}
                      store={fridaStore}
                      scripts={scripts}
                      behind={searching}
                      focusRequest={openings}
                      history={{
                        canGoBack: canGoBack(historyHere),
                        canGoForward: canGoForward(historyHere),
                        onBack: () => travel?.(-1),
                        onForward: () => travel?.(1),
                      }}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
                {searchHere.open && (
                  <div className={styles.search} data-behind={!searching || undefined}>
                    <SearchPane
                      key={searched.project}
                      store={searchStore}
                      focusRequest={searchFocus}
                      onOpen={(node, target, row) => {
                        if (row) hermesOf(node.id).show(row.table, row.index);
                        go({ node, target });
                      }}
                      onLeave={() => {
                        tree.current?.focus(undefined);
                      }}
                    />
                  </div>
                )}
              </TabPanel>
            </ClassTabs>
            {(usagesHere !== undefined || panelShown) && (
              <div
                className={styles.below}
                // Notes and bookmarks are of the code: hidden with it.
                data-behind={panelCovered || (covered && panelShown !== null) || undefined}
                data-usages
              >
                <PanelSplitter
                  orientation="horizontal"
                  reversed
                  size={usagesHeight}
                  min={USAGES_HEIGHT.min}
                  max={USAGES_HEIGHT.max}
                  defaultSize={USAGES_HEIGHT.initial}
                  onSizeChange={setUsagesHeight}
                  label={panelShown ? strings[panelShown].resize : strings.usages.resize}
                  controls={USAGES_PANEL_ID}
                />
                <div id={USAGES_PANEL_ID} className={styles.usages} style={{ height: usagesHeight }}>
                  {marks && panelShown ? (
                    <MarksPanel
                      key={projectKey}
                      store={marks}
                      side={panelShown}
                      onSide={showPanel}
                      onOpen={openFromPanel}
                      onLeave={focusWork}
                      onClose={closePanel}
                    />
                  ) : (
                    usagesHere && (
                      <UsagesPanel
                        key={projectKey}
                        request={usagesHere}
                        onOpen={(classId: string, place: UsagePlace) => {
                          openAt(classId, { at: place.start });
                        }}
                        onOpenSmali={(classId, nodeId) => {
                          void openSmaliUse(classId, nodeId);
                        }}
                        onLeave={focusWork}
                        onClose={() => {
                          setUsages(undefined);
                          focusWork();
                        }}
                        onSearchEverywhere={() => {
                          setUsages({ project: projectKey, request: { ...usagesHere, everywhere: true } });
                        }}
                      />
                    )
                  )}
                </div>
              </div>
            )}
          </div>
          <GoToSymbol
            key={projectKey}
            ref={goTo}
            onGiveBack={giveFocusBack}
            onPick={(hit) => {
              // A class opens as from the tree (an inner one at its declaration); a member at its own.
              if (hit.id === hit.classId) go({ node: classNodeOf(hit.id), target: null });
              else openAt(hit.classId, definitionOfHit(hit));
            }}
          />
          {scripts && hookFor?.scripts === scripts && (
            <HookDialog
              name={hookFor.hook.name}
              scripts={scripts
                .snapshot()
                .items.filter(takesHook)
                .map((i) => i.state)}
              onChoose={(id) => {
                setHookFor(null);
                void takeHook(scripts, hookFor.hook, id, hookFor.say);
              }}
              onClose={(from) => {
                setHookFor(null);
                giveFocusBack(from);
              }}
            />
          )}
        </Shell>
      );
      break;
    }
  }

  // The keys and the mouse buttons go through the latest history (none without a project).
  const latestTravel = travel;
  const latestLanding = landing;
  const latestTabKey = onTabKey;
  const latestFrida = frontFrida;
  const latestActions = actions;
  const latestMenu = projectMenu;
  const readScreenMenu = (): MenuBarState => {
    const shown = latestMenu?.();
    return {
      view: shown?.view ?? null,
      run: {
        open: () => void window.forja.project.openDialog(),
        exit: () => void window.forja.window.close(),
        zoomIn: () => void window.forja.window.zoom('in'),
        zoomOut: () => void window.forja.window.zoom('out'),
        zoomReset: () => void window.forja.window.zoom('reset'),
        fullScreen: () => void window.forja.window.toggleFullScreen(),
        nextArea: () => {
          areas.step(1);
        },
        previousArea: () => {
          areas.step(-1);
        },
        shortcuts: () => sheet.current?.open(),
        about: () => about.current?.open(),
        settings: () => settings.current?.open(),
        palette: () => palette.current?.open(),
        ...shown?.run,
      },
      ...(shown?.labels && { labels: shown.labels }),
    };
  };
  const latestRename = renameHandlers;
  useLayoutEffect(() => {
    relay.set(latestRename);
    menuRef.current = readScreenMenu;
    travelRef.current = latestTravel;
    landingRef.current = latestLanding;
    tabKeyRef.current = latestTabKey;
    actionsRef.current = latestActions;
    showFridaRef.current = latestFrida;
  });

  return (
    <EngineContext value={engineLife}>
      {screen}
      <RenameBox
        ref={renameBox}
        store={marksOf?.store ?? null}
        scope={frontScope}
        onSay={(text) => {
          if (marksOf) {
            setBookmarkSaid({ text, of: marksOf.store.snapshot().edits });
          }
        }}
      />
      <DropZone />
      <ShortcutsSheet ref={sheet} onGiveBack={giveFocusBack} />
      <AboutDialog ref={about} onGiveBack={giveFocusBack} />
      <SettingsDialog ref={settings} onGiveBack={giveFocusBack} />
      <CommandPalette
        ref={palette}
        read={readMenu}
        onGiveBack={giveFocusBack}
        menuFromRef={areas.menuFromRef}
      />
    </EngineContext>
  );
}
