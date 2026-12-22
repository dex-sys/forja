import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TabPanel } from 'react-aria-components';
import type { UsagePlace } from '@shared/protocol';
import type { OpenFailure } from '@shared/project';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { viewOfTarget, type CodeTarget } from './code/code-model';
import { classNodeOf, memberVisit } from './code/visits';
import { ClassTabs } from './code/ClassTabs';
import { CodePane, type CodePaneHandle } from './code/CodePane';
import {
  canGoBack,
  canGoForward,
  emptyHistory,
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
  fixTab,
  learn,
  leaveTab,
  moveTab,
  noTabs,
  openTab,
  switchView,
  type OpenTab,
  type TabSet,
} from './code/tabs';
import type { UsagesRequest } from './code/usages';
import { UsagesPanel } from './code/UsagesPanel';
import { formatCount } from './format';
import { DropZone } from './project/DropZone';
import { FailureNotice } from './project/FailureNotice';
import { Opening } from './project/Opening';
import { ClassTree, type ClassTreeHandle } from './project/tree/ClassTree';
import {
  useGoToShortcut,
  useOpenShortcut,
  useSearchShortcut,
  useSwitchViewShortcut,
  useTabKeys,
  type TabKey,
} from './project/useAppShortcuts';
import { useProjectState, useRecentFiles } from './project/useProjectState';
import { SearchPane, type SearchFocus } from './search/SearchPane';
import { SearchStore } from './search/store';
import {
  CLOSED_SEARCH,
  isSearchInFront,
  neighbourInBar,
  SEARCH_TAB,
  type SearchTab,
} from './search/tab-order';
import { AppHeader } from './shell/AppHeader';
import { Shell } from './shell/Shell';
import { cx } from './ui/cx';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { PanelSplitter } from './ui/PanelSplitter';
import { Welcome } from './welcome/Welcome';

const USAGES_PANEL_ID = 'forja-usages';
/** Height of the usages panel (S2-04), for this session. */
const USAGES_HEIGHT = { initial: 240, min: 96, max: 640 };

/**
 * Alt+← and Alt+→, and the mouse's back and forward buttons (S2-03). Caught on the way down, before
 * the editor, whose own Alt+arrows move by syntax: here they go through the history.
 */
function useHistoryKeys(travel: { readonly current: ((by: -1 | 1) => void) | null }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (by === 0 || !travel.current) return;
      e.preventDefault();
      e.stopPropagation();
      travel.current(by);
    };
    // Buttons 4 and 5 are 3 and 4 in the DOM. Their press does nothing else here.
    const onMouse = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      if (e.type === 'mouseup') travel.current?.(e.button === 3 ? -1 : 1);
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


/** A search over the app's own calls, for one project (S2-07). */
function newSearchStore(): SearchStore {
  return new SearchStore({
    searchStart: (query) => window.forja.code.searchStart(query),
    searchNames: (search) => window.forja.code.searchNames(search),
    searchText: (...args) => window.forja.code.searchText(...args),
    searchStop: () => window.forja.code.searchStop(),
  });
}

export function App() {
  const engine = describeEngine(useEngineStatus());
  const project = useProjectState();
  const recents = useRecentFiles();
  const [dismissed, setDismissed] = useState<OpenFailure | undefined>();
  // The open classes (S2-01), for the project they were opened in.
  const [tabs, setTabs] = useState<{ readonly project: string; readonly set: TabSet<CodeTarget> }>();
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
  const openGoToRef = useRef<(() => void) | null>(null);
  let openGoTo: (() => void) | null = null;
  const tabKeyRef = useRef<((key: TabKey) => boolean) | null>(null);
  let onTabKey: ((key: TabKey) => boolean) | null = null;
  // Java ↔ smali (S2-09), with a class open.
  const switchViewRef = useRef<(() => boolean) | null>(null);
  let onSwitchViewKey: (() => boolean) | null = null;
  useOpenShortcut();
  useHistoryKeys(travelRef);
  useGoToShortcut(openGoToRef);
  useTabKeys(tabKeyRef);
  useSwitchViewShortcut(switchViewRef);
  // Global search (S2-07): its tab and, apart, its query and results, for the project they are in.
  const [searchTab, setSearchTab] = useState<SearchTab & { readonly project: string }>();
  const [searchFocus, setSearchFocus] = useState<SearchFocus>({ n: 0, how: 'query' });
  const openSearchRef = useRef<(() => void) | null>(null);
  let openSearch: (() => void) | null = null;
  useSearchShortcut(openSearchRef);
  const openProject =
    project.kind === 'open' ? `${project.path}\n${project.project.sha256}` : null;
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

  const engineAlert = engine.alert && <EngineBanner alert={engine.alert} />;
  const statusBar = (
    <StatusBar
      engine={engine}
      jadxVersion={project.kind === 'open' ? project.project.jadxVersion : undefined}
    />
  );

  let screen;
  switch (project.kind) {
    case 'none':
      screen = (
        <Shell header={<AppHeader />} banner={engineAlert} statusBar={statusBar}>
          <Welcome recents={recents} failure={project.failure} />
        </Shell>
      );
      break;
    case 'opening':
      screen = (
        <Shell header={<AppHeader />} banner={engineAlert} statusBar={statusBar}>
          <Opening state={project} />
        </Shell>
      );
      break;
    case 'open': {
      const { failure } = project;
      // The same file keeps its tree; another file (or the same path, changed) gets a new one.
      const projectKey = `${project.path}\n${project.project.sha256}`;
      const tabsHere = tabs?.project === projectKey ? tabs.set : noTabs;
      const active = activeTab(tabsHere);
      const usagesHere = usages?.project === projectKey ? usages.request : undefined;
      const historyHere = history?.project === projectKey ? history.history : emptyHistory;
      // `active` stays the class under the Search tab: its code stays mounted behind it.
      const searchHere = searchTab?.project === projectKey ? searchTab : CLOSED_SEARCH;
      const searching = isSearchInFront(searchHere, tabsHere.tabs.length);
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
        if (!fromTree) tree.current?.show(to.node.id);
      };
      // The class under the Search tab comes back as it was; after closing tabs behind Search, it
      // may be one the history has not seen.
      const uncover = (tab: OpenTab<CodeTarget>) => {
        if (historyHere.visits[historyHere.index]?.node.id !== tab.node.id) {
          record(visit(historyHere, null, { node: tab.node, target: tab.target }));
        }
        focusCode();
        tree.current?.show(tab.node.id);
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
          return;
        }
        record(visit(historyHere, here, { node: next.node, target: next.target }));
        focusCode();
        tree.current?.show(next.node.id);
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
      openSearch = () => {
        if (!searching) searchStore.seed(codePane.current?.selectedText() ?? '');
        showSearch('query');
      };
      const openAt = (classId: string, target: CodeTarget) => {
        go({ node: classNodeOf(classId), target });
      };
      openGoTo = () => {
        goTo.current?.open();
      };
      onSwitchViewKey = () => {
        if (!active || searching) return false;
        codePane.current?.switchView();
        return true;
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
        tree.current?.show(moved.to.node.id);
      };
      screen = (
        <Shell
          header={
            <AppHeader
              file={{
                name: project.project.name,
                meta: strings.workbench.classes(formatCount(project.project.classCount)),
              }}
            />
          }
          banner={
            <>
              {engineAlert}
              {failure && failure !== dismissed && (
                <div className={styles.notice}>
                  <FailureNotice
                    failure={failure}
                    onDismiss={() => {
                      setDismissed(failure);
                    }}
                  />
                </div>
              )}
            </>
          }
          sidebar={
            <ClassTree
              key={projectKey}
              ref={tree}
              roots={project.roots}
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
                className={cx(styles.panel)}
              >
                {/* Behind Search the code is hidden, not removed: it keeps its size and scroll. */}
                <div className={styles.layer} data-behind={searching || undefined}>
                  <CodePane
                    ref={codePane}
                    node={active?.node ?? null}
                    view={active?.view ?? 'java'}
                    onSwitchView={(view, target) => {
                      if (active) changeTabs((set) => switchView(set, active.id, view, target));
                    }}
                    target={active?.target ?? null}
                    onDefinition={(definition) => {
                      // The class that declares it (a new object: asked for again, the cache answers).
                      if (definition.classId !== null) openAt(definition.classId, definition);
                    }}
                    onFindUsages={(request) => {
                      setUsages({ project: projectKey, request });
                    }}
                    opening={openings}
                    onLeave={() => {
                      tree.current?.focus(active?.node.id);
                    }}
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
                {searchHere.open && (
                  <div className={styles.search} data-behind={!searching || undefined}>
                    <SearchPane
                      key={searched.project}
                      store={searchStore}
                      focusRequest={searchFocus}
                      onOpen={(node, target) => {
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
            {usagesHere && (
              <div className={styles.below} data-behind={searching || undefined}>
                <PanelSplitter
                  orientation="horizontal"
                  reversed
                  size={usagesHeight}
                  min={USAGES_HEIGHT.min}
                  max={USAGES_HEIGHT.max}
                  defaultSize={USAGES_HEIGHT.initial}
                  onSizeChange={setUsagesHeight}
                  label={strings.usages.resize}
                  controls={USAGES_PANEL_ID}
                />
                <div id={USAGES_PANEL_ID} className={styles.usages} style={{ height: usagesHeight }}>
                  <UsagesPanel
                    key={projectKey}
                    request={usagesHere}
                    onOpen={(classId: string, place: UsagePlace) => {
                      openAt(classId, { at: place.start });
                    }}
                    onLeave={() => {
                      codePane.current?.focus();
                    }}
                    onClose={() => {
                      setUsages(undefined);
                      codePane.current?.focus();
                    }}
                    onSearchEverywhere={() => {
                      setUsages({ project: projectKey, request: { ...usagesHere, everywhere: true } });
                    }}
                  />
                </div>
              </div>
            )}
          </div>
          <GoToSymbol
            key={projectKey}
            ref={goTo}
            onPick={(hit) => {
              // A class opens as from the tree (an inner one at its declaration); a member at its own.
              if (hit.id === hit.classId) go({ node: classNodeOf(hit.id), target: null });
              else openAt(hit.classId, definitionOfHit(hit));
            }}
          />
        </Shell>
      );
      break;
    }
  }

  // The keys and the mouse buttons go through the latest history (none without a project).
  const latestTravel = travel;
  const latestOpenGoTo = openGoTo;
  const latestTabKey = onTabKey;
  const latestSwitchView = onSwitchViewKey;
  const latestOpenSearch = openSearch;
  useLayoutEffect(() => {
    travelRef.current = latestTravel;
    openGoToRef.current = latestOpenGoTo;
    tabKeyRef.current = latestTabKey;
    switchViewRef.current = latestSwitchView;
    openSearchRef.current = latestOpenSearch;
  });

  return (
    <>
      {screen}
      <DropZone />
    </>
  );
}
