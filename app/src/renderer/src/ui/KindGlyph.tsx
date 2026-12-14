import type { NodeKind } from '@shared/protocol';
import { strings } from '../strings';
import { cx } from './cx';
import styles from './KindGlyph.module.css';

/** Kinds that carry a glyph: packages have none and locals never reach a list. */
export type GlyphKind = Exclude<(typeof NodeKind)[keyof typeof NodeKind], 'package' | 'local'>;

const LETTER: Record<GlyphKind, string> = {
  class: 'C',
  interface: 'I',
  enum: 'E',
  annotation: '@',
  record: 'R',
  method: 'm',
  field: 'f',
  constant: 'f',
};

/**
 * The kind of a symbol as a 16×16 JetBrains Mono letter in the tempering colour of its kind, the same
 * colour it has in the code (design system §5). Screen readers hear the kind's name.
 */
export function KindGlyph({ kind }: { readonly kind: GlyphKind }) {
  return (
    <span className={cx(styles.glyph, styles[kind])} role="img" aria-label={strings.nodeKind[kind]}>
      {LETTER[kind]}
    </span>
  );
}
