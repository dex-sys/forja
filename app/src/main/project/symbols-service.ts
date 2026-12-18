import type { ProjectState } from '@shared/project';
import { MAX_SYMBOL_QUERY } from '@shared/code';
import { Methods, type ProjectSummary, type SymbolSearchResult } from '@shared/protocol';
import { isCancelled, type TreeEngine } from './tree-service';

/** Hits asked of the engine: more than a screen of them would not be read. */
export const SYMBOL_LIMIT = 50;

/** `code:symbols` takes one query, trimmed, of 1 to MAX_SYMBOL_QUERY characters. */
export function parseSymbolArgs(args: readonly unknown[]): [string] {
  const [query] = args;
  if (args.length !== 1 || typeof query !== 'string') throw new Error('Expected one query');
  const trimmed = query.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SYMBOL_QUERY || trimmed.includes('\0')) {
    throw new Error('Invalid query');
  }
  return [trimmed];
}

/**
 * Go to class or symbol (S2-05), for the renderer. A new search cancels the one still running,
 * which answers `null`, as does a search whose project closed meanwhile.
 */
export class SymbolsService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  #running: AbortController | undefined;

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  async search(query: string): Promise<SymbolSearchResult | null> {
    this.#running?.abort();
    const abort = new AbortController();
    this.#running = abort;
    try {
      const project = this.#openProject();
      const result = await this.#engine.request<SymbolSearchResult>(
        Methods.symbolsSearch,
        { query, limit: SYMBOL_LIMIT },
        abort.signal,
      );
      return abort.signal.aborted || !this.#stillOpen(project) ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e)) return null;
      throw e;
    } finally {
      if (this.#running === abort) this.#running = undefined;
    }
  }

  #openProject(): ProjectSummary {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    return state.project;
  }

  #stillOpen(project: ProjectSummary): boolean {
    const state = this.#state();
    return state.kind === 'open' && state.project === project;
  }
}
