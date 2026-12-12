import type { EngineView } from './engine/engine-view';
import styles from './StatusBar.module.css';

export function StatusBar({ engine }: { readonly engine: EngineView }) {
  return (
    <footer className={styles.status}>
      <span className={styles.spacer} />
      {/* The dot is decorative: the label always says the same in words. */}
      <span className={styles.item} role="status">
        <span className={`${styles.dot} ${styles[engine.tone]}`} aria-hidden="true" />
        {engine.label}
      </span>
    </footer>
  );
}
