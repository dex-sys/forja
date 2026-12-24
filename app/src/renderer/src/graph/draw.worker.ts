// Makes the drawings, and the documents they are exported to, away from the window (S3-16,
// RNF-01): draw-client.ts asks.
import type { ClassCallsResult, TraceResult } from '@shared/protocol';
import { buildCalls, type CallsFilter } from './calls-model';
import { buildEgo, type EgoInput } from './ego-model';
import { exportHtml, type About } from './export';
import type { Filter } from './filter';
import { buildFlow } from './flow-model';
import type { MethodCfgResult } from '@shared/protocol';
import { buildDrawing } from './model';
import { makePicture, type Picture, type PictureSource } from './picture';
import type { PictureFormat } from '@shared/picture';

/** The flow graph of a method (S2-17): a MethodCfgResult, as text. */
export interface FlowRequest {
  readonly request: number;
  readonly flow: string;
}

/** The calls of a class (S2-18): a ClassCallsResult, as text. */
export interface CallsRequest {
  readonly request: number;
  readonly calls: string;
  readonly filter: CallsFilter;
  /** The unfolded classes' boxes. */
  readonly open: ReadonlySet<string>;
}

/** The calls around a function (S2-19): the functions on screen. */
export interface EgoRequest {
  readonly request: number;
  readonly ego: EgoInput;
}

/** A graph as an image (S2-19). */
export interface PictureRequest {
  readonly request: number;
  readonly picture: PictureSource;
  readonly format: PictureFormat;
}

export type PictureAnswer = { readonly request: number } & (Picture | { readonly error: string });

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

type Asked = DrawRequest | FlowRequest | CallsRequest | EgoRequest | PictureRequest;

self.onmessage = (e: MessageEvent<Asked>) => {
  if ('picture' in e.data) {
    const { request, picture, format } = e.data;
    void makePicture(picture, format).then(
      (made) => {
        self.postMessage({ request, ...made } satisfies PictureAnswer);
      },
      (error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        self.postMessage({ request, error: why } satisfies PictureAnswer);
      },
    );
    return;
  }
  if ('ego' in e.data) {
    const text = JSON.stringify(buildEgo(e.data.ego));
    self.postMessage({ request: e.data.request, text } satisfies DrawAnswer);
    return;
  }
  if ('calls' in e.data) {
    const { calls, filter, open } = e.data;
    const text = JSON.stringify(buildCalls(JSON.parse(calls) as ClassCallsResult, filter, open));
    self.postMessage({ request: e.data.request, text } satisfies DrawAnswer);
    return;
  }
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
