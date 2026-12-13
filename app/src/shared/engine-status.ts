import type { EngineInfo } from './protocol';

/** Engine state as the main process sees it; sent to the renderer over IPC. */
export type EngineStatus =
  | { readonly state: 'stopped' }
  | { readonly state: 'starting' }
  | { readonly state: 'ready'; readonly engine: EngineInfo }
  | {
      readonly state: 'crashed';
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly stderrTail: readonly string[];
    }
  /** Major protocol versions differ: the engine is not started (ADR-0001). */
  | { readonly state: 'incompatible'; readonly message: string }
  /** The engine could not be launched at all (no Java, not built, no answer). */
  | { readonly state: 'unavailable'; readonly message: string };

export const IpcChannels = {
  engineStatus: 'engine:status',
  engineRestart: 'engine:restart',
  engineStatusChanged: 'engine:status-changed',
} as const;
