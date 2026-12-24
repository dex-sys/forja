// The state of the strings table (S2-11), outside React, like the graphs': it outlives its tab,
// so coming back finds it as it was (language, filter, selection and scroll).
import { ENGINE_STOPPED } from '@shared/project';
import type { ResourceStringsResult, StringLocale, StringRow } from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';
import { needleOf, rowMatches, type FilterIn, type Needle } from './table-model';

export interface TableApi {
  strings(request: number, locale: string, from: number): Promise<ResourceStringsResult | null>;
  cancel(request: number): Promise<void>;
}

/** Filtering takes the thread this long at most before letting it go (RNF-01). */
export const FILTER_SLICE_MS = 10;
/** A long filtering shows what it has this often. */
const PUBLISH_MS = 100;

/** The rows of one language, as they arrive. */
export interface Loaded {
  /** Only ever appended to. */
  readonly rows: readonly StringRow[];
  readonly status: 'idle' | 'loading' | 'done' | 'failed';
  /** Null until the first answer. */
  readonly total: number | null;
  readonly left: number;
  readonly unread: number;
  /** Why it failed; null if it was not finished. */
  readonly error: string | null;
}

/** The rows the filter lets through, in order: `at` gives the index in the language's rows. */
export interface Shown {
  readonly count: number;
  at(position: number): number;
  /** Where the row of that index is; -1 if the filter hides it. */
  positionOf(row: number): number;
}

export interface TableSnapshot {
  readonly locales: readonly StringLocale[] | null;
  readonly locale: string;
  readonly loaded: Loaded;
  /** The default values, for the other languages' panel. */
  readonly defaults: Loaded;
  readonly filter: { readonly text: string; readonly in: FilterIn };
  readonly needle: Needle | null;
  readonly shown: Shown;
  /** The filter has not gone through every row yet. */
  readonly filtering: boolean;
  /** The selected row, by its index; null before one is chosen. */
  readonly current: number | null;
  /** The other end of a range; null with one row selected. */
  readonly anchor: number | null;
  /** Every row the filter shows is selected. */
  readonly all: boolean;
}

const EMPTY: Loaded = { rows: [], status: 'idle', total: null, left: 0, unread: 0, error: null };

export const identity = (count: number): Shown => ({
  count,
  at: (position) => position,
  positionOf: (row) => (row >= 0 && row < count ? row : -1),
});

/** `matches` is in order, and only grows past `count`. */
export const among = (matches: readonly number[], count: number): Shown => ({
  count,
  at: (position) => matches[position] ?? -1,
  positionOf: (row) => {
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((matches[mid] ?? 0) < row) lo = mid + 1;
      else hi = mid;
    }
    return matches[lo] === row && lo < count ? lo : -1;
  },
});

/** Numbers every request of the table's: what one is cancelled by. */
let requests = 0;

/** A request's number. The strings and Hermes's tables share the service that cancels by it. */
export const nextRequest = (): number => ++requests;

export class TableStore {
  readonly #api: TableApi;
  readonly #listeners = new Set<() => void>();
  readonly #cache = new Map<string, Loaded>();
  /** The request on its way, and what it is for. */
  #asking: { readonly request: number; readonly locale: string } | null = null;
  #matches: number[] = [];
  #scanned = 0;
  /** A new filter or language makes the filtering under way stop. */
  #job = 0;
  #pumping = false;
  #published = 0;
  /** Whether the user has chosen the language. */
  #chosen: boolean;
  #scroll = 0;
  #state: TableSnapshot;

  constructor(api: TableApi, locale: string | null = null) {
    this.#api = api;
    this.#chosen = locale !== null;
    this.#state = {
      locales: null,
      locale: locale ?? '',
      loaded: EMPTY,
      defaults: EMPTY,
      filter: { text: '', in: 'both' },
      needle: null,
      shown: identity(0),
      filtering: false,
      current: null,
      anchor: null,
      all: false,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): TableSnapshot => this.#state;

  #set(change: Partial<TableSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Reads what is still to be read: the language on show, then the default values. */
  run(): void {
    if (this.#asking) return;
    const { locale } = this.#state;
    const next = [locale, ''].find((l) => {
      const status = this.#cache.get(l)?.status ?? 'idle';
      return status === 'idle' || status === 'loading';
    });
    if (next !== undefined) void this.#load(next);
  }

  async #load(locale: string): Promise<void> {
    const request = nextRequest();
    this.#asking = { request, locale };
    let loaded: Loaded = { ...(this.#cache.get(locale) ?? EMPTY), status: 'loading', error: null };
    this.#put(locale, loaded);
    // The shared empty list is never appended to.
    const list = loaded.rows === EMPTY.rows ? [] : (loaded.rows as StringRow[]);
    try {
      for (;;) {
        const answer = await this.#api.strings(request, locale, list.length);
        if (this.#stale(request)) return;
        // Cancelled by nothing of ours: it says so, rather than wait for ever.
        if (!answer) {
          this.#put(locale, { ...loaded, status: 'failed' });
          break;
        }
        for (const row of answer.strings) list.push(row);
        const done = answer.strings.length === 0 || list.length >= answer.total;
        loaded = {
          rows: list,
          status: done ? 'done' : 'loading',
          total: answer.total,
          left: answer.left,
          unread: answer.unread,
          error: null,
        };
        this.#set({ locales: answer.locales });
        this.#put(locale, loaded);
        // An APK without default values: the first language it has.
        const first = answer.locales[0];
        if (!this.#chosen && this.#state.locale === '' && first && first.id !== '') {
          this.#asking = null;
          this.setLocale(first.id);
          return;
        }
        if (done) break;
      }
    } catch (e) {
      if (this.#stale(request)) return;
      this.#put(locale, { ...loaded, status: 'failed', error: ipcErrorMessage(e) });
    }
    this.#asking = null;
    this.run();
  }

  /** Another request, or none, has taken the place of this one. */
  #stale(request: number): boolean {
    return this.#asking?.request !== request;
  }

  #put(locale: string, loaded: Loaded): void {
    this.#cache.set(locale, loaded);
    const change: { loaded?: Loaded; defaults?: Loaded } = {};
    if (locale === '') change.defaults = loaded;
    if (locale === this.#state.locale) change.loaded = loaded;
    this.#set(change);
    if (locale === this.#state.locale) this.#pump();
  }

  retry(): void {
    const { locale, loaded } = this.#state;
    if (loaded.status !== 'failed') return;
    // From the start: what was read may no longer be what the engine has.
    this.#put(locale, EMPTY);
    this.#restart();
    this.run();
  }

  /** The engine is back (S3-11): what it could not answer is asked again, from the start. */
  engineBack(): void {
    for (const [locale, { status, error }] of [...this.#cache]) {
      if (status !== 'failed' || error !== ENGINE_STOPPED) continue;
      this.#put(locale, EMPTY);
      if (locale === this.#state.locale) this.#restart();
    }
    this.run();
  }

  setLocale(locale: string): void {
    this.#chosen = true;
    if (locale === this.#state.locale) return;
    // What was being read of another language is read when it is on show again.
    this.close();
    this.#scroll = 0;
    this.#set({
      locale,
      loaded: this.#cache.get(locale) ?? EMPTY,
      current: null,
      anchor: null,
      all: false,
    });
    this.#restart();
    this.run();
  }

  setFilter(change: Partial<TableSnapshot['filter']>): void {
    const filter = { ...this.#state.filter, ...change };
    this.#scroll = 0;
    this.#set({ filter, needle: needleOf(filter.text), anchor: null, all: false });
    this.#restart();
  }

  /** Filters from the first row again. */
  #restart(): void {
    this.#job++;
    this.#matches = [];
    this.#scanned = 0;
    // The first slice shows at once: what is on screen is of another filter.
    this.#published = -Infinity;
    this.#pumping = false;
    this.#pump();
  }

  /** Goes through the rows not filtered yet, a slice of time at a time. */
  #pump(): void {
    const { needle, filter, loaded } = this.#state;
    if (!needle) {
      this.#set({ shown: identity(loaded.rows.length), filtering: false });
      return;
    }
    if (this.#pumping) return;
    this.#pumping = true;
    const job = this.#job;
    const step = () => {
      if (job !== this.#job) return;
      const { rows } = this.#state.loaded;
      const until = performance.now() + FILTER_SLICE_MS;
      while (this.#scanned < rows.length) {
        const row = rows[this.#scanned];
        if (row && rowMatches(row, needle, filter.in)) this.#matches.push(this.#scanned);
        this.#scanned++;
        if ((this.#scanned & 63) === 0 && performance.now() > until) break;
      }
      const more = this.#scanned < rows.length;
      this.#pumping = more;
      const now = performance.now();
      if (!more || now - this.#published >= PUBLISH_MS) {
        this.#published = now;
        this.#set({ shown: among(this.#matches, this.#matches.length), filtering: more });
      }
      if (more) setTimeout(step, 0);
    };
    step();
  }

  /** Where the list was left. */
  get scroll(): number {
    return this.#scroll;
  }

  keepScroll(top: number): void {
    this.#scroll = top;
  }

  /** Selects the row of that index; `extend`: keeping the other end of a range. */
  select(row: number, extend = false): void {
    const { current, anchor, all } = this.#state;
    const next = extend ? (anchor ?? current ?? row) : null;
    if (row === current && next === anchor && !all) return;
    this.#set({ current: row, anchor: next, all: false });
  }

  selectAll(): void {
    this.#set({ all: true, anchor: null });
  }

  /** The request under way is cancelled; the state stays for the next time. */
  close(): void {
    const asking = this.#asking;
    if (!asking) return;
    this.#asking = null;
    void this.#api.cancel(asking.request);
  }
}

/** The row the panel shows and Enter opens: the chosen one, or the first if it is hidden. */
export function currentOf({ current, shown }: TableSnapshot): number | null {
  if (current !== null && shown.positionOf(current) >= 0) return current;
  return shown.count > 0 ? shown.at(0) : null;
}

/** Rows are still to come, from the engine or from the filter. */
export const isBusy = ({ loaded, filtering }: TableSnapshot): boolean =>
  filtering || loaded.status === 'loading' || loaded.status === 'idle';

/** The first and last position selected, or null with nothing to select. */
export function rangeOf(state: TableSnapshot): readonly [number, number] | null {
  const { shown, anchor, all } = state;
  const current = currentOf(state);
  if (current === null) return null;
  if (all) return [0, shown.count - 1];
  const at = shown.positionOf(current);
  const other = anchor === null ? at : shown.positionOf(anchor);
  if (other < 0) return [at, at];
  return [Math.min(at, other), Math.max(at, other)];
}

export function selectedRows(state: TableSnapshot): StringRow[] {
  const range = rangeOf(state);
  if (!range) return [];
  const out: StringRow[] = [];
  for (let i = range[0]; i <= range[1]; i++) {
    const row = state.loaded.rows[state.shown.at(i)];
    if (row) out.push(row);
  }
  return out;
}
