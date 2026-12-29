/** IPC channels of the class tree (main ↔ renderer). */
export const TreeChannels = {
  children: 'tree:children',
  filter: 'tree:filter',
} as const;

/** Longest filter the engine takes (ProjectService.MAX_FILTER_QUERY). */
export const MAX_FILTER_QUERY = 200;

/**
 * Longest node id the app sends. They come from the engine and go back as they came: an APK may
 * have names of any length, and the id of a method has all its types.
 */
export const MAX_NODE_ID = 4_000_000;
