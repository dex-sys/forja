// The state of one calls graph (S2-18), outside React, like the flow's: it outlives its tab, so
// coming back finds the graph as it was (view, zoom, pan, filters, unfolded classes, selection).
import { ENGINE_STOPPED } from '@shared/project';
import type { CallsAnswer } from '@shared/calls';
import { ipcErrorMessage } from '../ipc';
import { ALL_CALLS, type CallsDrawing, type CallsFilter } from './calls-model';
import { keepAt, type View } from './view-math';

export interface CallsApi {
  get(request: number, classId: string): Promise<CallsAnswer | null>;
  cancel(request: number): Promise<void>;
}

/** Makes, of the engine's `graph`, what is drawn. */
export interface CallsDrawer {
  readonly draw: (
    graph: string,
    filter: CallsFilter,
    open: ReadonlySet<string>,
    signal: AbortSignal,
  ) => Promise<CallsDrawing>;
}

export interface CallsClass {
  readonly id: string;
  readonly name: string;
}

export type CallsStatus = 'loading' | 'done' | 'failed';

export interface CallsSnapshot {
  readonly status: CallsStatus;
  /** Why it failed; null if it was not finished. */
  readonly error: string | null;
  /** The graph on screen; it stays while it is drawn again. */
  readonly drawing: CallsDrawing | null;
  /** The toggles, as pressed: the drawing may be on its way. */
  readonly filter: CallsFilter;
  /** The id of the selected box. */
  readonly selected: string | null;
  /** Null until the drawing is fitted to the canvas. */
  readonly transform: View | null;
  /** The selected box was asked for from outside: the graph has to bring it into sight. */
  readonly reveal: boolean;
  readonly find: { readonly open: boolean; readonly text: string };
}

/** Numbers every request of the app's: what one is cancelled by. */
let requests = 0;

export class CallsStore {
  readonly of: CallsClass;
  readonly #api: CallsApi;
  readonly #drawer: CallsDrawer;
  readonly #listeners = new Set<() => void>();
  /** The request on its way. */
  #asking: number | null = null;
  #run = 0;
  /** Of the drawing being made: one nobody waits for holds back those of other graphs. */
  #making = new AbortController();
  /** The engine's answer: drawing it again asks for nothing. */
  #graph: string | null = null;
  /** A name changed after it was asked for (#163). */
  #old = false;
  /** The unfolded classes, by the id of their box. */
  #open: ReadonlySet<string> = new Set();
  /** The function asked for from the code, until a drawing takes it. */
  #wanted: string | null;
  /** The box that stays where it is on screen when drawn again. */
  #anchor: string | null = null;
  #state: CallsSnapshot = {
    status: 'loading',
    error: null,
    drawing: null,
    filter: ALL_CALLS,
    selected: null,
    transform: null,
    reveal: false,
    find: { open: false, text: '' },
  };

  /** `at`: the id of the class's function to start in, if any. */
  constructor(of: CallsClass, at: string | null, api: CallsApi, drawer: CallsDrawer) {
    this.of = of;
    this.#wanted = at;
    this.#api = api;
    this.#drawer = drawer;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): CallsSnapshot => this.#state;

  #set(change: Partial<CallsSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Asks for the calls, if it does not have them, and draws them. */
  async load(): Promise<void> {
    this.#drop();
    const run = this.#run;
    this.#set({ status: 'loading', error: null });
    try {
      if (this.#graph === null) {
        const request = ++requests;
        this.#asking = request;
        const answer = await this.#api.get(request, this.of.id);
        if (run !== this.#run) return;
        this.#asking = null;
        // The project was opened again meanwhile (with another APK the tab goes).
        if (!answer) {
          this.#set({ status: 'failed', error: null });
          return;
        }
        this.#graph = answer.graph;
      }
      const { filter } = this.#state;
      const drawing = await this.#drawer.draw(this.#graph, filter, this.#open, this.#making.signal);
      if (run === this.#run) this.#show(drawing);
    } catch (e) {
      if (run !== this.#run) return;
      this.#asking = null;
      this.#set({ status: 'failed', error: ipcErrorMessage(e) });
    }
  }

  #show(drawing: CallsDrawing): void {
    const { drawing: before, selected, transform } = this.#state;
    const wanted = drawing.boxes.find((box) => box.id === this.#wanted);
    this.#wanted = null;
    // A function folded away with its class: the class's box takes its place.
    const group = before?.boxes.find((box) => box.id === selected)?.group;
    const kept =
      drawing.boxes.find((box) => box.id === selected) ??
      drawing.boxes.find((box) => box.id === group);
    const next = wanted ?? kept ?? drawing.boxes[drawing.origin];
    const anchor = this.#anchor ?? kept?.id;
    this.#anchor = null;
    const from = before?.boxes.find((box) => box.id === anchor);
    const to = drawing.boxes.find((box) => box.id === anchor);
    this.#set({
      status: 'done',
      drawing,
      selected: next?.id ?? null,
      transform: transform && from && to ? keepAt(transform, from, to) : null,
      reveal: Boolean(wanted),
    });
  }

  /** A name it may show changed: `refresh` asks for the new ones. */
  renamed(): void {
    this.#old = true;
  }

  /** Asks again, if a name changed; what is drawn stays meanwhile, and its place after. */
  refresh(): void {
    if (!this.#old) return;
    this.#old = false;
    // Here and not in `renamed`: an answer on its way would bring the old names back.
    this.#graph = null;
    void this.load();
  }

  setFilter(change: Partial<CallsFilter>): void {
    this.#set({ filter: { ...this.#state.filter, ...change } });
    void this.load();
  }

  /** Unfolds the class of box `id`, or folds it: the box of the class, or one of its functions. */
  toggle(id: string): void {
    const box = this.#state.drawing?.boxes.find((b) => b.id === id);
    const group = box?.kind === 'class' ? box.id : box?.group;
    if (!group) return;
    const open = new Set(this.#open);
    if (!open.delete(group)) open.add(group);
    this.#open = open;
    this.#anchor = group;
    void this.load();
  }

  /** Again: what failed, with the toggles and classes as they are now. */
  retry(): Promise<void> {
    return this.load();
  }

  /** The same class asked for again, from function `at` if any: it is selected. */
  reveal(at: string | null): void {
    const { drawing, status } = this.#state;
    if (status !== 'done') {
      this.#wanted = at ?? this.#wanted;
      if (status === 'failed') void this.load();
      return;
    }
    const box = drawing?.boxes.find((b) => b.id === at);
    if (box) this.#set({ selected: box.id, reveal: true });
  }

  /** The graph brought the selected box into sight. */
  revealed(): void {
    if (this.#state.reveal) this.#set({ reveal: false });
  }

  select(selected: string): void {
    if (selected !== this.#state.selected) this.#set({ selected });
  }

  setView(transform: View): void {
    this.#set({ transform });
  }

  setFind(change: Partial<CallsSnapshot['find']>): void {
    this.#set({ find: { ...this.#state.find, ...change } });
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
    if (status === 'failed' && error === ENGINE_STOPPED) void this.load();
  }

  /** Its tab closed, or its project went: what is drawn stays, for the history to bring back. */
  close(): void {
    this.#drop();
    if (this.#state.status === 'loading') this.#set({ status: 'failed', error: null });
  }
}
