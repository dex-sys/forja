/** The symbol's name in the APK, as its id has it; null for a variable, whose own is not known. */
export function originalName(node: string): string | null {
  if (node.includes('#')) return null;
  const arrow = node.indexOf('->');
  if (arrow >= 0) return /^[^(:]*/.exec(node.slice(arrow + 2))?.[0] ?? null;
  const name = node.slice(1, -1); // without the L and the ;
  const simple = name.slice(name.lastIndexOf('/') + 1);
  return simple.slice(simple.lastIndexOf('$') + 1);
}
