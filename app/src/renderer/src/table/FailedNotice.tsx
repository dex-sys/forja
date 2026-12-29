import { useRef } from 'react';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import styles from './StringsPane.module.css';

/** What a table could not read, with "Try again": going away, it hands its focus to the table. */
export function FailedNotice({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useHandOffFocus(box);
  return (
    <div ref={box} className={cx(styles.notice)} role="alert">
      <span>{text}</span>
      <Button onPress={onRetry}>{strings.table.again}</Button>
    </div>
  );
}
