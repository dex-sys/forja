// The Frida scripts of the open project between the window and the main process (S5-05).
import type { Script } from './project-file';

export const ScriptChannels = {
  list: 'scripts:list',
  add: 'scripts:add',
  write: 'scripts:write',
  rename: 'scripts:rename',
  enable: 'scripts:enable',
  approve: 'scripts:approve',
  remove: 'scripts:remove',
  restore: 'scripts:restore',
  /** Shows its file, to open it with another program. */
  show: 'scripts:show',
  /** Their folder changed: another program, or Forja itself. */
  changed: 'scripts:changed',
} as const;

/** What tells whether another program wrote a file. */
export interface ScriptStamp {
  readonly mtimeMs: number;
  readonly size: number;
}

export type ScriptProblem = 'missing' | 'link' | 'tooLarge' | 'notText' | 'unreadable';

export type ScriptRead =
  | { readonly text: string; readonly stamp: ScriptStamp }
  | { readonly problem: ScriptProblem };

/** A script of the project, and what its file says or why it cannot be used. */
export type ScriptState = Script &
  (
    | {
        readonly text: string;
        readonly stamp: ScriptStamp;
        /** The user wrote this text here, or said they had read it: only then may it run. */
        readonly approved: boolean;
      }
    | { readonly problem: ScriptProblem }
  );

/** `changed`: another program wrote it, or took it away. `taken`: there is one called so. */
export type ScriptRefusal = 'name' | 'taken' | 'tooLarge' | 'full' | 'changed' | 'failed';

export type ScriptAnswer =
  | { readonly script: ScriptState }
  | { readonly refused: ScriptRefusal; readonly detail?: string };
