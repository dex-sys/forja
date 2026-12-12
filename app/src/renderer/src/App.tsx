import styles from './App.module.css';
import { EngineBanner } from './engine/EngineBanner';
import { describeEngine } from './engine/engine-view';
import { useEngineStatus } from './engine/useEngineStatus';
import { StatusBar } from './StatusBar';
import { strings } from './strings';

// Skeleton screen: the real welcome screen arrives with S1-06 and S1-08.
export function App() {
  const engine = describeEngine(useEngineStatus());
  return (
    <div className={styles.app}>
      <div>{engine.alert && <EngineBanner alert={engine.alert} />}</div>
      <main className={styles.main}>
        <h1 className={styles.title}>{strings.appName}</h1>
        <p className={styles.hint}>{strings.skeletonHint}</p>
      </main>
      <StatusBar engine={engine} />
    </div>
  );
}
