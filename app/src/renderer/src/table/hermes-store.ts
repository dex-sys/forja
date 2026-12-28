// The tables of a Hermes file (S3-14), outside React like the strings table's: coming back to the
// file finds them as they were.
import { ENGINE_STOPPED } from '@shared/project';
import type {
  HermesContentResult,
  HermesFunction,
  HermesString,
  HermesTable,
} from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';
import { needleOf, spanOf, type Needle } from './table-model';
import { among, FILTER_SLICE_MS, identity, nextRequest, type Shown } from './table-store';

export interface HermesApi {
  hermes(request: number, nodeId: string, from: number): Promise<HermesContentResult | null>;
  cancel(request: number): Promise<void>;
}

/** What is shown for a function without a name. */
export const ANONYMOUS = '(anonymous)';

export interface ListSnapshot {
  readonly filter: string;
  readonly needle: Needle | null;
  readonly shown: Shown;
  /** The filter has not gone through every row yet. */
  readonly filtering: boolean;
  /** The selected row, by its index; null before one is chosen. */
  readonly current: number | null;
  readonly anchor: number | null;
  readonly all: boolean;
  /** Changes when a row is to be brought into sight: see `RowList.takeShow`. */
  readonly shows: number;
}

/** One of the two tables: its rows, what its filter lets through and what is selected. */
export class RowList<T> {
  /** Only ever appended to. */
  readonly rows: T[] = [];
  /** The text the filter looks in. */
  readonly textOf: (row: T) => string;
  #scroll = 0;
  readonly #listeners = new Set<() => void>();
  #matches: number[] = [];
  #scanned = 0;
  #job = 0;
  #pumping = false;
  #published = 0;
  /** The row a search asked for, still to arrive. */
  #wanted: number | null = null;
  /** The chosen row is still to be brought into sight. */
  #toShow = false;
  #state: ListSnapshot = {
    filter: '',
    needle: null,
    shown: identity(0),
    filtering: false,
    current: null,
    anchor: null,
    all: false,
    shows: 0,
  };

  constructor(textOf: (row: T) => string) {
    this.textOf = textOf;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): ListSnapshot => this.#state;

  #set(change: Partial<ListSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Where the list was left. */
  get scroll(): number {
    return this.#scroll;
  }

  keepScroll(top: number): void {
    this.#scroll = top;
  }

  append(rows: readonly T[]): void {
    for (const row of rows) this.rows.push(row);
    this.#pump();
    this.#reach();
  }

  /** Chooses a row and brings it into sight, now or once it arrives; the filter goes. */
  show(row: number): void {
    if (this.#state.filter !== '') this.setFilter('');
    this.#wanted = row;
    this.#reach();
  }

  #reach(): void {
    const row = this.#wanted;
    if (row === null || row >= this.rows.length) return;
    this.#wanted = null;
    this.#toShow = true;
    this.#set({ current: row, anchor: null, all: false, shows: this.#state.shows + 1 });
  }

  /** The user has gone on: the row still to arrive is not chosen when it does. */
  forgetWanted(): void {
    this.#wanted = null;
  }

  /** Whether the chosen row is to be brought into sight: told once. */
  takeShow(): boolean {
    const show = this.#toShow;
    this.#toShow = false;
    return show;
  }

  clear(): void {
    this.rows.length = 0;
    this.#set({ current: null, anchor: null, all: false });
    this.#restart();
  }

  setFilter(filter: string): void {
    this.#wanted = null;
    this.#scroll = 0;
    this.#set({ filter, needle: needleOf(filter), anchor: null, all: false });
    this.#restart();
  }

  #restart(): void {
    this.#job++;
    this.#matches = [];
    this.#scanned = 0;
    this.#published = -Infinity;
    this.#pumping = false;
    this.#pump();
  }

  /** Goes through the rows not filtered yet, a slice of time at a time (RNF-01). */
  #pump(): void {
    const { needle } = this.#state;
    if (!needle) {
      this.#set({ shown: identity(this.rows.length), filtering: false });
      return;
    }
    if (this.#pumping) return;
    this.#pumping = true;
    const job = this.#job;
    const step = () => {
      if (job !== this.#job) return;
      const until = performance.now() + FILTER_SLICE_MS;
      while (this.#scanned < this.rows.length) {
        const row = this.rows[this.#scanned];
        if (row !== undefined && spanOf(this.textOf(row), needle)) {
          this.#matches.push(this.#scanned);
        }
        this.#scanned++;
        if ((this.#scanned & 63) === 0 && performance.now() > until) break;
      }
      const more = this.#scanned < this.rows.length;
      this.#pumping = more;
      const now = performance.now();
      if (!more || now - this.#published >= 100) {
        this.#published = now;
        this.#set({ shown: among(this.#matches, this.#matches.length), filtering: more });
      }
      if (more) setTimeout(step, 0);
    };
    step();
  }

  /** The row Enter and copy act on: the chosen one, or the first if it is hidden. */
  current(): number | null {
    const { current, shown } = this.#state;
    if (current !== null && shown.positionOf(current) >= 0) return current;
    return shown.count > 0 ? shown.at(0) : null;
  }

  select(row: number, extend = false): void {
    const { current, anchor, all } = this.#state;
    const next = extend ? (anchor ?? current ?? row) : null;
    if (row === current && next === anchor && !all) return;
    this.#set({ current: row, anchor: next, all: false });
  }

  selectAll(): void {
    this.#wanted = null;
    this.#set({ all: true, anchor: null });
  }

  /** The first and last position selected, or null with nothing to select. */
  range(): readonly [number, number] | null {
    const { shown, anchor, all } = this.#state;
    const current = this.current();
    if (current === null) return null;
    if (all) return [0, shown.count - 1];
    const at = shown.positionOf(current);
    const other = anchor === null ? at : shown.positionOf(anchor);
    if (other < 0) return [at, at];
    return [Math.min(at, other), Math.max(at, other)];
  }

  selected(): T[] {
    const range = this.range();
    const out: T[] = [];
    if (!range) return out;
    for (let i = range[0]; i <= range[1]; i++) {
      const row = this.rows[this.#state.shown.at(i)];
      if (row !== undefined) out.push(row);
    }
    return out;
  }
}

export interface HermesSnapshot {
  readonly status: 'idle' | 'loading' | 'done' | 'failed';
  /** Why it failed; null if it was not finished. */
  readonly error: string | null;
  /** What the file says of itself; null until the first answer. */
  readonly head: Omit<HermesContentResult, 'functions' | 'strings'> | null;
  readonly tab: HermesTable;
}

export class HermesStore {
  readonly strings = new RowList<HermesString>((s) => s[0]);
  readonly functions = new RowList<HermesFunction>((f) => f[0] || ANONYMOUS);
  readonly #api: HermesApi;
  readonly #nodeId: string;
  readonly #listeners = new Set<() => void>();
  #asking: number | null = null;
  #state: HermesSnapshot = { status: 'idle', error: null, head: null, tab: 'strings' };

  constructor(api: HermesApi, nodeId: string) {
    this.#api = api;
    this.#nodeId = nodeId;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): HermesSnapshot => this.#state;

  #set(change: Partial<HermesSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  setTab(tab: HermesSnapshot['tab']): void {
    this.#set({ tab });
  }

  /** A row of a table, chosen and in sight: where a search found something. */
  show(table: HermesTable, row: number): void {
    this.setTab(table);
    this[table].show(row);
  }

  /** Reads what is still to be read; also after an answer dropped by opening an APK again. */
  run(): void {
    const { status, error } = this.#state;
    if (this.#asking !== null || status === 'done') return;
    if (status === 'failed' && error !== null) return;
    void this.#load();
  }

  /** On show again before its pane had gone: what close() stopped goes on. */
  resume(): void {
    if (this.#state.status === 'loading') this.run();
  }

  /** The engine is back (S3-11): what failed because it had stopped is read again. */
  engineBack(): void {
    if (this.#state.error === ENGINE_STOPPED) this.retry();
  }

  async #load(): Promise<void> {
    const request = nextRequest();
    this.#asking = request;
    this.#set({ status: 'loading', error: null });
    try {
      for (;;) {
        const from = Math.max(this.strings.rows.length, this.functions.rows.length);
        const answer = await this.#api.hermes(request, this.#nodeId, from);
        if (this.#asking !== request) return;
        // Cancelled by nothing of ours: it says so, rather than wait for ever.
        if (!answer) {
          this.#set({ status: 'failed' });
          break;
        }
        const { functions, strings, ...head } = answer;
        this.#set({ head });
        this.strings.append(strings);
        this.functions.append(functions);
        const done =
          (strings.length === 0 && functions.length === 0) ||
          (this.strings.rows.length >= head.stringRows &&
            this.functions.rows.length >= head.functionRows);
        if (done) {
          this.#set({ status: 'done' });
          break;
        }
      }
    } catch (e) {
      if (this.#asking !== request) return;
      this.#set({ status: 'failed', error: ipcErrorMessage(e) });
    }
    this.#asking = null;
  }

  retry(): void {
    if (this.#state.status !== 'failed') return;
    this.strings.clear();
    this.functions.clear();
    this.#set({ status: 'idle', error: null, head: null });
    this.run();
  }

  /** The request under way is cancelled; what has arrived stays. */
  close(): void {
    const asking = this.#asking;
    if (asking === null) return;
    this.#asking = null;
    void this.#api.cancel(asking);
  }
}
