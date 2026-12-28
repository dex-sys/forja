// Runs one global search (S2-07): names first, then the resources and the code at once, a range
// of items per request, so results arrive as they are found and Stop takes effect at once.
import { MAX_PLACES, SEARCH_RANGE } from '@shared/code';
import type {
  SearchGroup,
  SearchQuery,
  SearchTextResult,
  SymbolHit,
  SymbolSearchResult,
  TextScope,
} from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';
import type { SearchOptions } from './options';

/** The calls a search makes (window.forja.code in the app). */
export interface SearchApi {
  searchStart(query: SearchQuery): Promise<number>;
  searchNames(search: number): Promise<SymbolSearchResult | null>;
  searchText(
    search: number,
    scope: TextScope,
    from: number,
    to: number,
  ): Promise<SearchTextResult | null>;
  searchStop(): Promise<void>;
}

/** Requests in flight for each scope: the engine decompiles for the code. */
export const WORKERS: Readonly<Record<TextScope, number>> = { code: 4, resources: 1 };
/** The list takes new results at most this often. */
export const PUBLISH_MS = 100;

export interface ScopeState {
  /** In the order of their items. */
  readonly groups: readonly SearchGroup[];
  /** Items searched, of `total` (null until the first answer). */
  readonly done: number;
  readonly total: number | null;
}

export interface RunState {
  readonly phase: 'running' | 'done' | 'stopped' | 'capped' | 'failed';
  readonly names: {
    readonly hits: readonly SymbolHit[];
    readonly more: boolean;
    readonly pending: boolean;
  };
  /** Null for a scope that is off. */
  readonly code: ScopeState | null;
  readonly resources: ScopeState | null;
  /** Items that could not be searched. */
  readonly failed: number;
  /** Files searched only in part. */
  readonly partial: number;
  /** Why the search failed. */
  readonly error: string | null;
  /** The engine could not compile the query as a regex. */
  readonly invalid: string | null;
}

const BAD_REGEX = 'Not a valid regular expression';

interface Scope {
  groups: SearchGroup[];
  done: number;
  total: number | null;
  /** The first item no worker has taken. */
  cursor: number;
  snapshot: ScopeState | null;
}

const newScope = (): Scope => ({ groups: [], done: 0, total: null, cursor: 0, snapshot: null });

/** Keeps the groups sorted: answers come in any order. */
function insert(groups: SearchGroup[], group: SearchGroup): void {
  let lo = 0;
  let hi = groups.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((groups[mid]?.index ?? 0) < group.index) lo = mid + 1;
    else hi = mid;
  }
  groups.splice(lo, 0, group);
}

function snapshotOf(scope: Scope): ScopeState {
  scope.snapshot ??= { groups: [...scope.groups], done: scope.done, total: scope.total };
  return scope.snapshot;
}

export function runSearch(
  api: SearchApi,
  query: string,
  options: SearchOptions,
  publish: (state: RunState) => void,
): { stop(): void } {
  const { matchCase, wholeWord, regex, scopes } = options;
  let phase: RunState['phase'] = 'running';
  let names: RunState['names'] = { hits: [], more: false, pending: scopes.names };
  const code = scopes.code ? newScope() : null;
  const resources = scopes.resources ? newScope() : null;
  let failed = 0;
  let partial = 0;
  let places = 0;
  let error: string | null = null;
  let invalid: string | null = null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let published = 0;
  const emit = () => {
    clearTimeout(timer);
    timer = undefined;
    published = Date.now();
    publish({
      phase,
      names,
      code: code && snapshotOf(code),
      resources: resources && snapshotOf(resources),
      failed,
      partial,
      error,
      invalid,
    });
  };
  const changed = () => {
    if (timer !== undefined) return;
    const wait = published + PUBLISH_MS - Date.now();
    if (wait <= 0) emit();
    else timer = setTimeout(emit, wait);
  };
  // Read through a function: after an await, TypeScript would still take it for 'running'.
  const running = () => phase === 'running';
  const end = (to: RunState['phase']) => {
    if (!running()) return;
    phase = to;
    emit();
  };
  const halt = (to: RunState['phase']) => {
    if (!running()) return;
    void api.searchStop();
    end(to);
  };
  const fail = (e: unknown) => {
    if (!running()) return;
    const message = ipcErrorMessage(e);
    const at = message.indexOf(BAD_REGEX);
    if (at >= 0) invalid = message.slice(at);
    else error = message;
    halt('failed');
  };

  const worker = async (search: number, kind: TextScope, scope: Scope) => {
    while (running() && (scope.total === null || scope.cursor < scope.total)) {
      let at = scope.cursor;
      const to = at + SEARCH_RANGE;
      scope.cursor = to;
      while (running()) {
        const answer = await api.searchText(search, kind, at, to);
        if (!running()) return;
        // Over in the main process: another search, or another project.
        if (!answer) {
          end('stopped');
          return;
        }
        scope.total = answer.total;
        scope.done += Math.max(0, answer.next - at);
        failed += answer.failed;
        partial += answer.partial;
        for (const group of answer.groups) {
          insert(scope.groups, group);
          places += group.places.length;
        }
        scope.snapshot = null;
        if (places >= MAX_PLACES) {
          halt('capped');
          return;
        }
        changed();
        // An answer that does not move on would be asked for again for ever.
        if (answer.next <= at || answer.next >= Math.min(to, answer.total)) break;
        at = answer.next;
      }
    }
  };

  const run = async () => {
    const search = await api.searchStart({ query, matchCase, wholeWord, regex });
    if (!running()) return;
    if (scopes.names) {
      const found = await api.searchNames(search);
      if (!running()) return;
      if (!found) {
        end('stopped');
        return;
      }
      names = { hits: found.hits, more: found.more, pending: false };
      changed();
    }
    const workers: Promise<void>[] = [];
    for (const [kind, scope] of [
      ['resources', resources],
      ['code', code],
    ] as const) {
      if (!scope) continue;
      for (let i = 0; i < WORKERS[kind]; i++) {
        // One failure ends the search at once, not after the other workers.
        workers.push(worker(search, kind, scope).catch(fail));
      }
    }
    await Promise.all(workers);
    end('done');
  };

  emit();
  run().catch(fail);
  return {
    stop: () => {
      halt('stopped');
    },
  };
}
