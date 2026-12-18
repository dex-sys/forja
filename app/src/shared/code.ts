import type { TreeNode } from './protocol';

/** IPC channels of the code view (main ↔ renderer). */
export const CodeChannels = {
  classCode: 'code:class',
  /** Find usages (S2-04): start a search, search one class, stop. */
  usages: 'code:usages',
  usagesIn: 'code:usages-in',
  stopUsages: 'code:usages-stop',
} as const;

/** A search for usages that started: its number, and the classes to search one by one. */
export interface UsagesSearch {
  readonly search: number;
  readonly classes: readonly TreeNode[];
  /** Some uses may be missing (see UsagesResult.partial); searching everywhere finds them. */
  readonly partial: boolean;
}
