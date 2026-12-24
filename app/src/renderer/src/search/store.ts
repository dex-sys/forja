// The state of the search of one project (S2-07), outside React: the pane subscribes to it, so
// results arriving redraw the pane and nothing else, and it outlives the tab being closed.
import { ENGINE_STOPPED } from '@shared/project';
import { DEFAULT_OPTIONS, isRunnable, seedQuery, toggleFlag, toggleScope } from './options';
import type { Flag, SearchOptions, SearchScopes } from './options';
import { decideExpansion } from './model';
import { runSearch, type RunState, type SearchApi } from './runner';

export interface SearchSnapshot {
  readonly query: string;
  readonly options: SearchOptions;
  /** The last search; null before the first. */
  readonly run: RunState | null;
  /** Sections and groups, open or closed. */
  readonly expansion: ReadonlyMap<string, boolean>;
  /** This search is the first to decompile the whole APK: it takes long. */
  readonly firstCode: boolean;
}

export class SearchStore {
  readonly #api: SearchApi;
  readonly #listeners = new Set<() => void>();
  #running: { stop(): void } | null = null;
  /** What the last search was of. */
  #asked: { readonly query: string; readonly options: SearchOptions } | undefined;
  /** A search of the code has gone to its end. */
  #codeSearched = false;
  #state: SearchSnapshot = {
    query: '',
    options: DEFAULT_OPTIONS,
    run: null,
    expansion: new Map(),
    firstCode: false,
  };

  constructor(api: SearchApi) {
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): SearchSnapshot => this.#state;

  #set(change: Partial<SearchSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Typing does not search; it does take back a complaint about the regex. */
  setQuery(query: string): void {
    const { run } = this.#state;
    this.#set({ query, run: run && run.invalid !== null ? null : run });
  }

  /** A one-line selection in the code becomes the query; it is not run. */
  seed(selected: string): void {
    const { query, options } = this.#state;
    const next = seedQuery(selected, query, options.regex);
    if (next !== query) this.setQuery(next);
  }

  toggle(flag: Flag): void {
    this.#change(toggleFlag(this.#state.options, flag));
  }

  toggleScope(scope: keyof SearchScopes): void {
    this.#change(toggleScope(this.#state.options, scope));
  }

  /** After a search, a change of options searches again. */
  #change(options: SearchOptions): void {
    if (options === this.#state.options) return;
    this.#set({ options });
    if (this.#state.run !== null) this.run();
  }

  run(): void {
    const { query, options } = this.#state;
    if (!isRunnable(query)) return;
    this.#asked = { query, options };
    // The old one stops first: its stop must not reach the new one.
    this.#running?.stop();
    this.#set({ expansion: new Map(), firstCode: options.scopes.code && !this.#codeSearched });
    this.#running = runSearch(this.#api, query, options, (run) => {
      if (run.phase === 'done' && run.code) this.#codeSearched = true;
      this.#set({ run, expansion: decideExpansion(this.#state.expansion, run) });
    });
  }

  /** By the user, or with its tab: it is not one to repeat when the engine is back. */
  stop(): void {
    this.#asked = undefined;
    this.#running?.stop();
  }

  /** The engine stopped (S3-11): the next one has decompiled nothing. */
  engineLost(): void {
    this.#codeSearched = false;
  }

  /** The engine is back: the search it stopped under is run again, if it is still what is asked. */
  engineBack(): void {
    const { run, query, options } = this.#state;
    if (run?.error !== ENGINE_STOPPED) return;
    if (this.#asked?.query === query && this.#asked.options === options) this.run();
  }

  /** The user opened or closed rows: `open` holds every open key. */
  setExpanded(open: ReadonlySet<unknown>): void {
    const expansion = new Map([...this.#state.expansion.keys()].map((k) => [k, open.has(k)]));
    this.#set({ expansion });
  }
}
