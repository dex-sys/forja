// The call graph of a class (S2-18; main ↔ renderer).

/** IPC channels of the calls. */
export const CallsChannels = {
  get: 'calls:get',
  cancel: 'calls:cancel',
} as const;

/** The most functions of an answer (Calls.MAX_NODES). */
export const CALLS_MAX = 1500;

/** The answer for the renderer: `graph` is a ClassCallsResult as text, read by the drawing worker. */
export interface CallsAnswer {
  readonly graph: string;
}
