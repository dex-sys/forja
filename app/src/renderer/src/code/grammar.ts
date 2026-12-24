// The colours of the grammar, for the editor and for the code in the flow graph's blocks (S2-17).
import { tags as t, tagHighlighter } from '@lezer/highlight';

/**
 * Grammar colours (Lezer Java, or Forja's smali, S2-09), the fallback for what jadx does not
 * annotate: keywords, literals, comments, and the names of classes and methods outside the APK
 * (`Context`, `getInstance`). Classes only: the colours live in the theme, from the tokens. Smali
 * reuses Java's: opcodes and flags as keywords, directives as annotations, registers as locals,
 * labels as constants (design system §2).
 */
export const grammar = tagHighlighter([
  {
    tag: [
      t.keyword,
      t.modifier,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.self,
      t.null,
      t.bool,
      t.standard(t.typeName),
    ],
    class: 'tok-keyword',
  },
  { tag: t.typeName, class: 'tok-type' },
  { tag: t.function(t.variableName), class: 'tok-method' },
  { tag: [t.integer, t.float], class: 'tok-number' },
  { tag: [t.string, t.character], class: 'tok-string' },
  { tag: [t.lineComment, t.blockComment], class: 'tok-comment' },
  { tag: t.annotation, class: 'tok-annotation' },
  {
    tag: [
      t.arithmeticOperator,
      t.logicOperator,
      t.bitwiseOperator,
      t.compareOperator,
      t.definitionOperator,
      t.updateOperator,
      t.derefOperator,
      t.separator,
      t.paren,
      t.squareBracket,
      t.brace,
      t.punctuation,
    ],
    class: 'tok-punctuation',
  },
]);

/** What only smali has (S2-09): Java's code keeps its colours as they were. */
export const smaliGrammar = tagHighlighter([
  { tag: t.meta, class: 'tok-annotation' },
  { tag: t.propertyName, class: 'tok-field' },
  { tag: t.labelName, class: 'tok-constant' },
]);
