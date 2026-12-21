import type { NodeKind } from '@shared/protocol';
import { strings } from '../strings';
import { cx } from './cx';
import styles from './KindGlyph.module.css';

/**
 * Kinds that carry a letter: packages have none, locals never reach a list, and the resources'
 * rows have an icon (FileGlyph).
 */
export type GlyphKind = Exclude<
  (typeof NodeKind)[keyof typeof NodeKind],
  'package' | 'local' | 'resources' | 'folder' | 'file'
>;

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

/** Whether a kind has a letter (see GlyphKind). */
export function isGlyphKind(kind: string): kind is GlyphKind {
  return kind in LETTER;
}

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
