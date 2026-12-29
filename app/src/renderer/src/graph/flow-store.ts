// The state of one flow graph (S2-17), outside React, like the trace's: it outlives its tab, so
// coming back finds the graph as it was (view, zoom, pan and selection).
import { ENGINE_STOPPED } from '@shared/project';
import type { FlowAnswer, FlowView } from '@shared/flow';
import { isIn } from '../code/code-model';
import { ipcErrorMessage } from '../ipc';
import type { FlowBox, FlowDrawing } from './flow-model';
import { keepAt, type View } from './view-math';

export interface FlowApi {
  get(request: number, methodId: string, view: FlowView): Promise<FlowAnswer | null>;
  cancel(request: number): Promise<void>;
}

/** Makes, of the engine's `graph`, what is drawn. */
export interface FlowDrawer {
  readonly draw: (graph: string, signal: AbortSignal) => Promise<FlowDrawing>;
}

export interface FlowMethod {
  readonly id: string;
  readonly name: string;
}

/**
 * Where it was asked for: the view, and the position in it of the first character of the caret's
 * line, null if that line is not the method's.
 */
export interface FlowSpot {
  readonly view: FlowView;
  readonly pos: number | null;
}

export type FlowStatus = 'loading' | 'done' | 'failed' | 'noCode';

export interface FlowSnapshot {
  readonly status: FlowStatus;
  /** Why it failed, or why it has no code. */
  readonly error: string | null;
  readonly view: FlowView;
  /** The graph on screen; it stays while another view of it is made. */
  readonly drawing: FlowDrawing | null;
  /** The id of the selected box. */
  readonly selected: string | null;
  /** Null until the drawing is fitted to the canvas. */
  readonly transform: View | null;
  /** The selected block was asked for from outside: the graph has to bring it into sight. */
  readonly reveal: boolean;
}

/** Numbers every request of the app's: what one is cancelled by. */
let requests = 0;

/**
 * The box with the line at `spot`, one of the method's. A line no box shows, a brace or one left
 * out of a long block, is of the box of the line before it; with none before, null.
 */
export function boxAt(drawing: FlowDrawing, { view, pos }: FlowSpot): FlowBox | null {
  if (pos === null) return null;
  let found: FlowBox | null = null;
  let start = -1;
  for (const box of drawing.boxes) {
    for (const line of box.lines) {
      if (line.view !== view) continue;
      if (line.start <= pos && line.start > start) {
        start = line.start;
        found = box;
      }
    }
  }
  return found;
}

export class FlowStore {
  readonly method: FlowMethod;
  readonly #api: FlowApi;
  readonly #drawer: FlowDrawer;
  readonly #listeners = new Set<() => void>();
  /** The request on its way, the newest: what answers an older one is dropped. */
  #asking: number | null = null;
  #run = 0;
  /** Of the drawing being made: one nobody waits for holds back those of other graphs. */
  #making = new AbortController();
  /** The caret's place, until a drawing takes it. */
  #spot: FlowSpot | null;
  /** The view that could not be shown: what to try again. */
  #failed: FlowView | null = null;
  /** Its code changed, with a name, after it was asked for (#163). */
  #old = false;
  #state: FlowSnapshot;

  constructor(method: FlowMethod, at: FlowSpot | null, api: FlowApi, drawer: FlowDrawer) {
    this.method = method;
    this.#api = api;
    this.#drawer = drawer;
    this.#spot = at;
    this.#state = {
      status: 'loading',
      error: null,
      view: at?.view ?? 'java',
      drawing: null,
      selected: null,
      transform: null,
      reveal: false,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): FlowSnapshot => this.#state;

  #set(change: Partial<FlowSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Asks for the graph in the view asked, and draws it. */
  async load(): Promise<void> {
    this.#drop();
    const run = this.#run;
    const request = ++requests;
    this.#asking = request;
    const { view } = this.#state;
    this.#set({ status: 'loading', error: null });
    try {
      const answer = await this.#api.get(request, this.method.id, view);
      if (run !== this.#run) return;
      this.#asking = null;
      // The project was opened again meanwhile (with another APK the tab goes).
      if (!answer) {
        this.#fail(view, null);
        return;
      }
      if ('failed' in answer) {
        this.#set({ status: 'noCode', error: answer.reason, drawing: null, transform: null });
        return;
      }
      const drawing = await this.#drawer.draw(answer.graph, this.#making.signal);
      if (run === this.#run) this.#show(drawing);
    } catch (e) {
      if (run !== this.#run) return;
      this.#asking = null;
      this.#fail(view, ipcErrorMessage(e));
    }
  }

  /** The old drawing stays, with the view it is of. */
  #fail(view: FlowView, error: string | null): void {
    this.#failed = view;
    this.#set({ status: 'failed', error, view: this.#state.drawing?.view ?? view });
  }

  /** The other view of the same graph. */
  show(view: FlowView): Promise<void> {
    if (view === this.#state.view) return Promise.resolve();
    this.#set({ view });
    return this.load();
  }

  /** Again, in the view that failed. */
  retry(): Promise<void> {
    if (this.#failed) this.#set({ view: this.#failed });
    return this.load();
  }

  /**
   * A name changed: `refresh` asks for the new one. A `local`'s is only in the code of `tops`; any
   * other may be in code the engine no longer keeps, and `tops` does not say.
   */
  renamed(tops: ReadonlySet<string>, local: boolean): void {
    if (local && !isIn(this.method.id, tops)) return;
    this.#old = true;
    // A place in the code of before.
    this.#spot = null;
  }

  /** Asks again, if a name changed, in the view it is in: not in one that failed before. */
  refresh(): void {
    if (!this.#old) return;
    this.#old = false;
    void this.load();
  }

  #show(drawing: FlowDrawing): void {
    const { drawing: before, selected, transform } = this.#state;
    const spot = this.#spot;
    this.#spot = null;
    const wanted = spot && boxAt(drawing, spot);
    const kept = drawing.boxes.find((box) => box.id === selected);
    const next = wanted ?? kept ?? drawing.boxes[drawing.origin];
    // The selected block keeps its place on screen.
    const from = before?.boxes.find((box) => box.id === selected);
    const moved = transform && from && kept ? keepAt(transform, from, kept) : null;
    this.#set({
      status: 'done',
      drawing,
      selected: next?.id ?? null,
      transform: moved,
      reveal: Boolean(wanted),
    });
  }

  /** The same method asked for again, with the caret at `at`: its block is selected. */
  reveal(at: FlowSpot | null): void {
    if (!at) return;
    const { drawing, status, view } = this.#state;
    if (status === 'done' && drawing && at.view === view) {
      const box = boxAt(drawing, at);
      if (box) this.#set({ selected: box.id, reveal: true });
      return;
    }
    this.#spot = at;
    if (status === 'loading' && at.view === view) return;
    if (at.view !== view) this.#set({ view: at.view });
    void this.load();
  }

  /** The graph brought the selected block into sight. */
  revealed(): void {
    if (this.#state.reveal) this.#set({ reveal: false });
  }

  select(selected: string): void {
    if (selected !== this.#state.selected) this.#set({ selected });
  }

  setView(transform: View): void {
    this.#set({ transform });
  }

  /** Cancels what is on its way. */
  #drop(): void {
    this.#run++;
    this.#making.abort();
    this.#making = new AbortController();
    if (this.#asking !== null) void this.#api.cancel(this.#asking);
    this.#asking = null;
  }

  /** The engine is back (S3-11): what it could not answer is asked again. */
  engineBack(): void {
    const { status, error } = this.#state;
    if (status === 'failed' && error === ENGINE_STOPPED) void this.retry();
  }

  /** Its tab closed, or its project went: what is drawn stays, for the history to bring back. */
  close(): void {
    this.#drop();
    if (this.#state.status === 'loading') this.#set({ status: 'failed', error: null });
  }
}
