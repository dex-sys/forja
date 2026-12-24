// Makes the drawings away from the window (S3-16, RNF-01): draw-client.ts asks.
import type { TraceResult } from '@shared/protocol';
import type { Filter } from './filter';
import { buildDrawing } from './model';

export interface DrawRequest {
  readonly request: number;
  /** A TraceResult, as text. */
  readonly graph: string;
  readonly filter: Filter;
}

self.onmessage = (e: MessageEvent<DrawRequest>) => {
  const { request, graph, filter } = e.data;
  const drawing = buildDrawing(JSON.parse(graph) as TraceResult, filter);
  // As text: with thousands of functions the window reads it several times faster than objects.
  self.postMessage({ request, drawing: JSON.stringify(drawing) });
};
