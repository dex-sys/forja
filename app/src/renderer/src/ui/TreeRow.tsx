import { ChevronRight } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cx, iconProps } from './cx';
import { KindGlyph, type GlyphKind } from './KindGlyph';
import styles from './TreeRow.module.css';

/**
 * Class names of the tree pieces. `row` goes on React Aria's TreeItem (its states come from
 * data-selected, data-focus-visible…) and `tree` on the Tree, so a selected row turns to the
 * focused-selection colour while the tree has focus.
 */
export const treeClass = { tree: cx(styles.tree), row: cx(styles.row) };

export interface TreeRowContentProps {
  /** `package`, or the kind of the symbol (glyph). */
  readonly kind: GlyphKind | 'package';
  readonly label: string;
  /** Depth, starting at 1 as React Aria counts it. */
  readonly level: number;
  readonly hasChildren: boolean;
  /** Part of the label that matches the filter: [start, end). */
  readonly match?: readonly [number, number] | undefined;
  /** Number shown on the right, such as the classes in a collapsed package. */
  readonly count?: number | undefined;
  /**
   * The expand control. Inside a React Aria Tree pass `<Button slot="chevron">` holding
   * `<Twisty />`; elsewhere the static twisty is used.
   */
  readonly twisty?: ReactNode | undefined;
}

/** The chevron; it turns when the row is expanded (data-expanded on the row). */
export function Twisty() {
  return <ChevronRight {...iconProps} size={14} className={styles.chevron} />;
}

export function TreeRowContent({
  kind,
  label,
  level,
  hasChildren,
  match,
  count,
  twisty,
}: TreeRowContentProps) {
  const indent = { '--level': level } as CSSProperties;
  return (
    <div className={styles.content} style={indent}>
      <span className={cx(styles.twisty, !hasChildren && styles.leaf)}>
        {hasChildren && (twisty ?? <Twisty />)}
      </span>
      {kind !== 'package' && <KindGlyph kind={kind} />}
      <span className={cx(styles.label, 'ident', kind === 'package' && styles.package)}>
        {match ? (
          <>
            {label.slice(0, match[0])}
            <mark className={styles.match}>{label.slice(match[0], match[1])}</mark>
            {label.slice(match[1])}
          </>
        ) : (
          label
        )}
      </span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </div>
  );
}

/** Class of the chevron button React Aria renders in the twisty slot. */
export const twistyButtonClass = cx(styles.twistyButton);
