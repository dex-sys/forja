// The state of one call graph opened by hand (S2-19), outside React, like the others: it outlives
// its tab. What the engine says is kept, so taking boxes away, Undo and Redo only draw again.
import { ENGINE_STOPPED } from '@shared/project';
import { AROUND_MAX, AROUND_MORE, type CallsAnswer } from '@shared/calls';
import type { CallEdge, CallNode, CallsWayName, MethodCallsResult } from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';
import type { CallsSnapshot } from './calls-store';
import type { EgoDrawing, EgoInput } from './ego-model';
import { keepAt, type View } from './view-math';

export interface EgoApi {
  around(
    request: number,
    shown: readonly string[],
    open: string | null,
    way: CallsWayName | null,
    more: number,
  ): Promise<CallsAnswer | null>;
  cancel(request: number): Promise<void>;
}

export interface EgoDrawer {
  readonly draw: (input: EgoInput, signal: AbortSignal) => Promise<EgoDrawing>;
}

export interface EgoMethod {
  readonly id: string;
  readonly name: string;
}

export interface EgoSnapshot {
  /** `loading` while something is asked for that was opened; what is drawn stays meanwhile. */
  readonly status: 'loading' | 'done' | 'failed';
  /** Why it failed; null if it was not finished. */
  readonly error: string | null;
  readonly drawing: EgoDrawing | null;
  readonly selected: string | null;
  readonly transform: View | null;
  /** The selected box has to come into sight. */
  readonly reveal: boolean;
  readonly find: CallsSnapshot['find'];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** `full`: no more boxes fit; `partial`: not all the callers could be read. */
  readonly limit: 'full' | 'partial' | null;
}

interface Placed {
  readonly id: string;
  readonly column: number;
}

/** The boxes before a change, and the box the change was about. */
interface Step {
  readonly boxes: readonly Placed[];
  readonly at: string;
}

interface Opening {
  readonly id: string;
  readonly way: CallsWayName;
}

/** A call with its ends by id: the engine's are by their place in one answer. */
type Kept = Omit<CallEdge, 'from' | 'to'> & { readonly from: string; readonly to: string };

/** Numbers every request: apart from the ones of the class graphs. */
let requests = 1_000_000;

export class EgoStore {
  readonly of: EgoMethod;
  readonly #api: EgoApi;
  readonly #drawer: EgoDrawer;
  readonly #listeners = new Set<() => void>();
  readonly #nodes = new Map<string, CallNode>();
  readonly #edges = new Map<string, Kept>();
  /** The functions said before a name changed (#163), by id: they are asked for again. */
  readonly #old = new Set<string>();
  /** The function it started from, as the engine names it; null until it answers. */
  #start: string | null = null;
  #boxes: readonly Placed[] = [];
  #past: Step[] = [];
  #future: Step[] = [];
  /** What was asked to be opened and is not yet, in order. */
  #queue: Opening[] = [];
  /** The request on its way, and whether it is only to count. */
  #asking: { readonly request: number; readonly counting: boolean } | null = null;
  #failed = false;
  #run = 0;
  #drawing = 0;
  /** Of the drawing being made, if there is one: it holds back those of other graphs. */
  #making: AbortController | null = null;
  #state: EgoSnapshot = {
    status: 'loading',
    error: null,
    drawing: null,
    selected: null,
    transform: null,
    reveal: false,
    find: { open: false, text: '' },
    canUndo: false,
    canRedo: false,
    limit: null,
  };

  constructor(of: EgoMethod, api: EgoApi, drawer: EgoDrawer) {
    this.of = of;
    this.#api = api;
    this.#drawer = drawer;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): EgoSnapshot => this.#state;

  /** Whether this graph is the one of function `id`. */
  is(id: string): boolean {
    return id === this.of.id || id === this.#start;
  }

  #set(change: Partial<EgoSnapshot>): void {
    this.#state = {
      ...this.#state,
      ...change,
      canUndo: this.#past.length > 0,
      canRedo: this.#future.length > 0,
    };
    for (const listener of this.#listeners) listener();
  }

  /** Asks for what is missing: the start, what was opened, or counts. */
  async load(): Promise<void> {
    if (this.#asking || this.#failed) return;
    let opening = this.#queue[0];
    // Its box went meanwhile.
    while (opening && !this.#has(opening.id)) {
      this.#queue.shift();
      opening = this.#queue[0];
    }
    const starting = this.#start === null;
    const counting = !starting && !opening;
    if (counting && !this.#uncounted()) {
      if (this.#state.status !== 'done') this.#set({ status: 'done', error: null });
      return;
    }
    if (!counting) this.#set({ status: 'loading', error: null });
    else if (this.#state.status !== 'done') this.#set({ status: 'done', error: null });
    const run = this.#run;
    const request = ++requests;
    this.#asking = { request, counting };
    const shown = starting ? [this.of.id] : this.#boxes.map((b) => b.id);
    const room = AROUND_MAX - shown.length;
    let answered = false;
    try {
      const answer = await this.#api.around(
        request,
        shown,
        opening?.id ?? null,
        opening?.way ?? null,
        opening ? Math.max(1, Math.min(AROUND_MORE, room)) : 0,
      );
      // Cancelled: by another set of boxes, or to open before counting.
      if (run !== this.#run || !this.#awaits(request)) return;
      answered = true;
      this.#asking = null;
      // The project was opened again meanwhile.
      if (!answer) {
        this.#fail(null);
        return;
      }
      const result = JSON.parse(answer.graph) as MethodCallsResult;
      const changed = this.#merge(result);
      // All that were asked for, answered or not: one left out would be asked for without end.
      const old = shown.filter((id) => this.#old.delete(id)).length > 0;
      for (const { id } of result.nodes) this.#old.delete(id);
      if (starting) {
        const first = result.nodes[0];
        if (!first) throw new Error('No function');
        this.#start = first.id;
        this.#boxes = [{ id: first.id, column: 0 }];
        this.#set({ selected: first.id });
        await this.#draw(first.id);
      } else if (opening) {
        this.#queue.shift();
        this.#opened(opening, result, shown.length);
        await this.#draw(opening.id);
      } else if (changed || old) {
        await this.#draw(this.#state.selected);
      }
    } catch (e) {
      // One cancelled may fail too.
      if (run !== this.#run || (!answered && !this.#awaits(request))) return;
      this.#asking = null;
      this.#fail(ipcErrorMessage(e));
      return;
    }
    if (run === this.#run) await this.load();
  }

  #awaits(request: number): boolean {
    return this.#asking?.request === request;
  }

  #fail(error: string | null): void {
    this.#failed = true;
    this.#set({ status: 'failed', error });
  }

  #has(id: string): boolean {
    return this.#boxes.some((b) => b.id === id);
  }

  /** Whether there is something to ask about the boxes there are: a count, or a name. */
  #uncounted(): boolean {
    return this.#boxes.some(({ id }) => {
      const node = this.#nodes.get(id);
      return node && (node.callers < 0 || node.callees < 0 || this.#old.has(id));
    });
  }

  /**
   * A name changed: `refresh` asks for those of the boxes, and Undo for those of the ones it
   * brings back. What was on its way is asked again, with what was to be opened.
   */
  renamed(): void {
    for (const id of this.#nodes.keys()) this.#old.add(id);
    this.#cancel();
  }

  refresh(): void {
    void this.load();
  }

  /** Keeps what the engine said; whether a count or a function is new. */
  #merge({ nodes, edges }: MethodCallsResult): boolean {
    let changed = false;
    for (const node of nodes) {
      const had = this.#nodes.get(node.id);
      // A count once known stays.
      const callers = node.callers < 0 && had ? had.callers : node.callers;
      const callees = node.callees < 0 && had ? had.callees : node.callees;
      changed ||= had?.callers !== callers || had.callees !== callees;
      this.#nodes.set(node.id, { ...node, callers, callees });
    }
    for (const edge of edges) {
      const from = nodes[edge.from]?.id;
      const to = nodes[edge.to]?.id;
      if (from === undefined || to === undefined) continue;
      this.#edges.set(`${from} ${to} ${edge.kind}`, { ...edge, from, to });
    }
    return changed;
  }

  /** The new boxes of an answer go to the column before or after the one opened. */
  #opened({ id, way }: Opening, result: MethodCallsResult, had: number): void {
    const column = (this.#boxes.find((b) => b.id === id)?.column ?? 0) + (way === 'callers' ? -1 : 1);
    const added = result.nodes.slice(had).map((node) => ({ id: node.id, column }));
    if (added.length > 0) {
      this.#past.push({ boxes: this.#boxes, at: id });
      this.#future = [];
      this.#boxes = [...this.#boxes, ...added];
    }
    const full = result.left > 0 && this.#boxes.length >= AROUND_MAX;
    this.#set({ limit: full ? 'full' : result.partial ? 'partial' : null });
  }

  #input(): EgoInput {
    const index = new Map(this.#boxes.map((b, i) => [b.id, i]));
    const edges: CallEdge[] = [];
    for (const edge of this.#edges.values()) {
      const from = index.get(edge.from);
      const to = index.get(edge.to);
      if (from !== undefined && to !== undefined) edges.push({ ...edge, from, to });
    }
    // In the same order however they were learnt.
    edges.sort((a, b) => a.from - b.from || a.to - b.to || a.kind.localeCompare(b.kind));
    return {
      nodes: this.#boxes.flatMap((b) => this.#nodes.get(b.id) ?? []),
      columns: this.#boxes.map((b) => b.column),
      edges,
      start: Math.max(0, index.get(this.#start ?? '') ?? 0),
    };
  }

  /** Draws the boxes; the box `anchor` stays where it is on screen. */
  /** With `to`, its selection comes in the same change as the drawing: the focus follows both. */
  async #draw(
    anchor: string | null,
    to?: { readonly selected: string | null; readonly reveal: boolean },
  ): Promise<void> {
    const drawn = ++this.#drawing;
    this.#making?.abort();
    const making = new AbortController();
    this.#making = making;
    let drawing: EgoDrawing;
    try {
      drawing = await this.#drawer.draw(this.#input(), making.signal);
    } catch (e) {
      // A later change has its own drawing, and may have stopped this one.
      if (drawn !== this.#drawing) return;
      throw e;
    } finally {
      if (this.#making === making) this.#making = null;
    }
    if (drawn !== this.#drawing) return;
    const { drawing: before, transform, selected } = this.#state;
    const at = (id: string | null) => {
      const from = before?.boxes.find((b) => b.id === id);
      const to = drawing.boxes.find((b) => b.id === id);
      return from && to ? ([from, to] as const) : null;
    };
    const kept = at(anchor) ?? at(this.#start);
    const wanted = to ? to.selected : selected;
    const next = drawing.boxes.some((b) => b.id === wanted) ? wanted : this.#start;
    this.#set({
      drawing,
      selected: next,
      ...(to && { status: 'done' as const, reveal: to.reveal }),
      transform: transform && kept ? keepAt(transform, ...kept) : transform,
    });
  }

  /** Opens who calls box `id`, or what it calls. */
  open(id: string, way: CallsWayName): void {
    const box = this.#state.drawing?.boxes.find((b) => b.id === id);
    if (!box || box.sides?.[way].left === 0) return;
    if (this.#boxes.length >= AROUND_MAX) {
      this.#set({ limit: 'full' });
      return;
    }
    if (this.#queue.some((o) => o.id === id && o.way === way)) return;
    this.#queue.push({ id, way });
    this.#failed = false;
    // Counting can wait.
    if (this.#asking?.counting) this.#cancel();
    void this.load();
  }

  /** Takes box `id` away, and only it. The one it started from stays. */
  remove(id: string): void {
    if (id === this.#start || !this.#has(id)) return;
    const next = this.#nextTo(id);
    this.#past.push({ boxes: this.#boxes, at: id });
    this.#future = [];
    this.#change(
      this.#boxes.filter((b) => b.id !== id),
      next,
      false,
    );
  }

  /** A box joined to `id`, the nearest to the start; else the start. */
  #nextTo(id: string): string | null {
    const drawing = this.#state.drawing;
    const i = drawing?.boxes.findIndex((b) => b.id === id) ?? -1;
    const start = drawing?.boxes[drawing.origin];
    const near = drawing?.edges
      .flatMap(({ from, to }) => (from === i && to !== i ? [to] : to === i && from !== i ? [from] : []))
      .flatMap((j) => drawing.boxes[j] ?? []);
    near?.sort((a, b) => Math.abs(a.x - (start?.x ?? 0)) - Math.abs(b.x - (start?.x ?? 0)));
    return near?.[0]?.id ?? this.#start;
  }

  undo(): void {
    this.#travel(this.#past, this.#future);
  }

  redo(): void {
    this.#travel(this.#future, this.#past);
  }

  #travel(from: Step[], to: Step[]): void {
    const step = from.pop();
    if (!step) return;
    to.push({ boxes: this.#boxes, at: step.at });
    const back = step.boxes.some((b) => b.id === step.at);
    this.#change(step.boxes, back ? step.at : this.#start, back);
  }

  /** Another set of boxes: what was on its way was about the one before. */
  #change(boxes: readonly Placed[], selected: string | null, reveal: boolean): void {
    this.#drop();
    this.#boxes = boxes;
    this.#failed = false;
    this.#set({ status: 'done', error: null, limit: null });
    void this.#redraw(selected, reveal);
  }

  /** Draws the boxes there are, selects `selected` and goes on with what is missing. */
  async #redraw(selected: string | null, reveal: boolean): Promise<void> {
    const run = this.#run;
    try {
      await this.#draw(selected, { selected, reveal });
    } catch (e) {
      if (run === this.#run) this.#fail(ipcErrorMessage(e));
      return;
    }
    if (run !== this.#run) return;
    await this.load();
  }

  /** Again: what failed. */
  retry(): Promise<void> {
    this.#failed = false;
    this.#set({ status: 'loading', error: null });
    // It may have been the drawing that failed: then there is nothing to ask for.
    if (this.#start !== null && this.#queue.length === 0) {
      return this.#redraw(this.#state.selected, false);
    }
    return this.load();
  }

  /** The same function asked for again: its box comes into sight. */
  reveal(): void {
    if (this.#state.status === 'failed') void this.retry();
    if (this.#start !== null) this.#set({ selected: this.#start, reveal: true });
  }

  revealed(): void {
    if (this.#state.reveal) this.#set({ reveal: false });
  }

  select(selected: string): void {
    if (selected !== this.#state.selected) this.#set({ selected });
  }

  setView(transform: View): void {
    this.#set({ transform });
  }

  setFind(change: Partial<EgoSnapshot['find']>): void {
    this.#set({ find: { ...this.#state.find, ...change } });
  }

  #cancel(): void {
    if (this.#asking) void this.#api.cancel(this.#asking.request);
    this.#asking = null;
  }

  #drop(): void {
    this.#run++;
    this.#queue = [];
    this.#making?.abort();
    this.#making = null;
    this.#cancel();
  }

  /** The engine is back (S3-11): what it could not answer is asked again. */
  engineBack(): void {
    const { status, error } = this.#state;
    if (status === 'failed' && error === ENGINE_STOPPED) void this.retry();
  }

  /** Its tab closed, or its project went: what is drawn stays, for the history to bring back. */
  close(): void {
    const waiting = this.#state.status === 'loading' || this.#making !== null;
    this.#drop();
    if (waiting) this.#fail(null);
  }
}
