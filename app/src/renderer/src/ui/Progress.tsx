// How far something long is, and for how long it has been at it.
import { formatElapsed } from '../format';
import { cx } from './cx';
import styles from './Progress.module.css';
import { useElapsed } from './useElapsed';

interface ProgressProps {
  readonly label: string;
  /** From 0 to 1; `null` while nothing can be counted: then only the time is said. */
  readonly value: number | null;
  /** When it began. */
  readonly since: number;
}

export function Progress({ label, value, since }: ProgressProps) {
  const elapsed = useElapsed(since);
  // Not 100 until it is over: then there is no bar.
  const percent = value === null ? null : Math.min(99, Math.floor(value * 100));
  return (
    <div className={cx(styles.progress)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className={cx(styles.track)}
      >
        <div className={cx(styles.fill)} style={{ transform: `scaleX(${String((percent ?? 0) / 100)})` }} />
      </div>
      {percent !== null && <span className={cx(styles.said)}>{`${String(percent)} %`}</span>}
      <span className={cx(styles.said)}>{formatElapsed(elapsed)}</span>
    </div>
  );
}
