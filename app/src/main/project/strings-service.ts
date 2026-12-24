import type { ProjectState } from '@shared/project';
import { Methods, type ResourceStringsResult } from '@shared/protocol';
import { MAX_LOCALE, MAX_STRING_ROWS } from '@shared/table';
import { isCancelled, type TreeEngine } from './tree-service';

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** `table:strings` takes the request's number, a language and the row to start from. */
export function parseStringsArgs(args: readonly unknown[]): [number, string, number] {
  const [request, locale, from] = args;
  if (args.length !== 3 || !isNumber(request) || !isNumber(from) || from > MAX_STRING_ROWS) {
    throw new Error('Expected a request number, a language and a row');
  }
  if (typeof locale !== 'string' || locale.length > MAX_LOCALE) throw new Error('Invalid language');
  return [request, locale, from];
}

/** `table:cancel` takes the request's number. */
export function parseStringsCancelArgs(args: readonly unknown[]): [number] {
  const [request] = args;
  if (args.length !== 1 || !isNumber(request)) throw new Error('Expected a request number');
  return [request];
}

/**
 * The strings of the APK (S2-11), for the renderer: each request has the renderer's number, to be
 * cancelled by, and an answer for a project no longer open is `null`.
 */
export class StringsService {
  readonly #engine: TreeEngine;
  readonly #state: () => ProjectState;
  readonly #asked = new Map<number, AbortController>();

  constructor(deps: { engine: TreeEngine; state: () => ProjectState }) {
    this.#engine = deps.engine;
    this.#state = deps.state;
  }

  async get(request: number, locale: string, from: number): Promise<ResourceStringsResult | null> {
    const state = this.#state();
    if (state.kind !== 'open') throw new Error('No APK is open.');
    const same = () => {
      const now = this.#state();
      return now.kind === 'open' && now.project === state.project;
    };
    this.cancel(request);
    const abort = new AbortController();
    this.#asked.set(request, abort);
    try {
      const result = await this.#engine.request<ResourceStringsResult>(
        Methods.resourceStrings,
        { locale, from },
        abort.signal,
      );
      return abort.signal.aborted || !same() ? null : result;
    } catch (e) {
      if (abort.signal.aborted || isCancelled(e) || !same()) return null;
      throw e;
    } finally {
      if (this.#asked.get(request) === abort) this.#asked.delete(request);
    }
  }

  cancel(request: number): void {
    this.#asked.get(request)?.abort();
    this.#asked.delete(request);
  }
}
