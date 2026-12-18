import type { TreeNode, UsagePlace } from '@shared/protocol';
import type { UsageTarget } from './code-model';

/** A search for usages, as the code asks for it (S2-04). */
export interface UsagesRequest {
  readonly target: UsageTarget;
  /** A local's usages, found in the code on screen; null for anything the engine searches. */
  readonly local: { readonly classNode: TreeNode; readonly places: readonly UsagePlace[] } | null;
  /** Search every class, not only those jadx lists (after a partial result). */
  readonly everywhere?: boolean;
}

/** The usages found in one class. */
export interface UsageGroup {
  readonly classNode: TreeNode;
  readonly places: readonly UsagePlace[];
}

/** Where a search for usages is. */
export type UsagesProgress =
  | { readonly kind: 'starting' }
  | { readonly kind: 'searching'; readonly done: number; readonly total: number }
  | { readonly kind: 'done'; readonly total: number }
  | { readonly kind: 'stopped'; readonly done: number; readonly total: number }
  | { readonly kind: 'failed'; readonly error: string };

/** Usages in the order of the classes, the code's order within each: groups come in any order. */
export function sortGroups(groups: readonly UsageGroup[], order: readonly string[]): UsageGroup[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...groups].sort(
    (a, b) => (rank.get(a.classNode.id) ?? 0) - (rank.get(b.classNode.id) ?? 0),
  );
}

/** How many usages there are in all. */
export function countPlaces(groups: readonly UsageGroup[]): number {
  return groups.reduce((n, g) => n + g.places.length, 0);
}
