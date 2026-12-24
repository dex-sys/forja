// One worker for the app, made at the first drawing and reused (S3-16).
import type { CallsDrawing } from './calls-model';
import type { CallsDrawer } from './calls-store';
import type {
  CallsRequest,
  DrawAnswer,
  DrawRequest,
  EgoRequest,
  FlowRequest,
  PictureAnswer,
  PictureRequest,
} from './draw.worker';
import type { EgoDrawing } from './ego-model';
import type { EgoDrawer } from './ego-store';
import type { Picture, PictureSource } from './picture';
import type { PictureFormat } from '@shared/picture';
import type { FlowDrawing } from './flow-model';
import type { FlowDrawer } from './flow-store';
import type { Drawing } from './model';
import type { Drawer } from './trace-store';

interface Waiting {
  readonly resolve: (answer: DrawAnswer | PictureAnswer) => void;
  readonly reject: (error: Error) => void;
}

const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let count = 0;

function start(): Worker {
  const made = new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = (e: MessageEvent<DrawAnswer | PictureAnswer>) => {
    // An answer nobody waits for is dropped.
    waiting.get(e.data.request)?.resolve(e.data);
    waiting.delete(e.data.request);
  };
  // It did not load, or it threw: whoever waits hears it, and the next drawing gets a new one.
  made.onerror = () => {
    for (const w of waiting.values()) w.reject(new Error('The graph could not be drawn.'));
    waiting.clear();
    made.terminate();
    worker = null;
  };
  return made;
}

type Asked =
  | Omit<DrawRequest, 'request'>
  | Omit<FlowRequest, 'request'>
  | Omit<CallsRequest, 'request'>
  | Omit<EgoRequest, 'request'>
  | Omit<PictureRequest, 'request'>;

const post = (message: Asked) =>
  new Promise<DrawAnswer | PictureAnswer>((resolve, reject) => {
    worker ??= start();
    const request = ++count;
    waiting.set(request, { resolve, reject });
    worker.postMessage({ request, ...message });
  });

const ask = async (message: Exclude<Asked, { picture: unknown }>) =>
  ((await post(message)) as DrawAnswer).text;

/** The image of a graph (S2-19). */
export async function pictureInWorker(
  picture: PictureSource,
  format: PictureFormat,
): Promise<Picture> {
  const answer = (await post({ picture, format })) as PictureAnswer;
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

export const drawInWorker: Drawer = {
  draw: async (graph, filter) => {
    const drawing = JSON.parse(await ask({ graph, filter })) as Drawing;
    // Reading a big drawing takes a while, and showing it too: not in the same task.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
  document: (graph, filter, about) => ask({ graph, filter, about }),
};

/** The flow graphs (S2-17), on the same worker. */
export const flowInWorker: FlowDrawer = {
  draw: async (graph) => {
    const drawing = JSON.parse(await ask({ flow: graph })) as FlowDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};

/** The calls graphs (S2-18), on the same worker. */
export const callsInWorker: CallsDrawer = {
  draw: async (graph, filter, open) => {
    const drawing = JSON.parse(await ask({ calls: graph, filter, open })) as CallsDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};

/** The call graphs (S2-19), on the same worker. */
export const egoInWorker: EgoDrawer = {
  draw: async (input) => {
    const drawing = JSON.parse(await ask({ ego: input })) as EgoDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};
