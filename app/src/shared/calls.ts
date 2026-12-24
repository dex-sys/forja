// The call graphs (S2-18 of a class, S2-19 around a function; main ↔ renderer).

/** IPC channels of the calls. */
export const CallsChannels = {
  get: 'calls:get',
  around: 'calls:around',
  cancel: 'calls:cancel',
} as const;

/** The most functions of an answer (Calls.MAX_NODES). */
export const CALLS_MAX = 1500;

/** The most functions of a graph opened by hand, and what one opening adds (Calls.java). */
export const AROUND_MAX = 500;
export const AROUND_MORE = 25;

/** The answer for the renderer: `graph` is the engine's result as text. */
export interface CallsAnswer {
  readonly graph: string;
}
