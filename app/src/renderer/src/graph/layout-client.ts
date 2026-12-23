// One worker for the app, made at the first layout and reused (S3-16).
import type { Layout } from './layout';
import type { LayoutRequest } from './layout.worker';
import type { LayoutRunner } from './model';

interface Waiting {
  readonly resolve: (layout: Layout) => void;
  readonly reject: (error: Error) => void;
}

const waiting = new Map<number, Waiting>();
let worker: Worker | null = null;
let count = 0;

function start(): Worker {
  const made = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = (e: MessageEvent<{ request: number; layout: Layout }>) => {
    // An answer nobody waits for is dropped.
    waiting.get(e.data.request)?.resolve(e.data.layout);
    waiting.delete(e.data.request);
  };
  // It did not load, or it threw: whoever waits hears it, and the next layout gets a new one.
  made.onerror = () => {
    for (const w of waiting.values()) w.reject(new Error('The graph could not be laid out.'));
    waiting.clear();
    made.terminate();
    worker = null;
  };
  return made;
}

export const layoutInWorker: LayoutRunner = (nodes, edges, options) =>
  new Promise((resolve, reject) => {
    worker ??= start();
    const request = ++count;
    waiting.set(request, { resolve, reject });
    const message: LayoutRequest = { request, nodes, edges, options };
    worker.postMessage(message);
  });
