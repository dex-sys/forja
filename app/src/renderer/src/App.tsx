import { useRef, useState } from 'react';
import type { OpenFailure } from '@shared/project';
import type { TreeNode } from '@shared/protocol';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { classIdName, type Definition } from './code/code-model';
import { CodePane } from './code/CodePane';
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
import { Welcome } from './welcome/Welcome';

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
    /** When a definition opened it (S2-02): the symbol to show. */
    readonly target?: Definition;
  }>();
  const tree = useRef<ClassTreeHandle>(null);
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
          <CodePane
            key={projectKey}
            node={openedHere?.node ?? null}
            target={openedHere?.target ?? null}
            onDefinition={(definition) => {
              const { classId } = definition;
              if (classId === null) return;
              // The class that declares it, as the tree would hand it (a new object: asked
              // for again, the cache answers).
              const node: TreeNode = {
                id: classId,
                kind: 'class',
                name: classIdName(classId),
                hasChildren: false,
              };
              setOpened((o) => ({
                project: projectKey,
                node,
                times: (o?.times ?? 0) + 1,
                target: definition,
              }));
            }}
            opening={openedHere?.times ?? 0}
            onLeave={() => {
              tree.current?.focus(openedHere?.node.id);
            }}
          />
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
