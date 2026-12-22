import { ChevronRight } from 'lucide-react';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { formatCount } from '../format';
import { strings } from '../strings';
import { cx, iconProps } from './cx';
import { FileGlyph, fileGlyphKind } from './FileGlyph';
import { KindGlyph, type GlyphKind } from './KindGlyph';
import { oddCodePoints } from './odd-chars';
import { OddName, OddTag } from './OddName';
import styles from './TreeRow.module.css';

/**
 * Class names of the tree pieces. `row` goes on React Aria's TreeItem (its states come from
 * data-selected, data-focus-visible…) and `tree` on the Tree, so a selected row turns to the
 * focused-selection colour while the tree has focus.
 */
export const treeClass = { tree: cx(styles.tree), row: cx(styles.row) };

export interface TreeRowContentProps {
  /** `package`, the kind of the symbol (glyph), or a row of the resources (S2-10). */
  readonly kind: GlyphKind | 'package' | 'resources' | 'folder' | 'file';
  /** For a file of the resources, its ResourceType: its icon. */
  readonly fileType?: string | undefined;
  readonly label: string;
  /**
   * The label is Forja's, not a name from the binary (the default package): UI font, in italics.
   */
  readonly unnamed?: boolean | undefined;
  /** Depth, starting at 1 as React Aria counts it. */
  readonly level: number;
  readonly hasChildren: boolean;
  /** Part of the label that matches the filter: [start, end). */
  readonly match?: readonly [number, number] | undefined;
  /** Number shown on the right, such as the classes in a collapsed package. */
  readonly count?: number | undefined;
  /** A method's parameter types, `(Bundle, int)`, after its name (S2-20). */
  readonly params?: string | undefined;
  /** A method's return type or a field's type, muted, after the name. */
  readonly type?: string | undefined;
  /** A member the compiler made: dimmed, and named so. */
  readonly synthetic?: boolean | undefined;
  /**
   * The expand control. Inside a React Aria Tree pass `<Button slot="chevron">` holding
   * `<Twisty />`; elsewhere the static twisty is used.
   */
  readonly twisty?: ReactNode | undefined;
  /**
   * Toggles the row when its static twisty is clicked. The twisty takes no focus, so the arrow
   * keys keep moving between rows (WAI-ARIA tree pattern) instead of entering the row.
   */
  readonly onToggle?: (() => void) | undefined;
}

/** The chevron; it turns when the row is expanded (data-expanded on the row). */
export function Twisty() {
  return <ChevronRight {...iconProps} size={14} className={styles.chevron} />;
}

export function TreeRowContent({
  kind,
  fileType,
  label,
  unnamed = false,
  level,
  hasChildren,
  match,
  count,
  params,
  type,
  synthetic = false,
  twisty,
  onToggle,
}: TreeRowContentProps) {
  const indent = { '--level': level } as CSSProperties;
  const toggle =
    onToggle &&
    ((e: MouseEvent) => {
      // A click on the twisty opens or closes the row; it still selects it, like a click on the row.
      e.preventDefault();
      onToggle();
    });
  return (
    <div className={styles.content} style={indent}>
      <span
        className={cx(styles.twisty, !hasChildren && styles.leaf)}
        {...(toggle && hasChildren ? { onClick: toggle } : {})}
      >
        {hasChildren && (twisty ?? <Twisty />)}
      </span>
      {kind === 'resources' || kind === 'folder' ? (
        <FileGlyph kind={kind} />
      ) : kind === 'file' ? (
        <FileGlyph kind={fileGlyphKind(fileType)} />
      ) : (
        kind !== 'package' && <KindGlyph kind={kind} />
      )}
      <span
        className={cx(
          styles.label,
          !unnamed && kind !== 'resources' && 'ident',
          kind === 'package' && styles.package,
          kind === 'resources' && styles.resources,
          unnamed && styles.unnamed,
          synthetic && styles.synthetic,
        )}
      >
        <OddName text={label} matches={match ? [match] : undefined} matchClass={styles.match} />
        {params !== undefined && (
          <span className={styles.params}>
            <OddName text={params} />
          </span>
        )}
      </span>
      <OddTag points={oddCodePoints(label, params, type)} />
      {type !== undefined && (
        <span className={cx(styles.type, 'ident')}>
          <OddName text={type} />
        </span>
      )}
      {synthetic && <span className={styles.tag}>{strings.tree.synthetic}</span>}
      {count !== undefined && <span className={styles.count}>{formatCount(count)}</span>}
    </div>
  );
}

/** Class of the chevron button React Aria renders in the twisty slot. */
export const twistyButtonClass = cx(styles.twistyButton);
