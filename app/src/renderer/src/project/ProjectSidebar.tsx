import { Package } from 'lucide-react';
import type { TreeNode } from '@shared/protocol';
import { formatCount } from '../format';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { PanelHead } from '../ui/PanelHead';
import styles from './ProjectSidebar.module.css';

/**
 * The top-level packages of the open file. A plain list for now: the tree that opens them is
 * S1-09.
 */
export function ProjectSidebar({ roots }: { readonly roots: readonly TreeNode[] }) {
  return (
    <>
      <PanelHead title={strings.shell.packages} meta={formatCount(roots.length)} />
      <ul className={styles.list}>
        {roots.map((node) => (
          <li key={node.id} className={styles.item}>
            <Package className={styles.icon} size={14} strokeWidth={1.6} aria-hidden="true" />
            {/* Names come from the binary (code font); the default package is named by Forja. */}
            {node.name ? (
              <span className={cx('ident', styles.name)}>{node.name}</span>
            ) : (
              <span className={cx(styles.name, styles.unnamed)}>
                {strings.workbench.defaultPackage}
              </span>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
