// "About Forja" (S3-10, RF-52): the versions and the licence inventory, asked of the main process.

export const AboutChannels = {
  info: 'about:info',
  licences: 'about:licences',
  licence: 'about:licence',
  showInFolder: 'about:show-in-folder',
} as const;

/** The versions on this computer: no user name, host name or path. */
export interface AboutInfo {
  readonly forja: string;
  /** Nothing while the engine is not running. */
  readonly engine: string | null;
  /** The open project's, else the one the licence inventory lists. */
  readonly jadx: string | null;
  readonly java: string | null;
  readonly electron: string;
  readonly chromium: string;
  readonly node: string;
  readonly system: string;
}

export type LicenceGroup = 'forja' | 'app' | 'font' | 'engine' | 'jre' | 'electron';

export interface LicenceComponent {
  readonly id: string;
  readonly group: LicenceGroup;
  readonly name: string;
  readonly version: string | null;
  readonly licence: string | null;
  /** A file too big to show here, which ships beside the app: its name. */
  readonly shippedAs?: string;
}
