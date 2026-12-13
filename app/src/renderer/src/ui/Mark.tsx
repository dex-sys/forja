import { cx } from './cx';
import styles from './Mark.module.css';

/** Forja's mark: a bar of tempered steel. Decorative: the name always goes beside it. */
export function Mark({ large = false }: { readonly large?: boolean }) {
  return <span className={cx(styles.mark, large && styles.large)} aria-hidden="true" />;
}
