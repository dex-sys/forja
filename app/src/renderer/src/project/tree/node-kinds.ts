import { NodeIdPrefixes, type TreeNode } from '@shared/protocol';

/** The ids of the APK's files start so (S2-10). */
export const RESOURCE_PREFIX = NodeIdPrefixes.resourcePrefix;

/** Whether an id is one of the resources': the node that holds them, a folder or a file. */
export function isResourceId(id: string): boolean {
  return id.startsWith(RESOURCE_PREFIX);
}

/**
 * Whether a node only holds others, opened and closed but never shown in the editor: a package,
 * the resources, a folder. Classes, members and files open.
 */
export function isBranch(node: TreeNode): boolean {
  return node.kind === 'package' || node.kind === 'resources' || node.kind === 'folder';
}
