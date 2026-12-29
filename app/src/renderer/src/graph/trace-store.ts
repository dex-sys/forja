// The state of one trace (S3-16), outside React, like the search's: it outlives its tab, so coming
// back finds the graph as it was (zoom, pan, selection and filters).
import { ENGINE_STOPPED } from '@shared/project';
import type { TracePlaceResult, TracePoint } from '@shared/protocol';
import type { TraceAnswer, TraceSlice } from '@shared/trace';
import { isIn } from '../code/code-model';
import { ipcErrorMessage } from '../ipc';
import { ALL, sameFilter, type Filter } from './filter';
import type { About } from './export';
import type { Box, Drawing } from './model';
import { keepAt, type View } from './view-math';

export interface TraceApi {
  start(classId: string, nodeId: string | undefined, start: number): Promise<TraceAnswer | null>;
  more(trace: number): Promise<TraceAnswer | null>;
  expand(trace: number, nodeId: string | undefined, more: number): Promise<TraceAnswer | null>;
  close(trace: number): Promise<void>;
  place(point: TracePoint): Promise<TracePlaceResult | null>;
}

/** Makes, of a slice's `graph`, what is drawn and the document it is exported to. */
export interface Drawer {
  readonly draw: (graph: string, filter: Filter, signal: AbortSignal) => Promise<Drawing>;
  readonly document: (graph: string, filter: Filter, about: About) => Promise<string>;
}

/** What to trace: see TraceStartParams. */
export interface TraceOrigin {
  readonly classId: string;
  readonly nodeId?: string;
  readonly start: number;
}

/**
 * A field is found by its name in the bytecode; anything else, by its place in the Java, which a
 * rename moves: tracing it again there could follow another value.
 */
const isField = ({ nodeId }: TraceOrigin): boolean =>
  nodeId !== undefined && nodeId.includes('->') && !nodeId.includes('(');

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
  /** The view is a fit the user has not moved: a newer drawing is fitted again. */
  readonly fitted: boolean;
  /** Find in the graph (S3-18): it comes back with the tab. */
  readonly find: { readonly open: boolean; readonly text: string };
  /** A name changed after what is drawn was asked for (#163). */
  readonly oldNames: boolean;
  /**
   * How `redraw` would bring the new names: from the trace the engine holds, or tracing again.
   * Null if neither can be: the value is not where it was in the code.
   */
  readonly redraw: 'names' | 'trace' | null;
}

export class TraceStore {
  readonly #origin: TraceOrigin;
  readonly #api: TraceApi;
  readonly #drawer: Drawer;
  readonly #listeners = new Set<() => void>();
  /** Each run and place has a number: what arrives late is dropped. */
  #run = 0;
  #places = 0;
  /** How many times it has traced from the start: its first drawing is fitted anew. */
  #traces = 0;
  /** The engine's trace, while it may still hold it. */
  #trace: number | null = null;
  /** The newest answer of the engine, and of which tracing. */
  #result: { readonly answer: TraceSlice; readonly of: number } | null = null;
  /** What the drawing, made or on its way, is of. */
  #drawn: {
    readonly answer: TraceSlice;
    readonly of: number;
    readonly filter: Filter;
  } | null = null;
  /** Which tracing the drawing on screen is of. */
  #shown = 0;
  /** A drawing is being made: there is never more than one. */
  #drawing = false;
  /** Of the drawing being made: it holds back those of other graphs (#197). */
  #making: AbortController | null = null;
  /** How many renames it has been told of. */
  #renames = 0;
  /** The place it starts in is of a code that is no more. */
  #moved = false;
  #state: TraceSnapshot = {
    status: 'tracing',
    error: null,
    drawing: null,
    filter: ALL,
    selected: null,
    view: null,
    fitted: true,
    find: { open: false, text: '' },
    oldNames: false,
    redraw: 'trace',
  };

  constructor(origin: TraceOrigin, api: TraceApi, drawer: Drawer) {
    this.#origin = origin;
    this.#api = api;
    this.#drawer = drawer;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): TraceSnapshot => this.#state;

  #set(change: Partial<TraceSnapshot>): void {
    const redraw = this.#trace !== null ? 'names' : this.#moved ? null : 'trace';
    this.#state = { ...this.#state, ...change, redraw };
    for (const listener of this.#listeners) listener();
  }

  /** Traces from the start; again, if asked. Never from a place that is not the value's now. */
  run(): Promise<void> {
    if (this.#moved) {
      if (this.#trace !== null) return this.redraw();
      this.#set({ status: 'lost', error: null });
      return Promise.resolve();
    }
    this.#release();
    this.#result = null;
    this.#traces++;
    const { classId, nodeId, start } = this.#origin;
    return this.#follow(() => this.#api.start(classId, nodeId, start), true);
  }

  /** Goes on from where it was stopped; from the start if the engine has no trace of it. */
  resume(): Promise<void> {
    if (this.#state.status !== 'stopped') return Promise.resolve();
    const trace = this.#trace;
    return trace === null ? this.run() : this.#follow(() => this.#api.more(trace));
  }

  /**
   * A name changed, and what is drawn stays. A `local`'s is only in the code of `tops`: the graph
   * has none. Any other may be in the code this starts in though `tops` does not say so, which is
   * what the engine knows of the code it keeps.
   */
  renamed(tops: ReadonlySet<string>, local: boolean): void {
    if (!isField(this.#origin) && (!local || isIn(this.#origin.classId, tops))) this.#moved = true;
    if (!local) this.#renames++;
    this.#set(local ? {} : { oldNames: true });
  }

  /** The same graph with the names of now; made again if the engine no longer holds it. */
  redraw(): Promise<void> {
    const trace = this.#trace;
    if (trace === null) return this.run();
    // The selected box keeps its place as the others change size.
    this.#set({ fitted: false });
    return this.#follow(() => this.#api.more(trace));
  }

  /** Follows what the limit left out, from one node or from all (null). */
  expand(nodeId: string | null, more: number): Promise<void> {
    const trace = this.#trace;
    if (this.#state.status === 'tracing') return Promise.resolve();
    // Its tab was closed, and the history brought it back.
    if (trace === null) {
      this.#set({ status: 'lost' });
      return Promise.resolve();
    }
    // The selected box keeps its place as the graph grows around it.
    this.#set({ fitted: false });
    return this.#follow(() => this.#api.expand(trace, nodeId ?? undefined, more));
  }

  /** What it was started from; undefined for the result of a call. */
  get nodeId(): string | undefined {
    return this.#origin.nodeId;
  }

  /**
   * A slice at a time until there is nothing left, each drawn as it comes. With `starting`, the
   * first answer is of a place in the code: if that changed meanwhile, it may be of another value.
   */
  async #follow(ask: () => Promise<TraceAnswer | null>, starting = false): Promise<void> {
    const run = ++this.#run;
    this.#set({ status: 'tracing', error: null });
    let status: TraceStatus = 'stopped';
    let renames = this.#renames;
    try {
      let answer = await ask();
      for (;;) {
        if (run !== this.#run) {
          // A trace the engine made for a run that is over: nobody else will close it.
          if (answer && 'trace' in answer && answer.trace !== this.#trace) {
            void this.#api.close(answer.trace);
          }
          return;
        }
        if (!answer) break;
        if (starting && this.#moved) {
          if ('trace' in answer) void this.#api.close(answer.trace);
          status = 'lost';
          break;
        }
        starting = false;
        if ('failed' in answer) {
          status = answer.failed;
          this.#trace = null;
          break;
        }
        this.#trace = answer.trace;
        this.#result = { answer, of: this.#traces };
        if (renames === this.#renames) this.#set({ oldNames: false });
        if (answer.done) {
          status = 'done';
          break;
        }
        // The next slice does not wait for the drawing.
        void this.#draw();
        renames = this.#renames;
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
    this.#making?.abort();
    this.#release();
    this.#set({});
  }

  /**
   * The engine stopped (S3-11), and its trace numbers with it: what is drawn stays, and going on
   * means tracing again.
   */
  engineLost(): void {
    this.#run++;
    // Not closed: the next engine may give the number to another trace.
    this.#trace = null;
    const { status, error, drawing } = this.#state;
    const waiting = status === 'tracing' || (status === 'failed' && error === ENGINE_STOPPED);
    if (drawing && (waiting || status === 'stopped')) this.#set({ status: 'lost', error: null });
    else if (status === 'tracing') this.#set({ status: 'failed', error: ENGINE_STOPPED });
    else this.#set({});
  }

  /** The engine is back: a trace that was waiting for it, with nothing drawn, is made. */
  engineBack(): void {
    const { status, error } = this.#state;
    if (status === 'failed' && error === ENGINE_STOPPED) void this.run();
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

  /** `fitted`: the canvas fitted it; else the user moved it. */
  setView(view: View, fitted = false): void {
    this.#set({ view, fitted });
  }

  setFind(change: Partial<TraceSnapshot['find']>): void {
    this.#set({ find: { ...this.#state.find, ...change } });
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

  /** The HTML document of the graph as it is now (S3-19); null if there is none yet. */
  async document(about: Omit<About, 'status'>): Promise<string | null> {
    const newest = this.#result ?? this.#drawn;
    if (!newest) return null;
    const { status, filter } = this.#state;
    return this.#drawer.document(newest.answer.graph, filter, { ...about, status });
  }

  /** What is to be drawn next: the newest of what there is, unless it already was. */
  #next() {
    const newest = this.#result ?? this.#drawn;
    if (!newest) return null;
    const { answer, of } = newest;
    const { filter } = this.#state;
    if (this.#drawn?.answer === answer && sameFilter(this.#drawn.filter, filter)) return null;
    return { answer, of, filter };
  }

  /**
   * Draws what there is, one drawing at a time: the slices that come meanwhile are dropped but
   * the newest.
   */
  async #draw(): Promise<void> {
    if (this.#drawing) return;
    this.#drawing = true;
    for (let next = this.#next(); next; next = this.#next()) {
      const before = this.#drawn;
      this.#drawn = next;
      const making = new AbortController();
      this.#making = making;
      try {
        const drawing = await this.#drawer.draw(next.answer.graph, next.filter, making.signal);
        // Another filter was asked for meanwhile: this one is not shown.
        if (sameFilter(next.filter, this.#state.filter)) this.#show(drawing, next.of);
      } catch (e) {
        if (making.signal.aborted) {
          // Its tab closed: going on draws what is missing.
          this.#drawn = before;
          if (this.#state.status === 'done') this.#set({ status: 'stopped' });
          break;
        }
        // Nobody waits for this one any more: on to the newest.
        if (this.#next()) continue;
        this.#drawn = null;
        this.#run++;
        this.#set({ status: 'failed', error: ipcErrorMessage(e) });
        break;
      }
    }
    this.#making = null;
    this.#drawing = false;
  }

  /** Puts a drawing on screen, fitted anew or with the anchor where it was. */
  #show(drawing: Drawing, of: number): void {
    const { drawing: before, selected, view, fitted } = this.#state;
    const stays = drawing.boxes.some((b) => b.node.id === selected);
    let next: View | null = null;
    if (before && view && !fitted && of === this.#shown && sameFilter(before.filter, drawing.filter)) {
      // The anchor: the selected box if both drawings have it, or else the start.
      const id = stays && before.boxes.some((b) => b.node.id === selected) ? selected : null;
      const from = anchorOf(before, id);
      const to = anchorOf(drawing, id);
      next = from && to ? keepAt(view, from, to) : null;
    }
    this.#shown = of;
    this.#set({ drawing, view: next, selected: stays ? selected : null });
  }
}

const anchorOf = (drawing: Drawing, id: string | null): Box | undefined =>
  drawing.boxes.find((b) => b.node.id === id) ?? drawing.boxes[drawing.origin];
