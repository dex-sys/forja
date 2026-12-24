// The open project's engine as the parts of the window see it (S3-11).
import { createContext, useContext } from 'react';
import { ENGINE_STOPPED } from '@shared/project';
import { ipcErrorMessage } from '../ipc';

export interface EngineLife {
  /** False while the engine is stopped or reopening the project. */
  readonly ready: boolean;
  /** Grows each time the engine is back: what failed without it is asked again. */
  readonly life: number;
}

export const EngineContext = createContext<EngineLife>({ ready: true, life: 0 });

export const useEngine = (): EngineLife => useContext(EngineContext);

/** Whether a request failed because the engine is stopped. */
export const engineStopped = (e: unknown): boolean => ipcErrorMessage(e) === ENGINE_STOPPED;
