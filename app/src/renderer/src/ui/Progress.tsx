// How far something long is, and for how long it has been at it.
import { useEffect, useState } from 'react';
import { cx } from './cx';
import styles from './Progress.module.css';

interface ProgressProps {
  readonly label: string;
  /** From 0 to 1. */
  readonly value: number;
  /** When it began. */
  readonly since: number;
}

export const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
};

export function Progress({ label, value, since }: ProgressProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  // Not 100 until it is over: then there is no bar.
  const percent = Math.min(99, Math.floor(value * 100));
  return (
    <div className={cx(styles.progress)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className={cx(styles.track)}
      >
        <div className={cx(styles.fill)} style={{ transform: `scaleX(${String(percent / 100)})` }} />
      </div>
      <span className={cx(styles.said)}>{`${String(percent)} %`}</span>
      <span className={cx(styles.said)}>{clock(now - since)}</span>
    </div>
  );
}
