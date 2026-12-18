import { useRef, useState } from 'react';
import type { UsagePlace } from '@shared/protocol';
import type { OpenFailure } from '@shared/project';
import type { TreeNode } from '@shared/protocol';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { classIdName, type CodeTarget } from './code/code-model';
import { CodePane, type CodePaneHandle } from './code/CodePane';
import type { UsagesRequest } from './code/usages';
import { UsagesPanel } from './code/UsagesPanel';
import { formatCount } from './format';
import { DropZone } from './project/DropZone';
import { FailureNotice } from './project/FailureNotice';
import { Opening } from './project/Opening';
import { ClassTree, type ClassTreeHandle } from './project/tree/ClassTree';
import { useOpenShortcut } from './project/useAppShortcuts';
import { useProjectState, useRecentFiles } from './project/useProjectState';
import { AppHeader } from './shell/AppHeader';
import { Shell } from './shell/Shell';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { PanelSplitter } from './ui/PanelSplitter';
import { Welcome } from './welcome/Welcome';

const USAGES_PANEL_ID = 'forja-usages';
/** Height of the usages panel (S2-04), for this session. */
const USAGES_HEIGHT = { initial: 240, min: 96, max: 640 };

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
  useOpenShortcut();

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
      // Opens a class at a definition or a usage; the focus goes to its code.
      const openAt = (classId: string, target: CodeTarget) => {
        setOpened((o) => ({
          project: projectKey,
          node: classNodeOf(classId),
          times: (o?.times ?? 0) + 1,
          target,
        }));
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
                setOpened((o) => ({ project: projectKey, node, times: (o?.times ?? 0) + 1 }));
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
        </Shell>
      );
      break;
    }
  }

  return (
    <>
      {screen}
      <DropZone />
    </>
  );
}
