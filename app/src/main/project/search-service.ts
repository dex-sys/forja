import { MAX_PLACES, MAX_SEARCH_QUERY, SEARCH_RANGE } from '@shared/code';
import type { ProjectState } from '@shared/project';
import {
  Methods,
  type ProjectSummary,
  type SearchGroup,
  type SearchQuery,
  type SearchTextResult,
  type SymbolSearchResult,
  type TextScope,
} from '@shared/protocol';
import { isCancelled, type TreeEngine } from './tree-service';

/** Names asked of the engine: more than that would not be read. */
export const NAMES_LIMIT = 500;

function isSearchNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** `code:search-start` takes the query and its options. */
export function parseSearchStartArgs(args: readonly unknown[]): [SearchQuery] {
  const [options] = args;
  if (args.length !== 1 || typeof options !== 'object' || options === null) {
    throw new Error('Expected a search');
  }
  const { query, matchCase, wholeWord, regex } = options as Partial<Record<string, unknown>>;
  if (
    typeof query !== 'string' ||
    query.trim() === '' ||
    query.length > MAX_SEARCH_QUERY ||
    /[\n\r\0]/.test(query)
  ) {
    throw new Error('Invalid query');
  }
  if (
    typeof matchCase !== 'boolean' ||
    typeof wholeWord !== 'boolean' ||
    typeof regex !== 'boolean'
  ) {
    throw new Error('Invalid search options');
  }
  return [{ query, matchCase, wholeWord, regex }];
}

/** `code:search-names` takes the search's number. */
export function parseSearchNamesArgs(args: readonly unknown[]): [number] {
  const [search] = args;
  if (args.length !== 1 || !isSearchNumber(search)) throw new Error('Expected a search number');
  return [search];
}

/** `code:search-text` takes the search's number, a scope and a range of its items. */
export function parseSearchTextArgs(args: readonly unknown[]): [number, TextScope, number, number] {
  const [search, scope, from, to] = args;
  if (args.length !== 4 || !isSearchNumber(search) || (scope !== 'code' && scope !== 'resources')) {
    throw new Error('Expected a search number, a scope and a range');
  }
  if (!isSearchNumber(from) || !isSearchNumber(to) || to <= from || to - from > SEARCH_RANGE) {
    throw new Error('Invalid range');
  }
  return [search, scope, from, to];
}

interface Running {
  readonly search: number;
  readonly query: SearchQuery;
  readonly project: ProjectSummary;
  readonly abort: AbortController;
  /** Places still to be passed on before the search is over. */
  room: number;
}

/**
 * The groups, up to `room` places in all. One answer can hold many times the places a search
 * keeps, and copying them all to the renderer is a long task there (RNF-01).
 */
function trim(groups: readonly SearchGroup[], room: number): SearchGroup[] {
  const kept: SearchGroup[] = [];
  for (const group of groups) {
    if (room <= 0) break;
    kept.push(
      group.places.length > room ? { ...group, places: group.places.slice(0, room) } : group,
    );
    room -= group.places.length;
  }
  return kept;
}

/**
 * Global search (S2-07), for the renderer. One search at a time: starting one, or stopping,
 * cancels everything the previous one still has in the engine, and its requests answer `null`
 * from then on, as do those of a project that closed meanwhile.
 */
export class SearchService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  #count = 0;
  #running: Running | undefined;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  start(query: SearchQuery): number {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    this.stop();
    const search = ++this.#count;
    const abort = new AbortController();
    this.#running = { search, query, project: state.project, abort, room: MAX_PLACES };
    return search;
  }

  names(search: number): Promise<SymbolSearchResult | null> {
    return this.#ask(search, Methods.searchNames, { limit: NAMES_LIMIT });
  }

  async text(
    search: number,
    scope: TextScope,
    from: number,
    to: number,
  ): Promise<SearchTextResult | null> {
    const running = this.#running;
    const result = await this.#ask<SearchTextResult>(search, Methods.searchText, {
      scope,
      from,
      to,
    });
    // #ask answers only for the search that was running when asked.
    if (!result || !running) return null;
    const groups = trim(result.groups, running.room);
    running.room -= groups.reduce((n, g) => n + g.places.length, 0);
    return { ...result, groups };
  }

  stop(): void {
    this.#running?.abort.abort();
    this.#running = undefined;
  }

  async #ask<R>(search: number, method: string, params: object): Promise<R | null> {
    const running = this.#running;
    if (running?.search !== search) return null;
    const { abort, query, project } = running;
    try {
      const result = await this.#engine.request<R>(method, { ...query, ...params }, abort.signal);
      const state = this.#state();
      const sameProject = state.kind === 'open' && state.project === project;
      return abort.signal.aborted || !sameProject ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      throw e;
    }
  }
}
