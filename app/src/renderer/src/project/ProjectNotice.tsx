import { Info, X } from 'lucide-react';
import { strings } from '../strings';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import styles from './FailureNotice.module.css';

/** Something to know about the project's file (S3-02): not a failure to open anything. */
export function ProjectNotice({
  message,
  onDismiss,
}: {
  readonly message: string;
  readonly onDismiss: () => void;
}) {
  return (
    <div className={cx(styles.notice, styles.info)} role="status">
      <Info className={cx(styles.icon)} size={16} strokeWidth={1.6} aria-hidden="true" />
      <div className={cx(styles.text)}>
        <p className={cx(styles.message)}>
          <OddName text={message} />
        </p>
      </div>
      <IconButton label={strings.failure.dismiss} variant="ghost" onPress={onDismiss}>
        <X size={14} strokeWidth={1.6} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
