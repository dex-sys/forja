import { CircleAlert, X } from 'lucide-react';
import type { OpenFailure } from '@shared/project';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import styles from './FailureNotice.module.css';

export interface FailureNoticeProps {
  readonly failure: OpenFailure;
  readonly onDismiss?: (() => void) | undefined;
}

/** Why a file did not open: always an icon and a text that says what happened (§3). */
export function FailureNotice({ failure, onDismiss }: FailureNoticeProps) {
  return (
    <div className={styles.notice} role="alert">
      <CircleAlert className={styles.icon} size={16} strokeWidth={1.6} aria-hidden="true" />
      <div className={styles.text}>
        <p className={styles.title}>
          {failure.reason === 'engineStopped' ? (
            strings.failure.engineStopped
          ) : (
            <>
              {strings.failure.couldNotOpen} <span className="ident">{failure.name}</span>
            </>
          )}
        </p>
        <p className={styles.message}>{failure.message}</p>
      </div>
      {onDismiss && (
        <IconButton label={strings.failure.dismiss} variant="ghost" onPress={onDismiss}>
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
