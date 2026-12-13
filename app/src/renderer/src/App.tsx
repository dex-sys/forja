import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { Shell } from './shell/Shell';
import { StatusBar } from './StatusBar';
import { strings } from './strings';
import { PanelHead } from './ui/PanelHead';

// The window as it stands before an APK can be opened: the welcome screen arrives with S1-08
// and the tree with S1-09.
export function App() {
  const engine = describeEngine(useEngineStatus());
  return (
    <Shell
      banner={engine.alert && <EngineBanner alert={engine.alert} />}
      sidebar={
        <>
          <PanelHead title={strings.shell.packages} />
          <p className={styles.empty}>{strings.shell.noApkOpen}</p>
        </>
      }
      statusBar={<StatusBar engine={engine} />}
    >
      <div className={styles.welcome}>
        <h1 className={styles.title}>{strings.appName}</h1>
        <p className={styles.hint}>{strings.skeletonHint}</p>
      </div>
    </Shell>
  );
}
