import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { type EngineStatus, IpcChannels } from '@shared/engine-status';
import { formatProtocolVersion, PROTOCOL_VERSION } from '@shared/protocol';

// Minimal, explicit API for the renderer; it grows story by story.
const api = {
  protocolVersion: formatProtocolVersion(PROTOCOL_VERSION),
  engine: {
    status: (): Promise<EngineStatus> =>
      ipcRenderer.invoke(IpcChannels.engineStatus) as Promise<EngineStatus>,
    restart: (): Promise<void> => ipcRenderer.invoke(IpcChannels.engineRestart) as Promise<void>,
    /** Subscribes to status changes; returns the unsubscribe function. */
    onStatus(listener: (status: EngineStatus) => void): () => void {
      const handler = (_event: IpcRendererEvent, status: EngineStatus) => {
        listener(status);
      };
      ipcRenderer.on(IpcChannels.engineStatusChanged, handler);
      return () => {
        ipcRenderer.removeListener(IpcChannels.engineStatusChanged, handler);
      };
    },
  },
} as const;

export type ForjaApi = typeof api;

contextBridge.exposeInMainWorld('forja', api);
