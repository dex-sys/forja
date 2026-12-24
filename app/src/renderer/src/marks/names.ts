// How a note or a bookmark says what it is on.
import type { NodeDescription } from '@shared/protocol';
import { strings } from '../strings';

/** The name in a raw id, for what the APK does not have: `La/B;->m(I)V` is `m`. */
export function rawName(id: string): string {
  const arrow = id.indexOf('->');
  if (arrow >= 0) return id.slice(arrow + 2).split(/[(:]/)[0] ?? id;
  return id.replace(/;$/, '').split('/').at(-1) ?? id;
}

/** `Greeter.greet`, or the class itself. */
export function memberName(id: string, found: NodeDescription | null | undefined): string {
  if (!found) {
    const arrow = id.indexOf('->');
    return arrow < 0 ? rawName(id) : `${rawName(id.slice(0, arrow))}.${rawName(id)}`;
  }
  return id.includes('->') ? `${found.owner}.${found.name}` : found.owner;
}

/** A mark's member in its class's group: `greet(String)`. */
export function rowName(id: string, found: NodeDescription | null): string {
  if (!found) return memberName(id, found);
  if (!id.includes('->')) return strings.marks.classItself(found.owner);
  const owner = found.owner === found.top ? '' : `${found.owner.slice(found.top.length + 1)}.`;
  return `${owner}${found.name}${found.params ?? ''}`;
}
