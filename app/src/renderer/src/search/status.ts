// What the pane says about a search (S2-07).
import { MAX_PLACES } from '@shared/code';
import { formatCount } from '../format';
import { strings } from '../strings';
import { countMatches } from './model';
import type { RunState, ScopeState } from './runner';

const text = strings.search;

/** How far the search of the text has got, from 0 to 1; null while that is not known. */
export function progressOf(run: RunState): number | null {
  const scopes = [run.code, run.resources].filter((s): s is ScopeState => s !== null);
  if (scopes.length === 0 || scopes.some((s) => s.total === null)) return null;
  const total = scopes.reduce((n, s) => n + (s.total ?? 0), 0);
  return total === 0 ? 1 : scopes.reduce((n, s) => n + s.done, 0) / total;
}

/** What it is doing now: it changes many times a second, so it is only shown, not announced. */
function running(run: RunState): string {
  if (run.names.pending) return text.searchingNames;
  const { code, resources } = run;
  if (code && (code.total === null || code.done < code.total)) {
    return code.total === null
      ? text.starting
      : text.searchingCode(formatCount(code.done), formatCount(code.total));
  }
  if (resources?.total != null) {
    return text.searchingResources(formatCount(resources.done), formatCount(resources.total));
  }
  return text.starting;
}

/** What was found, in a sentence or two. */
function summary(run: RunState): string {
  const parts: string[] = [];
  const names = run.names.hits.length;
  if (names > 0) {
    parts.push(text.names_found(names, formatCount(names) + (run.names.more ? '+' : '')) + '.');
  }
  const classes = run.code?.groups ?? [];
  const files = run.resources?.groups ?? [];
  if (classes.length + files.length > 0) {
    const { count, capped } = countMatches([...classes, ...files]);
    const where = [
      classes.length > 0 ? text.classes(classes.length, formatCount(classes.length)) : null,
      files.length > 0 ? text.files(files.length, formatCount(files.length)) : null,
    ].filter((w) => w !== null);
    const [a = '', b] = where;
    const matches = text.matches(count, formatCount(count) + (capped ? '+' : ''));
    parts.push(text.in(matches, b === undefined ? a : text.and(a, b)) + '.');
  }
  if (parts.length === 0 && run.phase === 'done') parts.push(text.none);
  if (run.phase === 'stopped') parts.push(text.stopped);
  if (run.phase === 'capped') parts.push(text.capped(formatCount(MAX_PLACES)));
  if (run.failed > 0) parts.push(text.failedItems(formatCount(run.failed)));
  if (run.partial > 0) parts.push(text.partialItems(run.partial, formatCount(run.partial)));
  return parts.join(' ');
}

export interface SearchStatus {
  /** On screen. */
  readonly shown: string;
  /** For screen readers: the start of a search and its end, not its progress. */
  readonly announced: string;
}

export function statusOf(run: RunState | null): SearchStatus {
  if (run?.invalid !== null) return { shown: '', announced: '' };
  if (run.phase === 'running') return { shown: running(run), announced: text.starting };
  const done = run.error === null ? summary(run) : text.failed(run.error);
  return { shown: done, announced: done };
}
