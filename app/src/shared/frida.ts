// Frida as the main process sees it (ADR-0008). The bridge itself is app/bridge/forja-frida.py.

/** Oldest Frida that works: 17 changed what a script finds, and how devices answer. */
export const MIN_FRIDA = 17;

export interface FridaInfo {
  readonly frida: string;
  readonly python: string;
  /** `Java` is there for the scripts: it comes with frida-tools. */
  readonly java: boolean;
}

export type FridaStatus =
  | { readonly state: 'stopped' }
  | { readonly state: 'starting' }
  | { readonly state: 'ready'; readonly info: FridaInfo }
  /** Not in this computer, older than `MIN_FRIDA`, or there and not working. */
  | {
      readonly state: 'unavailable';
      readonly reason: 'missing' | 'old' | 'broken';
      readonly message: string;
    }
  | {
      readonly state: 'crashed';
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly stderrTail: readonly string[];
    };

export interface FridaDevice {
  readonly id: string;
  readonly name: string;
}

export interface FridaDeviceInfo {
  /** `full` with a server; `jailed` without one: only apps with the gadget, or debuggable. */
  readonly access: 'full' | 'jailed';
  readonly arch: string;
  readonly system: string;
  readonly version: string;
  readonly apiLevel: number | null;
}

export interface FridaApp {
  readonly id: string;
  readonly name: string;
  /** 0 when it is not running. */
  readonly pid: number;
}

export interface FridaProcess {
  readonly pid: number;
  readonly name: string;
}

export const LOG_LEVELS = ['debug', 'info', 'warning', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

interface FromScript {
  readonly session: number;
  readonly script: number;
  /** It was longer than what is kept. */
  readonly cut: boolean;
}

/** What a script says. All of it is hostile text (RNF-18). */
export type FridaMessage =
  | (FromScript & { readonly kind: 'log'; readonly level: LogLevel; readonly text: string })
  | (FromScript & {
      readonly kind: 'send';
      /** What it sent, as JSON; empty if it sent nothing that can be read. */
      readonly json: string;
      /** The start of its binary part, in base64, and how many bytes it had. */
      readonly data: string | null;
      readonly dataSize: number;
    })
  | (FromScript & {
      readonly kind: 'error';
      readonly text: string;
      readonly stack: string;
      /** In the script as the user wrote it; null when it is not in it. */
      readonly line: number | null;
      readonly column: number | null;
    });

export type FridaEvent =
  | { readonly kind: 'message'; readonly message: FridaMessage }
  /** Messages lost here because they came too fast. */
  | { readonly kind: 'dropped'; readonly count: number }
  | {
      readonly kind: 'detached';
      readonly session: number;
      /** Frida's own: `process-terminated`, `device-lost`… */
      readonly reason: string;
      readonly crash: string | null;
    }
  /** A script that did not answer was cut short, to put a new version in its place. */
  | { readonly kind: 'interrupted'; readonly session: number; readonly script: number }
  | { readonly kind: 'devices-changed' };
