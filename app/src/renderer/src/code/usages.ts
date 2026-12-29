import type { CodeAnnotation, TreeNode, UsagePlace } from "@shared/protocol";
import type { UsageTarget } from "./code-model";

/** A search for usages, as the code asks for it (S2-04). */
export interface UsagesRequest {
  readonly target: UsageTarget;
  /** A local's usages, found in the code on screen; null for anything the engine searches. */
  readonly local: {
    readonly classNode: TreeNode;
    readonly places: readonly UsagePlace[];
  } | null;
  /** The same search run again after a rename (S3-01): the focus stays where it is. */
  readonly again?: boolean;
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
  | { readonly kind: "starting" }
  | {
      readonly kind: "searching";
      readonly done: number;
      readonly total: number;
    }
  | { readonly kind: "done"; readonly total: number }
  | { readonly kind: "stopped"; readonly done: number; readonly total: number }
  | { readonly kind: "failed"; readonly error: string };

/** Usages in the order of the classes, the code's order within each: groups come in any order. */
export function sortGroups(
  groups: readonly UsageGroup[],
  order: readonly string[],
): UsageGroup[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...groups].sort(
    (a, b) => (rank.get(a.classNode.id) ?? 0) - (rank.get(b.classNode.id) ?? 0),
  );
}

/**
 * Where the smali of a class first uses a symbol, from its annotations (#100): the symbol itself,
 * else a class inside it, or the method of a parent through which it is called. 0 if nowhere.
 */
export function firstUse(annotations: readonly CodeAnnotation[], nodeId: string): number {
  const uses = annotations.filter(([, , , , declaration]) => !declaration);
  const arrow = nodeId.indexOf('->');
  const near = (id: string) =>
    arrow < 0 ? id.startsWith(`${nodeId.slice(0, -1)}$`) : id.endsWith(nodeId.slice(arrow));
  const use = uses.find(([, , , id]) => id === nodeId) ?? uses.find(([, , , id]) => near(id));
  return use?.[0] ?? 0;
}

/** How many usages there are in all. */
export function countPlaces(groups: readonly UsageGroup[]): number {
  return groups.reduce((n, g) => n + g.places.length, 0);
}

/**
 * A search that ends before its time: what it had done stays. Stopped while it was starting, it
 * had searched nothing; a search already over keeps its end.
 */
export function stoppedFrom(progress: UsagesProgress): UsagesProgress {
  switch (progress.kind) {
    case "starting":
      return { kind: "stopped", done: 0, total: 0 };
    case "searching":
      return { kind: "stopped", done: progress.done, total: progress.total };
    default:
      return progress;
  }
}

/**
 * Whether a local's usages, read from the code of `classId`, are left with positions of before a
 * rename: its class changed, and it is not the one whose code is brought up to date in place.
 */
export function lostLocal(
  classId: string,
  changed: ReadonlySet<string>,
  onScreen: string | null,
): boolean {
  return changed.has(classId) && classId !== onScreen;
}
