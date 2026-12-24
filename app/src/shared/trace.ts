import type { TraceResult } from './protocol';

/** IPC channels of the trace of a value (S3-16; main ↔ renderer). */
export const TraceChannels = {
  start: 'trace:start',
  more: 'trace:more',
  close: 'trace:close',
  place: 'trace:place',
  expand: 'trace:expand',
} as const;

/**
 * A trace's answer for the renderer. An error crosses IPC without its code, so the two that the
 * view words itself travel as values: the value is not in the bytecode, or the trace is gone.
 */
export type TraceAnswer = TraceResult | { readonly failed: 'notFound' | 'lost' };
