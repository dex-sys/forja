import type { AnnotationKind, TreeNodeKind } from '@shared/protocol';

/** The symbol's name in the APK, as its id has it; null for a variable, whose own is not known. */
export function originalName(node: string): string | null {
  if (node.includes('#')) return null;
  const arrow = node.indexOf('->');
  if (arrow >= 0) return /^[^(:]*/.exec(node.slice(arrow + 2))?.[0] ?? null;
  const name = node.slice(1, -1); // without the L and the ;
  const simple = name.slice(name.lastIndexOf('/') + 1);
  return simple.slice(simple.lastIndexOf('$') + 1);
}

/** A method's name and parameters, which its overrides have too; null for anything else. */
const signatureOf = (node: string) =>
  node.includes('#') ? null : (/->[^(]+\([^)]*\)/.exec(node)?.[0] ?? null);

/**
 * Whether the name shown for `node` is one the user gave it, so there is one to take back. A
 * family of methods is kept as one entry: the others are known by signature and name (S3-01).
 */
export function isRenamed(
  renamed: ReadonlyMap<string, string>,
  node: string,
  shown: string,
): boolean {
  if (renamed.has(node)) return true;
  const signature = signatureOf(node);
  return (
    signature !== null &&
    [...renamed].some(([other, name]) => name === shown && signatureOf(other) === signature)
  );
}

/** What a member or a class of the tree is renamed as: only a class takes the rules of one. */
export function renameKindOf(kind: TreeNodeKind): AnnotationKind {
  if (kind === 'method') return 'method';
  return kind === 'field' || kind === 'constant' ? 'field' : 'class';
}
