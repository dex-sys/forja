/** IPC channels of the trace of a value (S3-16; main ↔ renderer). */
export const TraceChannels = {
  start: 'trace:start',
  more: 'trace:more',
  close: 'trace:close',
  place: 'trace:place',
  expand: 'trace:expand',
  export: 'trace:export',
} as const;

/** How saving an exported trace (S3-19) ended. A failed write rejects. */
export type TraceExportAnswer = 'saved' | 'cancelled';

/**
 * The graph so far, for the renderer. `graph` is a TraceResult as text: thousands of functions,
 * copied one by one into the window, stopped it for 100 ms (RNF-01). The drawing worker reads it.
 */
export interface TraceSlice {
  readonly trace: number;
  readonly done: boolean;
  readonly graph: string;
}

/**
 * A trace's answer for the renderer. An error crosses IPC without its code, so the two that the
 * view words itself travel as values: the value is not in the bytecode, or the trace is gone.
 */
export type TraceAnswer = TraceSlice | { readonly failed: 'notFound' | 'lost' };
