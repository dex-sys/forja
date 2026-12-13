import { useState } from 'react';
import { strings } from '../strings';
import type { EngineAlert } from './engine-view';
import styles from './EngineBanner.module.css';

/** Lucide "triangle-alert" (ISC). Errors always carry an icon and text (design system). */
function AlertIcon() {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

export function EngineBanner({ alert }: { readonly alert: EngineAlert }) {
  const [restarting, setRestarting] = useState(false);

  const restart = () => {
    setRestarting(true);
    void window.forja.engine.restart().finally(() => {
      setRestarting(false);
    });
  };

  return (
    <div className={styles.banner} role="alert">
      <AlertIcon />
      <div className={styles.text}>
        <p className={styles.title}>{alert.title}</p>
        <p className={styles.detail}>{alert.detail}</p>
      </div>
      {alert.canRestart && (
        <button type="button" className="btn btn--primary" onClick={restart} disabled={restarting}>
          {restarting ? strings.engine.restarting : strings.engine.restart}
        </button>
      )}
    </div>
  );
}
