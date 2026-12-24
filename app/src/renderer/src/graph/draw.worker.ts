// Makes the drawings, and the documents they are exported to, away from the window (S3-16,
// RNF-01): draw-client.ts asks.
import type { TraceResult } from '@shared/protocol';
import { exportHtml, type About } from './export';
import type { Filter } from './filter';
import { buildFlow } from './flow-model';
import type { MethodCfgResult } from '@shared/protocol';
import { buildDrawing } from './model';

/** The flow graph of a method (S2-17): a MethodCfgResult, as text. */
export interface FlowRequest {
  readonly request: number;
  readonly flow: string;
}

export interface DrawRequest {
  readonly request: number;
  /** A TraceResult, as text. */
  readonly graph: string;
  readonly filter: Filter;
  /** For its document (S3-19) instead of its drawing. */
  readonly about?: About | undefined;
}

export interface DrawAnswer {
  readonly request: number;
  /** The drawing as text (with thousands of functions the window reads it several times faster
   * than objects), or the document. */
  readonly text: string;
}

self.onmessage = (e: MessageEvent<DrawRequest | FlowRequest>) => {
  if ('flow' in e.data) {
    const text = JSON.stringify(buildFlow(JSON.parse(e.data.flow) as MethodCfgResult));
    self.postMessage({ request: e.data.request, text } satisfies DrawAnswer);
    return;
  }
  const { request, graph, filter, about } = e.data;
  const drawing = buildDrawing(JSON.parse(graph) as TraceResult, filter);
  const text = about ? exportHtml(drawing, about) : JSON.stringify(drawing);
  const answer: DrawAnswer = { request, text };
  self.postMessage(answer);
};
