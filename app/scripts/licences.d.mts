// The types of licences.mjs, for its tests.

export interface LicencePart {
  /** Relative to the licenses folder. */
  file: string;
  from: number;
  to: number;
}

export interface LicenceEntry {
  id: string;
  group: 'forja' | 'app' | 'font' | 'engine';
  name: string;
  version: string | null;
  licence: string;
  parts: LicencePart[];
}

export const ALLOWED_LICENCES: readonly string[];
export const RULE: string;
export function licenceAllowed(expression: unknown): boolean;
export function joinEntries(
  header: string,
  entries: readonly string[],
): { text: string; spans: { from: number; to: number }[] };
export function engineComponents(
  notices: string,
  lengths: { licence: number; jadxNotice: number },
): LicenceEntry[];
export function missingFromIndex(
  packages: readonly { name: string; version: string }[],
  components: readonly { id: string; group: string }[],
): string[];
