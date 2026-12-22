// What the search pane asks for (S2-07): the query, its three options and where to look.
import { MAX_SEARCH_QUERY } from '@shared/code';
import { escapeRegExp } from '../code/find';

export interface SearchScopes {
  readonly names: boolean;
  readonly code: boolean;
  readonly resources: boolean;
}

export interface SearchOptions {
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  readonly regex: boolean;
  readonly scopes: SearchScopes;
}

export const DEFAULT_OPTIONS: SearchOptions = {
  matchCase: false,
  wholeWord: false,
  regex: false,
  scopes: { names: true, code: true, resources: true },
};

export type Flag = 'matchCase' | 'wholeWord' | 'regex';

export function toggleFlag(options: SearchOptions, flag: Flag): SearchOptions {
  return { ...options, [flag]: !options[flag] };
}

/** A scope on or off; the last one stays on (the same object back). */
export function toggleScope(options: SearchOptions, scope: keyof SearchScopes): SearchOptions {
  const scopes = { ...options.scopes, [scope]: !options.scopes[scope] };
  return scopes.names || scopes.code || scopes.resources ? { ...options, scopes } : options;
}

/** Whether the engine takes the query: not blank, one line, not too long. Spaces count. */
export function isRunnable(query: string): boolean {
  return query.trim() !== '' && query.length <= MAX_SEARCH_QUERY && !/[\n\r\0]/.test(query);
}

/**
 * The query when the search opens over a selection in the code: a one-line selection, escaped in
 * regex mode so it finds itself; else what was there.
 */
export function seedQuery(selected: string, current: string, regex: boolean): string {
  if (!isRunnable(selected)) return current;
  const seed = regex ? escapeRegExp(selected) : selected;
  return isRunnable(seed) ? seed : current;
}
