import type { ProjectState } from '@shared/project';
import {
  Methods,
  type ApkSummaryResult,
  type HermesContentResult,
  type ResourceStringsResult,
} from '@shared/protocol';
import { MAX_LOCALE, MAX_RESOURCE_ID, MAX_STRING_ROWS } from '@shared/table';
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

/** `table:hermes` takes the request's number, a resource file and the row to start from. */
export function parseHermesArgs(args: readonly unknown[]): [number, string, number] {
  const [request, nodeId, from] = args;
  if (args.length !== 3 || !isNumber(request) || !isNumber(from) || from > MAX_STRING_ROWS) {
    throw new Error('Expected a request number, a file and a row');
  }
  if (typeof nodeId !== 'string' || !nodeId.startsWith('res:') || nodeId.length > MAX_RESOURCE_ID) {
    throw new Error('Invalid file');
  }
  return [request, nodeId, from];
}

/** `table:cancel` and `table:summary` take the request's number. */
export function parseStringsCancelArgs(args: readonly unknown[]): [number] {
  const [request] = args;
  if (args.length !== 1 || !isNumber(request)) throw new Error('Expected a request number');
  return [request];
}

/**
 * The strings of the APK (S2-11) and the tables of a Hermes file (S3-14), for the renderer: each request has the renderer's number, to be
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

  get(request: number, locale: string, from: number): Promise<ResourceStringsResult | null> {
    return this.#ask(request, Methods.resourceStrings, { locale, from });
  }

  hermes(request: number, nodeId: string, from: number): Promise<HermesContentResult | null> {
    return this.#ask(request, Methods.hermesContent, { nodeId, from });
  }

  /** What the Manifest says of the APK (S2-14). */
  summary(request: number): Promise<ApkSummaryResult | null> {
    return this.#ask(request, Methods.apkSummary);
  }

  async #ask<T>(request: number, method: string, params?: object): Promise<T | null> {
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
      const result = await this.#engine.request<T>(method, params, abort.signal);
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
