import type { TreeNode } from './protocol';

/** IPC channels of the code view (main ↔ renderer). */
export const CodeChannels = {
  classCode: 'code:class',
  /** How far the class on its way to the screen is (#263), from the main process. */
  classProgress: 'code:class-progress',
  /** The smali of a class (S2-09). */
  classSmali: 'code:smali',
  /** The same, to find a place in it (#100): what is on screen goes on. */
  smaliBeside: 'code:smali-beside',
  /** A method as a Frida script names it (S3-06). */
  signature: 'code:signature',
  /** A file of the APK's resources (S2-10). */
  resourceContent: 'code:resource',
  /** Find usages (S2-04): start a search, search one class, stop. */
  usages: 'code:usages',
  usagesIn: 'code:usages-in',
  stopUsages: 'code:usages-stop',
  /** Go to class or symbol (S2-05). */
  symbols: 'code:symbols',
  /** Global search (S2-07): start one, ask for names, search a range of text, stop. */
  searchStart: 'code:search-start',
  searchNames: 'code:search-names',
  searchText: 'code:search-text',
  searchStop: 'code:search-stop',
  /** The Unicode names of some characters (S2-21). */
  characters: 'code:characters',
} as const;

/** How far a class being decompiled is, as asked for: from 0 to 1. */
export interface ClassProgress {
  readonly classId: string;
  readonly whole: number;
}

/** Longest query of global search, and the most items one request of text covers. */
export const MAX_SEARCH_QUERY = 512;
export const SEARCH_RANGE = 256;
/** A search ends by itself once it has this many places. */
export const MAX_PLACES = 10_000;

/** Longest query symbols/search takes (ProjectService.MAX_SYMBOL_QUERY). */
export const MAX_SYMBOL_QUERY = 64;

/** Most code points one request of names takes (TextService.MAX_CODE_POINTS). */
export const MAX_CODE_POINTS = 64;

/** A search for usages that started: its number, and the classes to search one by one. */
export interface UsagesSearch {
  readonly search: number;
  readonly classes: readonly TreeNode[];
  /** Some uses may be missing (see UsagesResult.partial); searching everywhere finds them. */
  readonly partial: boolean;
  /** The ids of the classes whose bytecode uses it, whatever their Java says. */
  readonly used: readonly string[];
}
