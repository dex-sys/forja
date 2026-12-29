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
  readonly message: Asked;
  readonly resolve: (answer: DrawAnswer | PictureAnswer) => void;
  readonly reject: (error: Error) => void;
}

/** What is asked for, in order. The worker has only the first: the rest can be taken back. */
const queue: Waiting[] = [];
let drawing: Waiting | null = null;
let worker: Worker | null = null;
let count = 0;

function start(): Worker {
  const made = new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = (e: MessageEvent<DrawAnswer | PictureAnswer>) => {
    drawing?.resolve(e.data);
    drawing = null;
    next();
  };
  // It did not load, or it threw: whoever waits hears it, and the next drawing gets a new one.
  made.onerror = () => {
    drawing?.reject(new Error('The graph could not be drawn.'));
    stop();
    next();
  };
  return made;
}

/** The worker cannot leave a drawing halfway: it ends, and the next drawing has a new one. */
function stop(): void {
  worker?.terminate();
  worker = null;
  drawing = null;
}

function next(): void {
  if (drawing) return;
  drawing = queue.shift() ?? null;
  if (!drawing) return;
  worker ??= start();
  worker.postMessage({ request: ++count, ...drawing.message });
}

type Asked =
  | Omit<DrawRequest, 'request'>
  | Omit<FlowRequest, 'request'>
  | Omit<CallsRequest, 'request'>
  | Omit<EgoRequest, 'request'>
  | Omit<PictureRequest, 'request'>;

/** `signal` stops it: nobody waits for the drawing any more, and the others must not (#197). */
const post = (message: Asked, signal?: AbortSignal) =>
  new Promise<DrawAnswer | PictureAnswer>((resolve, reject) => {
    const cancelled = () => new Error('The drawing was cancelled.');
    if (signal?.aborted) {
      reject(cancelled());
      return;
    }
    const onAbort = () => {
      reject(cancelled());
      const at = queue.indexOf(asked);
      if (at >= 0) queue.splice(at, 1);
      else if (drawing === asked) {
        stop();
        next();
      }
    };
    const over = () => signal?.removeEventListener('abort', onAbort);
    const asked: Waiting = {
      message,
      resolve: (answer) => {
        over();
        resolve(answer);
      },
      reject: (error) => {
        over();
        reject(error);
      },
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    queue.push(asked);
    next();
  });

const ask = async (message: Exclude<Asked, { picture: unknown }>, signal?: AbortSignal) =>
  ((await post(message, signal)) as DrawAnswer).text;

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
  draw: async (graph, signal) => {
    const drawing = JSON.parse(await ask({ flow: graph }, signal)) as FlowDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};

/** The calls graphs (S2-18), on the same worker. */
export const callsInWorker: CallsDrawer = {
  draw: async (graph, filter, open, signal) => {
    const drawing = JSON.parse(await ask({ calls: graph, filter, open }, signal)) as CallsDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};

/** The call graphs (S2-19), on the same worker. */
export const egoInWorker: EgoDrawer = {
  draw: async (input, signal) => {
    const drawing = JSON.parse(await ask({ ego: input }, signal)) as EgoDrawing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    return drawing;
  },
};
