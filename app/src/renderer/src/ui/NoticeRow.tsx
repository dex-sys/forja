import type { ReactNode } from 'react';
import { useFocusBack } from './useFocusBack';
import { cx } from './cx';
import styles from './NoticeRow.module.css';

/** A notice over the work: dismissed with the keyboard, the focus goes back where it was. */
export function NoticeRow({ children }: { readonly children: ReactNode }) {
  return (
    <div ref={useFocusBack()} className={cx(styles.notice)}>
      {children}
    </div>
  );
}
