// Which names of a document have non-ASCII characters (S2-21). Pure.
import { codeNames, hasOdd, type Span } from '../ui/odd-chars';
import type { CodeDocument } from './code-editor';

export function oddNamesOf(doc: Pick<CodeDocument, 'code' | 'annotations' | 'language'>): Span[] {
  const { code, annotations, language } = doc;
  if (language === 'java' || language === 'smali') return codeNames(code, language);
  if (language !== 'xml') return [];
  // In a text file only the class names that the annotations mark are names.
  return annotations
    .filter(([from, to, kind]) => kind === 'class' && hasOdd(code.slice(from, to)))
    .map(([from, to]): Span => [from, to]);
}

/** The index of the first name that ends at or after `pos`; names are sorted and apart. */
export function firstFrom(names: readonly Span[], pos: number): number {
  let lo = 0;
  let hi = names.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((names[mid]?.[1] ?? 0) < pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
