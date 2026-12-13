import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './StatusBar.module.css';

export function StatusBar({ children }: { readonly children: ReactNode }) {
  return <footer className={styles.bar}>{children}</footer>;
}

export interface StatusItemProps {
  readonly children: ReactNode;
  /** `status` for an item whose changes should be announced. */
  readonly role?: 'status' | undefined;
}

export function StatusItem({ children, role }: StatusItemProps) {
  return (
    <span className={styles.item} role={role}>
      {children}
    </span>
  );
}

/** Pushes the items after it to the right. */
export function StatusSpacer() {
  return <span className={styles.spacer} />;
}

export type StatusTone = 'idle' | 'busy' | 'ok' | 'danger';

/** Coloured dot. Decorative: the item next to it always says the same in words. */
export function StatusDot({ tone }: { readonly tone: StatusTone }) {
  return <span className={cx(styles.dot, styles[tone])} aria-hidden="true" />;
}
