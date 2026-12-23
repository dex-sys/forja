// Runs the layout away from the window (S3-16, RNF-01): layout-client.ts asks.
import { layoutGraph, type LayoutEdge, type LayoutNode, type LayoutOptions } from './layout';

export interface LayoutRequest {
  readonly request: number;
  readonly nodes: readonly LayoutNode[];
  readonly edges: readonly LayoutEdge[];
  readonly options: LayoutOptions;
}

self.onmessage = (e: MessageEvent<LayoutRequest>) => {
  const { request, nodes, edges, options } = e.data;
  self.postMessage({ request, layout: layoutGraph(nodes, edges, options) });
};
