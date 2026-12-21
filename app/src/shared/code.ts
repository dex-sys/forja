import type { TreeNode } from './protocol';

/** IPC channels of the code view (main ↔ renderer). */
export const CodeChannels = {
  classCode: 'code:class',
  /** The smali of a class (S2-09). */
  classSmali: 'code:smali',
  /** A file of the APK's resources (S2-10). */
  resourceContent: 'code:resource',
  /** Find usages (S2-04): start a search, search one class, stop. */
  usages: 'code:usages',
  usagesIn: 'code:usages-in',
  stopUsages: 'code:usages-stop',
  /** Go to class or symbol (S2-05). */
  symbols: 'code:symbols',
} as const;

/** Longest query symbols/search takes (ProjectService.MAX_SYMBOL_QUERY). */
export const MAX_SYMBOL_QUERY = 64;

/** A search for usages that started: its number, and the classes to search one by one. */
export interface UsagesSearch {
  readonly search: number;
  readonly classes: readonly TreeNode[];
  /** Some uses may be missing (see UsagesResult.partial); searching everywhere finds them. */
  readonly partial: boolean;
}
