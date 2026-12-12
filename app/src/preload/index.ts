import { contextBridge } from 'electron';
import { formatProtocolVersion, PROTOCOL_VERSION } from '@shared/protocol';

// API mínima y explícita hacia el renderer; crece historia a historia.
const api = {
  protocolVersion: formatProtocolVersion(PROTOCOL_VERSION),
} as const;

export type ForjaApi = typeof api;

contextBridge.exposeInMainWorld('forja', api);
