// The open project as the main process sees it, and the recent files: sent to the renderer.
import type { OpenPhaseCode, ProjectSummary, TreeNode } from './protocol';

/** Why an open failed; the renderer picks the title, the message says what happened. */
export type OpenFailureReason =
  /** The file is missing, unreadable, a folder, or not a kind of file Forja opens. */
  | 'unreadable'
  /** The engine could not open it: not an Android app, damaged, or an internal error. */
  | 'engine'
  /** The engine stopped (or could not start) while opening. */
  | 'engineStopped';

export interface OpenFailure {
  readonly name: string;
  readonly reason: OpenFailureReason;
  readonly message: string;
}

export type ProjectState =
  | { readonly kind: 'none'; readonly failure?: OpenFailure }
  | {
      readonly kind: 'opening';
      readonly path: string;
      readonly name: string;
      /** `null` until the engine reports its first phase (also while it starts). */
      readonly phase: OpenPhaseCode | null;
      /** When the open started, in ms since the epoch (for the elapsed time). */
      readonly startedAt: number;
      /** Cancel was asked for: the engine is being restarted. */
      readonly cancelling: boolean;
    }
  | {
      readonly kind: 'open';
      readonly path: string;
      readonly project: ProjectSummary;
      readonly roots: readonly TreeNode[];
      /** Another file was refused before reaching the engine: this project stays open. */
      readonly failure?: OpenFailure;
    };

/** A recently opened file, as the welcome screen shows it. */
export interface RecentFile {
  /** Absolute path: what opening it again sends back. */
  readonly path: string;
  readonly name: string;
  /** The folder, with the home folder shortened to `~`. */
  readonly folder: string;
  readonly sizeBytes: number;
  readonly classCount: number;
  /** Last opened, in ms since the epoch. */
  readonly openedAt: number;
  /** The file is no longer there (or not readable). */
  readonly missing: boolean;
}

export const ProjectChannels = {
  state: 'project:state',
  stateChanged: 'project:state-changed',
  openDialog: 'project:open-dialog',
  /** A file the user dropped or picked; the path comes from the preload, never from the page. */
  open: 'project:open',
  /** A file of the recent list, and only one of them. */
  openRecent: 'project:open-recent',
  cancelOpen: 'project:cancel-open',
  recents: 'recents:list',
  removeRecent: 'recents:remove',
  recentsChanged: 'recents:changed',
} as const;
