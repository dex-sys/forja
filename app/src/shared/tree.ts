/** IPC channels of the class tree (main ↔ renderer). */
export const TreeChannels = {
  children: 'tree:children',
  filter: 'tree:filter',
} as const;

/** Longest filter the engine takes (ProjectService.MAX_FILTER_QUERY). */
export const MAX_FILTER_QUERY = 200;

/** Longest node id the app sends: ids are type descriptors, far below this. */
export const MAX_NODE_ID = 4096;
