// The state of one trace (S3-16), outside React, like the search's: it outlives its tab, so coming
// back finds the graph as it was (zoom, pan, selection and filters).
import type { TracePlaceResult, TracePoint, TraceResult } from '@shared/protocol';
import type { TraceAnswer } from '@shared/trace';
import { ipcErrorMessage } from '../ipc';
import { ALL, sameFilter, type Filter } from './filter';
import { buildDrawing, type Drawing, type LayoutRunner } from './model';
import type { View } from './view-math';

export interface TraceApi {
  start(classId: string, nodeId: string | undefined, start: number): Promise<TraceAnswer | null>;
  more(trace: number): Promise<TraceAnswer | null>;
  close(trace: number): Promise<void>;
  place(point: TracePoint): Promise<TracePlaceResult | null>;
}

/** What to trace: see TraceStartParams. */
export interface TraceOrigin {
  readonly classId: string;
  readonly nodeId?: string;
  readonly start: number;
}

export type TraceStatus = 'tracing' | 'done' | 'stopped' | 'notFound' | 'lost' | 'failed';

export interface TraceSnapshot {
  readonly status: TraceStatus;
  /** Why it failed. */
  readonly error: string | null;
  /** The graph on screen; it stays while the trace is made again. */
  readonly drawing: Drawing | null;
  readonly filter: Filter;
  /** The id of the selected node. */
  readonly selected: string | null;
  /** Null until the drawing is fitted to the canvas. */
  readonly view: View | null;
}

export class TraceStore {
  readonly #origin: TraceOrigin;
  readonly #api: TraceApi;
  readonly #layout: LayoutRunner;
  readonly #listeners = new Set<() => void>();
  /** Each run, layout and place has a number: what arrives late is dropped. */
  #run = 0;
  #layouts = 0;
  #places = 0;
  /** The engine's trace, while it may still hold it. */
  #trace: number | null = null;
  #result: TraceResult | null = null;
  /** What the drawing, made or on its way, is of. */
  #drawn: { readonly result: TraceResult; readonly filter: Filter } | null = null;
  #state: TraceSnapshot = {
    status: 'tracing',
    error: null,
    drawing: null,
    filter: ALL,
    selected: null,
    view: null,
  };

  constructor(origin: TraceOrigin, api: TraceApi, layout: LayoutRunner) {
    this.#origin = origin;
    this.#api = api;
    this.#layout = layout;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): TraceSnapshot => this.#state;

  #set(change: Partial<TraceSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Traces, a slice at a time until there is nothing left, and then draws; again, if asked. */
  async run(): Promise<void> {
    const run = ++this.#run;
    this.#release();
    this.#result = null;
    this.#set({ status: 'tracing', error: null });
    let status: TraceStatus = 'stopped';
    try {
      const { classId, nodeId, start } = this.#origin;
      let answer = await this.#api.start(classId, nodeId, start);
      for (;;) {
        if (run !== this.#run) {
          // A trace the engine made for a run that is over: nobody else will close it.
          if (answer && 'trace' in answer && answer.trace !== this.#trace) {
            void this.#api.close(answer.trace);
          }
          return;
        }
        if (!answer) break;
        if ('failed' in answer) {
          status = answer.failed;
          this.#trace = null;
          break;
        }
        this.#trace = answer.trace;
        this.#result = answer;
        if (answer.done) {
          status = 'done';
          break;
        }
        answer = await this.#api.more(answer.trace);
      }
    } catch (e) {
      if (run !== this.#run) return;
      this.#set({ status: 'failed', error: ipcErrorMessage(e) });
      await this.#draw();
      return;
    }
    this.#set({ status });
    await this.#draw();
  }

  /** Ends early, with what there is. */
  stop(): void {
    if (this.#state.status !== 'tracing') return;
    this.#run++;
    this.#set({ status: 'stopped' });
    void this.#draw();
  }

  /** Its tab closed, or its project went: the engine forgets it; what is drawn stays. */
  close(): void {
    this.stop();
    this.#release();
  }

  #release(): void {
    if (this.#trace !== null) void this.#api.close(this.#trace);
    this.#trace = null;
  }

  setFilter(change: Partial<Filter>): void {
    const filter = { ...this.#state.filter, ...change };
    if (sameFilter(filter, this.#state.filter)) return;
    this.#set({ filter });
    void this.#draw();
  }

  select(selected: string): void {
    if (selected !== this.#state.selected) this.#set({ selected });
  }

  setView(view: View): void {
    this.#set({ view });
  }

  /** Where to show a place in the code; null if a later one was asked for meanwhile. */
  async place(point: TracePoint): Promise<TracePlaceResult | null> {
    const asked = ++this.#places;
    try {
      const placed = await this.#api.place(point);
      return asked === this.#places ? placed : null;
    } catch (e) {
      if (asked !== this.#places) return null;
      throw e;
    }
  }

  /** Lays out what there is, if it changed: a new drawing is fitted anew. */
  async #draw(): Promise<void> {
    const result = this.#result ?? this.#drawn?.result;
    if (!result) return;
    const { filter } = this.#state;
    if (this.#drawn?.result === result && sameFilter(this.#drawn.filter, filter)) return;
    this.#drawn = { result, filter };
    const asked = ++this.#layouts;
    try {
      const drawing = await buildDrawing(result, filter, this.#layout);
      if (asked !== this.#layouts) return;
      const { selected } = this.#state;
      const stays = drawing.boxes.some((b) => b.node.id === selected);
      this.#set({ drawing, view: null, selected: stays ? selected : null });
    } catch (e) {
      if (asked !== this.#layouts) return;
      this.#drawn = null;
      this.#set({ status: 'failed', error: ipcErrorMessage(e) });
    }
  }
}
