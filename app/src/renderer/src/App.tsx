import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { UsagePlace } from '@shared/protocol';
import type { OpenFailure } from '@shared/project';
import type { TreeNode } from '@shared/protocol';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { classIdName, type CodeTarget } from './code/code-model';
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
import { GoToSymbol } from './code/GoToSymbol';
import { definitionOfHit } from './code/symbol-search';
import type { UsagesRequest } from './code/usages';
import { UsagesPanel } from './code/UsagesPanel';
import { formatCount } from './format';
import { DropZone } from './project/DropZone';
import { FailureNotice } from './project/FailureNotice';
import { Opening } from './project/Opening';
import { ClassTree, type ClassTreeHandle } from './project/tree/ClassTree';
import { useGoToShortcut, useOpenShortcut } from './project/useAppShortcuts';
import { useProjectState, useRecentFiles } from './project/useProjectState';
import { AppHeader } from './shell/AppHeader';
import { Shell } from './shell/Shell';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { deepActiveElement, refocusLater } from './ui/focus';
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

/** The class that holds a definition or a usage, as the tree would hand it. */
function classNodeOf(classId: string): TreeNode {
  return { id: classId, kind: 'class', name: classIdName(classId), hasChildren: false };
}

export function App() {
  const engine = describeEngine(useEngineStatus());
  const project = useProjectState();
  const recents = useRecentFiles();
  const [dismissed, setDismissed] = useState<OpenFailure | undefined>();
  // `times` counts the openings: opening the class already on screen still moves the focus.
  const [opened, setOpened] = useState<{
    readonly project: string;
    readonly node: TreeNode;
    readonly times: number;
    /** When a definition or a usage opened it (S2-02, S2-04): where to show it. */
    readonly target?: CodeTarget;
  }>();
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
  // Go to class or symbol (S2-05): open for the project it was asked in.
  const [goTo, setGoTo] = useState<string>();
  const openGoToRef = useRef<(() => void) | null>(null);
  // Where the focus was when it opened: closed without a pick, the focus goes back there.
  const goToFrom = useRef<HTMLElement | null>(null);
  let openGoTo: (() => void) | null = null;
  useOpenShortcut();
  useHistoryKeys(travelRef);
  useGoToShortcut(openGoToRef);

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
      const openedHere = opened?.project === projectKey ? opened : undefined;
      const usagesHere = usages?.project === projectKey ? usages.request : undefined;
      const historyHere = history?.project === projectKey ? history.history : emptyHistory;
      const record = (next: History<CodeTarget>) => {
        setHistory({ project: projectKey, history: next });
      };
      // Shows a class, at a place if given; the focus goes to its code.
      const show = (node: TreeNode, target: CodeTarget | null) => {
        setOpened((o) => ({
          project: projectKey,
          node,
          times: (o?.times ?? 0) + 1,
          ...(target ? { target } : {}),
        }));
      };
      // A jump (S2-03): the history keeps where the user leaves, and the tree follows, unless
      // the jump came from it.
      const go = (to: Visit<CodeTarget>, fromTree = false) => {
        record(visit(historyHere, codePane.current?.here() ?? null, to));
        show(to.node, to.target);
        if (!fromTree) tree.current?.show(to.node.id);
      };
      const openAt = (classId: string, target: CodeTarget) => {
        go({ node: classNodeOf(classId), target });
      };
      openGoTo = () => {
        if (goTo !== projectKey) goToFrom.current = deepActiveElement();
        setGoTo(projectKey);
      };
      travel = (by) => {
        const moved = step(historyHere, codePane.current?.here() ?? null, by);
        if (!moved) return;
        record(moved.history);
        // A new node object: asked for again, the cache answers, and the place comes with it.
        show({ ...moved.to.node }, moved.to.target);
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
              onOpen={(node) => {
                go({ node, target: null }, true);
              }}
            />
          }
          statusBar={statusBar}
        >
          <div className={styles.work}>
            <CodePane
              key={projectKey}
              ref={codePane}
              node={openedHere?.node ?? null}
              target={openedHere?.target ?? null}
              onDefinition={(definition) => {
                // The class that declares it (a new object: asked for again, the cache answers).
                if (definition.classId !== null) openAt(definition.classId, definition);
              }}
              onFindUsages={(request) => {
                setUsages({ project: projectKey, request });
              }}
              opening={openedHere?.times ?? 0}
              onLeave={() => {
                tree.current?.focus(openedHere?.node.id);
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
            />
            {usagesHere && (
              <>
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
              </>
            )}
          </div>
          <GoToSymbol
            isOpen={goTo === projectKey}
            onClose={() => {
              setGoTo(undefined);
              refocusLater(goToFrom.current);
              goToFrom.current = null;
            }}
            onPick={(hit) => {
              setGoTo(undefined);
              goToFrom.current = null;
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
  useLayoutEffect(() => {
    travelRef.current = latestTravel;
    openGoToRef.current = latestOpenGoTo;
  });

  return (
    <>
      {screen}
      <DropZone />
    </>
  );
}
