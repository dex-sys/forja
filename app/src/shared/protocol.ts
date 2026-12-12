// Protocol between the app and the engine. Mirrors engine/protocol (forja.protocol);
// protocol-mirror.test.ts checks that both sides agree.

export interface ProtocolVersion {
  readonly major: number;
  readonly minor: number;
}

/** The version this app speaks. Must match ProtocolVersion.CURRENT in the engine. */
export const PROTOCOL_VERSION: ProtocolVersion = { major: 0, minor: 1 };

const FORMAT = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

/** Parses `MAJOR.MINOR`; throws `RangeError` if the format is invalid. */
export function parseProtocolVersion(text: string): ProtocolVersion {
  const m = FORMAT.exec(text);
  if (!m) throw new RangeError(`Invalid protocol version: '${text}'`);
  return { major: Number(m[1]), minor: Number(m[2]) };
}

export function formatProtocolVersion(v: ProtocolVersion): string {
  return `${v.major}.${v.minor}`;
}

/** Two endpoints are compatible when they share the major version. */
export function isCompatible(a: ProtocolVersion, b: ProtocolVersion): boolean {
  return a.major === b.major;
}

/** JSON-RPC method and notification names (forja.protocol.Methods). */
export const Methods = {
  initialize: 'initialize',
  shutdown: 'shutdown',
  exit: 'exit',
  progress: '$/progress',
  cancelRequest: '$/cancelRequest',
} as const;

/** JSON-RPC error codes (forja.protocol.ErrorCodes). */
export const ErrorCodes = {
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  ServerNotInitialized: -32002,
  ProtocolMismatch: -32010,
  RequestCancelled: -32800,
} as const;

export interface ClientInfo {
  readonly name: string;
  readonly version: string;
}

export interface InitializeParams {
  readonly protocolVersion: string;
  readonly client?: ClientInfo;
}

export interface EngineInfo {
  readonly version: string;
  readonly javaVersion: string;
  readonly pid: number;
}

export interface InitializeResult {
  readonly protocolVersion: string;
  readonly engine: EngineInfo;
}

export interface WorkDoneProgress {
  readonly kind: 'begin' | 'report' | 'end';
  readonly title?: string;
  readonly message?: string;
  readonly percentage?: number;
}

export interface ProgressParams {
  readonly token: string;
  readonly value: WorkDoneProgress;
}
