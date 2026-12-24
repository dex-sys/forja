// The flow graph of a method (S2-17; main ↔ renderer).
import type { FlowLine } from './protocol';

/** IPC channels of the flow graph. */
export const FlowChannels = {
  get: 'flow:get',
  cancel: 'flow:cancel',
} as const;

/** The most blocks of an answer (MethodFlow.MAX_BLOCKS). */
export const FLOW_MAX_BLOCKS = 1000;

export type FlowView = FlowLine['view'];

/**
 * The answer for the renderer: `graph` is a MethodCfgResult as text, read by the drawing worker
 * (RNF-01). An error crosses IPC without its code, so "no code to draw" travels as a value.
 */
export type FlowAnswer =
  | { readonly graph: string }
  | { readonly failed: 'noCode'; readonly reason: string };
