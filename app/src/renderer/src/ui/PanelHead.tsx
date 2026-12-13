import type { ReactNode } from 'react';
import styles from './PanelHead.module.css';

export interface PanelHeadProps {
  /** The panel's name, in sentence case (design system §1). */
  readonly title: string;
  /** Secondary detail on the right of the title, such as a count. */
  readonly meta?: ReactNode;
  /** Actions on the right, usually icon buttons. */
  readonly actions?: ReactNode;
}

/** Header of a panel: its name, an optional detail and its actions. */
export function PanelHead({ title, meta, actions }: PanelHeadProps) {
  return (
    <div className={styles.head}>
      <h2 className={styles.title}>{title}</h2>
      {meta !== undefined && <span className={styles.meta}>{meta}</span>}
      {actions !== undefined && <span className={styles.actions}>{actions}</span>}
    </div>
  );
}
