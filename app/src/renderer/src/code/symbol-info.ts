// What the tip of a symbol says (S2-13). Pure. The names come from the APK: every line leaves here
// with what cannot be seen spelled out, and cut.
import type { CodeAnnotation, NodeDescription } from '@shared/protocol';
import { strings } from '../strings';
import { codeLabel, plainText } from '../ui/odd-chars';
import { declarationOf } from './code-model';

/** The longest line: a hostile name can have thousands of characters. */
export const MAX_LINE = 500;

// eslint-disable-next-line no-control-regex -- exactly the ASCII ones
const CONTROLS = /[\x00-\x1f\x7f]/g;

/** What is kept before a variable's name when its line is cut: its type fits. */
const BEFORE_NAME = 100;

/** One line, safe to paint as text: a line break in a name would pass for another line. */
function line(text: string): string {
  // The start is enough for the cut, and spelling out only makes it longer.
  const plain = plainText(text.slice(0, MAX_LINE + 1)).replace(CONTROLS, (c) =>
    codeLabel(c.charCodeAt(0)),
  );
  return plain.length > MAX_LINE ? `${plain.slice(0, MAX_LINE)}…` : plain;
}

/**
 * The name a symbol has in the APK, from its id: `La/B$C;->f:I` is `a.B$C.f`. A constructor or a
 * static initializer has its class's.
 */
export function apkName(id: string): string {
  const arrow = id.indexOf('->');
  const cls = (arrow < 0 ? id : id.slice(0, arrow))
    .replace(/^L/, '')
    .replace(/;$/, '')
    .replaceAll('/', '.');
  if (arrow < 0) return cls;
  const member = id.slice(arrow + 2).replace(/[(:].*$/s, '');
  return member === '<init>' || member === '<clinit>' ? cls : `${cls}.${member}`;
}

/** The name the app shows for it, to compare with the APK's. */
function shownName({ id, kind, name, owner, pkg }: NodeDescription): string {
  const cls = pkg === '' ? owner : `${pkg}.${owner}`;
  const member = id.includes('->') && kind !== 'constructor' && kind !== 'initializer';
  return member ? `${cls}.${name}` : cls;
}

/** jadx writes `Outer.Inner` for the `Outer$Inner` of the APK: that is not another name. */
const sameName = (a: string, b: string) => a.replaceAll('$', '.') === b.replaceAll('$', '.');

/**
 * A class, method or field: its signature, and its name in the APK if the app shows another.
 *
 * @param name as the code writes it
 * @param found null if the engine could not say
 */
export function linesOf(name: string, id: string, found: NodeDescription | null): string[] {
  const original = apkName(id);
  const inApk = line(strings.code.symbol.inApk(original));
  if (!found) return [line(name), inApk, strings.code.symbol.noSignature];
  const signature = line(found.signature);
  return sameName(shownName(found), original) ? [signature] : [signature, inApk];
}

/** A parameter or variable: the line that declares it, and which one it is. */
export function localLines(
  code: string,
  annotations: readonly CodeAnnotation[],
  nodeId: string,
): string[] | null {
  const at = declarationOf(annotations, nodeId);
  if (!at) return null;
  let start = code.lastIndexOf('\n', at.from - 1) + 1;
  const number = code.slice(0, start).split('\n').length;
  const end = code.indexOf('\n', at.from);
  while (code[start] === ' ') start++;
  // Too long to fit up to the name: from a little before it.
  const cut = at.to - start > MAX_LINE;
  if (cut) start = at.from - BEFORE_NAME;
  const text = code.slice(start, end < 0 ? code.length : end).trimEnd();
  return [(cut ? '…' : '') + line(text), strings.code.symbol.declaredOn(number)];
}
