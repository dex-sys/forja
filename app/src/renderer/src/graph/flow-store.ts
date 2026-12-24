// The state of one flow graph (S2-17), outside React, like the trace's: it outlives its tab, so
// coming back finds the graph as it was (view, zoom, pan and selection).
import type { FlowAnswer, FlowView } from '@shared/flow';
import { ipcErrorMessage } from '../ipc';
import type { FlowBox, FlowDrawing } from './flow-model';
import { keepAt, type View } from './view-math';

export interface FlowApi {
  get(request: number, methodId: string, view: FlowView): Promise<FlowAnswer | null>;
  cancel(request: number): Promise<void>;
}

/** Makes, of the engine's `graph`, what is drawn. */
export interface FlowDrawer {
  readonly draw: (graph: string) => Promise<FlowDrawing>;
}

export interface FlowMethod {
  readonly id: string;
  readonly name: string;
}

/** Where the caret was: the position of the first character of its line, in that view. */
export interface FlowSpot {
  readonly view: FlowView;
  readonly pos: number;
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
 * The box with the line at `spot`. A line no box shows, a brace or one left out of a long block, is
 * of the box of the line before it. Null out of the method.
 */
export function boxAt(drawing: FlowDrawing, { view, pos }: FlowSpot): FlowBox | null {
  let found: FlowBox | null = null;
  let start = -1;
  let end = -1;
  for (const box of drawing.boxes) {
    for (const line of box.lines) {
      if (line.view !== view) continue;
      end = Math.max(end, line.start + line.text.length);
      if (line.start <= pos && line.start > start) {
        start = line.start;
        found = box;
      }
    }
  }
  return pos <= end ? found : null;
}

export class FlowStore {
  readonly method: FlowMethod;
  readonly #api: FlowApi;
  readonly #drawer: FlowDrawer;
  readonly #listeners = new Set<() => void>();
  /** The request on its way, the newest: what answers an older one is dropped. */
  #asking: number | null = null;
  #run = 0;
  /** The caret's place, until a drawing takes it. */
  #spot: FlowSpot | null;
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
      // Another project is open: the tab is going.
      if (!answer) return;
      if ('failed' in answer) {
        this.#set({ status: 'noCode', error: answer.reason, drawing: null, transform: null });
        return;
      }
      const drawing = await this.#drawer.draw(answer.graph);
      if (run === this.#run) this.#show(drawing);
    } catch (e) {
      if (run !== this.#run) return;
      this.#asking = null;
      // The old drawing stays, with the view it is of.
      const view = this.#state.drawing?.view ?? this.#state.view;
      this.#set({ status: 'failed', error: ipcErrorMessage(e), view });
    }
  }

  /** The other view of the same graph. */
  show(view: FlowView): Promise<void> {
    if (view === this.#state.view) return Promise.resolve();
    this.#set({ view });
    return this.load();
  }

  /** Again, in the view that failed. */
  retry(): Promise<void> {
    return this.load();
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
    const { drawing, view } = this.#state;
    if (at.view !== view || drawing?.view !== at.view) {
      this.#spot = at;
      void this.show(at.view);
      return;
    }
    const box = boxAt(drawing, at);
    if (box) this.#set({ selected: box.id, reveal: true });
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
    if (this.#asking !== null) void this.#api.cancel(this.#asking);
    this.#asking = null;
  }

  /** Its tab closed, or its project went: what is drawn stays, for the history to bring back. */
  close(): void {
    this.#drop();
    if (this.#state.status === 'loading') this.#set({ status: 'failed', error: null });
  }
}
