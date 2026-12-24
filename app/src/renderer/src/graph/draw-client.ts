// One worker for the app, made at the first drawing and reused (S3-16).
import type { DrawRequest } from './draw.worker';
import type { Drawing } from './model';
import type { Drawer } from './trace-store';

interface Waiting {
  readonly resolve: (drawing: Drawing) => void;
  readonly reject: (error: Error) => void;
}

const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let count = 0;

function start(): Worker {
  const made = new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = (e: MessageEvent<{ request: number; drawing: string }>) => {
    const { request } = e.data;
    const drawing = JSON.parse(e.data.drawing) as Drawing;
    // Reading a big drawing takes a while, and showing it too: not in the same task.
    setTimeout(() => {
      // An answer nobody waits for is dropped.
      waiting.get(request)?.resolve(drawing);
      waiting.delete(request);
    }, 0);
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

export const drawInWorker: Drawer = (graph, filter) =>
  new Promise((resolve, reject) => {
    worker ??= start();
    const request = ++count;
    waiting.set(request, { resolve, reject });
    const message: DrawRequest = { request, graph, filter };
    worker.postMessage(message);
  });
