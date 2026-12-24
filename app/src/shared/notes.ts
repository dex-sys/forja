// Notes on the code (S3-05; main ↔ renderer): what the engine says of them.

/** IPC channels of what the engine says about notes. */
export const NoteChannels = {
  anchor: 'notes:anchor',
  places: 'notes:places',
  describe: 'notes:describe',
  cancel: 'notes:cancel',
} as const;
