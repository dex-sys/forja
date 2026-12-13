import { useState } from 'react';
import type { OpenFailure } from '@shared/project';
import type { TreeNode } from '@shared/protocol';
import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { formatCount, packageName } from './format';
import { DropZone } from './project/DropZone';
import { FailureNotice } from './project/FailureNotice';
import { Opening } from './project/Opening';
import { ClassTree } from './project/tree/ClassTree';
import { useOpenShortcut } from './project/useAppShortcuts';
import { useProjectState, useRecentFiles } from './project/useProjectState';
import { AppHeader } from './shell/AppHeader';
import { Shell } from './shell/Shell';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { KindGlyph } from './ui/KindGlyph';
import { Welcome } from './welcome/Welcome';

export function App() {
  const engine = describeEngine(useEngineStatus());
  const project = useProjectState();
  const recents = useRecentFiles();
  const [dismissed, setDismissed] = useState<OpenFailure | undefined>();
  const [opened, setOpened] = useState<{ readonly project: string; readonly node: TreeNode }>();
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
      const openedHere = opened?.project === projectKey ? opened.node : undefined;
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
              roots={project.roots}
              onOpen={(node) => {
                setOpened({ project: projectKey, node });
              }}
            />
          }
          statusBar={statusBar}
        >
          <div className={styles.placeholder}>
            {openedHere ? (
              <div className={styles.opened}>
                <p className={styles.openedName}>
                  {openedHere.kind !== 'package' && <KindGlyph kind={openedHere.kind} />}
                  <span className="ident">{openedHere.name}</span>
                </p>
                <p className={`ident ${styles.openedPackage ?? ''}`}>
                  {packageName(openedHere.id) || strings.workbench.defaultPackage}
                </p>
                <p className={styles.hint}>{strings.workbench.codeArrives}</p>
              </div>
            ) : (
              <p className={styles.hint}>{strings.workbench.placeholder}</p>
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
