// The open project as the main process sees it, and the recent files: sent to the renderer.
import type { Bookmark, Note, Rename, UiWork } from './project-file';
import type {
  JadxOptions,
  MethodSignatureResult,
  OpenPhaseCode,
  ProjectSummary,
  RenameRefusalReason,
  TreeNode,
} from './protocol';

/** Why an open failed; the renderer picks the title, the message says what happened. */
export type OpenFailureReason =
  /** The file is missing, unreadable, a folder, or not a kind of file Forja opens. */
  | 'unreadable'
  /** The engine could not open it: not an Android app, damaged, or an internal error. */
  | 'engine'
  /** The engine stopped (or could not start) while opening. */
  | 'engineStopped';

/** A method to hook, and the process it runs in if the Manifest gives it another than the main one. */
export type HookedMethod = MethodSignatureResult & { readonly process: string | null };

export interface OpenFailure {
  readonly name: string;
  readonly reason: OpenFailureReason;
  readonly message: string;
}

/** What a request says while the engine is stopped or reopening (S3-11). */
export const ENGINE_STOPPED = 'The engine is stopped. Restart it to go on.';
/** A class of the project's work that the APK does not have (S3-03). */
export const NOT_IN_APK = 'This class is not in this APK.';

/** Why the open project has no engine (S3-11). */
export interface EngineStop {
  /** How the process ended; not there if the user cancelled the reopening. */
  readonly exit?: { readonly exitCode: number | null; readonly signal: string | null };
  /** Crashes in a row, each within a minute of the last restart. */
  readonly crashes: number;
  /** The heap it had, if it ran out of it. */
  readonly outOfMemoryMb?: number;
  /** Why the last restart did not bring the project back. */
  readonly problem?: string;
}

export type ProjectState =
  | { readonly kind: 'none'; readonly failure?: OpenFailure }
  | {
      readonly kind: 'opening';
      readonly path: string;
      readonly name: string;
      /** `null` until the engine reports its first phase (also while it starts). */
      readonly phase: OpenPhaseCode | null;
      /** From 0 to 1; `null` until the engine can count something (#263). */
      readonly whole: number | null;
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
      /** What it was opened with (S3-07): restarting the engine keeps them. */
      readonly options?: JadxOptions | undefined;
      /** `ready` only while the engine holds this project; the window keeps it either way. */
      readonly engine: 'ready' | 'stopped' | 'reopening';
      /** How many times it has been reopened in a new engine. */
      readonly life: number;
      /** Why the engine is not ready. */
      readonly stop?: EngineStop | undefined;
      /** The reopening under way. */
      readonly reopening?:
        | { readonly phase: OpenPhaseCode | null; readonly startedAt: number }
        | undefined;
      /** Another file was refused before reaching the engine: this project stays open. */
      readonly failure?: OpenFailure | undefined;
      /** Which refusal `failure` is: it is sent again with every other change of the state. */
      readonly refusal?: number | undefined;
    };

/** Tells one open project from another, and from itself opened with other options: other code. */
export function projectKeyOf(project: Extract<ProjectState, { kind: 'open' }>): string {
  const { options: o } = project;
  const options = o ? [o.deobfuscation, o.commentsLevel, o.showInconsistentCode].join() : '';
  return `${project.path}\n${project.project.sha256}\n${options}`;
}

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
  /** Restarts the engine and opens the project on screen in it again (S3-11). */
  recover: 'project:recover',
  /** Opens the project on screen again, with the settings of now (S3-07). */
  reopen: 'project:reopen',
  recents: 'recents:list',
  removeRecent: 'recents:remove',
  recentsChanged: 'recents:changed',
  /** The project's work (S3-02): asked for once it is open, sent back as it changes. */
  work: 'project:work',
  workChanged: 'project:work-changed',
  /** Notes and bookmarks. Sent at once, unlike the tabs: one saved just before quitting is not lost. */
  marksChanged: 'project:marks-changed',
  /** Renames one symbol, or with a null name takes the name back (S3-01). */
  rename: 'project:rename',
  /** The main process asks for the work as it is now, before it saves it for good. */
  collect: 'project:collect',
  collected: 'project:collected',
  save: 'project:save',
  saveAs: 'project:save-as',
  retrySave: 'project:retry-save',
  cancelRename: 'project:cancel-rename',
  /** Names and comments of a jadx-gui project the user chooses (S3-13). */
  importJadx: 'project:import-jadx',
  fileState: 'project:file-state',
  fileStateChanged: 'project:file-state-changed',
} as const;

/** The open project's work. `session` goes back with each change, so none lands in another. */
export interface WorkAnswer {
  readonly session: number;
  readonly ui: UiWork;
  readonly notes: readonly Note[];
  readonly bookmarks: readonly Bookmark[];
  /** Entries of the file's notes, and bookmarks, that are not one; they stay in the file. */
  readonly unread: number;
  readonly unreadBookmarks: number;
  readonly renames: readonly Rename[];
  readonly unreadRenames: number;
}

/** What a rename did; `before` is the name the project had for the symbol, null for none. */
export type RenameAnswer =
  | {
      readonly name: string;
      readonly before: string | null;
      readonly changed: readonly string[];
      readonly family: readonly string[];
    }
  | {
      /** `full`: the project has as many renames as it can keep. */
      readonly refused: RenameRefusalReason | 'full';
      readonly detail?: string;
    };

/** Something to tell once. Another number is news, also with the same words. */
export interface Notice {
  readonly id: number;
  readonly text: string;
}

/** The open project's file, as the window shows it. Never a path. */
export interface FileState {
  /** `null` while there is no project file. */
  readonly session: number | null;
  /** The name of a project the user saved; `null` for the one in the profile. */
  readonly name: string | null;
  readonly status: 'saved' | 'pending' | 'saving' | 'failed' | 'conflict';
  readonly reason?: string;
  /** About the project that was opened; each is closed by itself. */
  readonly notices: readonly Notice[];
}

export const NO_FILE: FileState = { session: null, name: null, status: 'saved', notices: [] };
