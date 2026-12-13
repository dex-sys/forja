import { ChevronRight, TriangleAlert } from 'lucide-react';
import { useMemo } from 'react';
import type { TreeNode } from '@shared/protocol';
import { packageName } from '../format';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import type { CodeDocument } from './code-editor';
import { classPath, declarationOf } from './code-model';
import styles from './CodePane.module.css';
import { CodeView } from './CodeView';
import { useClassCode, type ShownCode } from './useClassCode';

/** Where the class on screen lives: its package, then the classes down to it. */
function Crumbs({ node, names }: { readonly node: TreeNode; readonly names: readonly string[] }) {
  const parts = [packageName(node.id) || strings.workbench.defaultPackage, ...names];
  return (
    <nav className={cx(styles.crumbs)} aria-label={strings.code.location}>
      <ol className={cx(styles.path, 'ident')}>
        {parts.map((part, i) => (
          <li key={i} className={cx(styles.part, i === parts.length - 1 && styles.here)}>
            {i > 0 && <ChevronRight {...iconProps} size={12} className={cx(styles.sep)} />}
            <span className={cx(styles.name)}>{part}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** The code of a class that arrived, ready for the editor. */
function useDocument(shown: ShownCode | null) {
  return useMemo(() => {
    if (!shown || !('result' in shown)) return null;
    const { node, result } = shown;
    const names = classPath(result.code, result.annotations, node.id);
    const doc: CodeDocument = {
      code: result.code,
      annotations: result.annotations,
      label: strings.code.label(names.at(-1) ?? node.name),
    };
    // An inner class shares its top-level class's code: show it where it is declared.
    const reveal = node.id === result.classId ? null : declarationOf(result.annotations, node.id);
    return { node, names, doc, reveal };
  }, [shown]);
}

/**
 * The main area: the code of the class opened from the tree (S1-10). It keeps showing the last
 * class until the next one arrives; only a slow one replaces it with "Decompiling…".
 */
export function CodePane({ node }: { readonly node: TreeNode | null }) {
  const code = useClassCode(node);
  const ready = useDocument(code.shown);

  if (!node) {
    return (
      <div className={cx(styles.empty)}>
        <p className={cx(styles.hint)}>{strings.workbench.placeholder}</p>
      </div>
    );
  }

  const decompiling = code.pending !== null && code.slow;
  const failure = !decompiling && code.shown && 'error' in code.shown ? code.shown : null;
  const onScreen = decompiling ? node : (code.shown?.node ?? node);
  const names = !decompiling && ready ? ready.names : [onScreen.name];

  let body;
  if (decompiling) {
    body = (
      <div className={cx(styles.status)} role="status">
        <p className={cx(styles.statusTitle)}>
          {strings.code.decompiling(node.name)}
        </p>
        <p className={cx(styles.hint)}>{strings.code.slowHint}</p>
      </div>
    );
  } else if (failure) {
    body = (
      <div className={cx(styles.status)} role="alert">
        <TriangleAlert {...iconProps} className={cx(styles.alertIcon)} />
        <p className={cx(styles.statusTitle)}>{strings.code.failed(failure.node.name)}</p>
        <p className={cx(styles.hint)}>{failure.error}</p>
        <Button onPress={code.retry}>{strings.code.retry}</Button>
      </div>
    );
  } else if (ready) {
    body = <CodeView doc={ready.doc} reveal={ready.reveal} />;
  }

  return (
    <section className={cx(styles.pane)} aria-label={strings.code.region}>
      <Crumbs node={onScreen} names={names} />
      <div className={cx(styles.body)}>{body}</div>
    </section>
  );
}
