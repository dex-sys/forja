// The strings table (S2-11; main ↔ renderer).

/** IPC channels of the strings table. */
export const TableChannels = {
  strings: 'table:strings',
  cancel: 'table:cancel',
  hermes: 'table:hermes',
  summary: 'table:summary',
} as const;

/** A language's qualifier is a part of a folder's name. */
export const MAX_LOCALE = 100;
/** The engine gives no more rows of a language than this (StringsTable.MAX_ROWS). */
export const MAX_STRING_ROWS = 200_000;
/** A resource's node id is its path in the APK: a ZIP holds names of up to 65,535 bytes. */
export const MAX_RESOURCE_ID = 70_000;
