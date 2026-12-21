import type { TreeNode } from '@shared/protocol';
import { classIdName, type CodeTarget } from './code-model';
import type { Visit } from './history';

/** The class that holds a definition or a usage, as the tree would hand it. */
export function classNodeOf(classId: string): TreeNode {
  return { id: classId, kind: 'class', name: classIdName(classId), hasChildren: false };
}

/**
 * A member of a class in the tree (S2-20): its class, at its declaration; null for anything else.
 * By its kind, not its id: a file of the APK (S2-10) may have `->` in its path.
 */
export function memberVisit(node: TreeNode): Visit<CodeTarget> | null {
  const member = node.kind === 'method' || node.kind === 'field' || node.kind === 'constant';
  const arrow = node.id.indexOf('->');
  if (!member || arrow < 0) return null;
  const classId = node.id.slice(0, arrow);
  return { node: classNodeOf(classId), target: { nodeId: node.id, classId, name: node.name } };
}
