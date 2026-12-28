// The state of the APK's summary (S2-14), outside React like the tables': coming back to its tab
// finds it as it was left.
import { ENGINE_STOPPED } from '@shared/project';
import type { ApkSummaryResult } from '@shared/protocol';
import { ipcErrorMessage } from '../ipc';
import { nextRequest } from '../table/table-store';

export interface SummaryApi {
  summary(request: number): Promise<ApkSummaryResult | null>;
  cancel(request: number): Promise<void>;
}

/** Rows drawn of each list at first, and added each time. */
export const ROWS_AT_ONCE = 200;

export interface SummarySnapshot {
  readonly status: 'idle' | 'loading' | 'done' | 'failed';
  readonly summary: ApkSummaryResult | null;
  /** Why it failed; null if it was not finished. */
  readonly error: string | null;
  /** How many rows of each list are drawn. */
  readonly drawn: { readonly components: number; readonly permissions: number };
}

export class SummaryStore {
  readonly #api: SummaryApi;
  readonly #listeners = new Set<() => void>();
  /** The request on its way. */
  #asking: number | null = null;
  #scroll = 0;
  #opened: number | null = null;
  #state: SummarySnapshot = {
    status: 'idle',
    summary: null,
    error: null,
    drawn: { components: ROWS_AT_ONCE, permissions: ROWS_AT_ONCE },
  };

  constructor(api: SummaryApi) {
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): SummarySnapshot => this.#state;

  /** Where it was left. */
  get scroll(): number {
    return this.#scroll;
  }

  keepScroll(top: number): void {
    this.#scroll = top;
  }

  /** The component whose class was just opened, by its index: the focus comes back to it once. */
  get opened(): number | null {
    return this.#opened;
  }

  keepOpened(index: number | null): void {
    this.#opened = index;
  }

  #set(change: Partial<SummarySnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Asks for it, unless it is here, on its way or failed. */
  run(): void {
    if (this.#state.status === 'idle') void this.#load();
  }

  async #load(): Promise<void> {
    const request = nextRequest();
    this.#asking = request;
    this.#set({ status: 'loading', error: null });
    try {
      const summary = await this.#api.summary(request);
      if (this.#asking !== request) return;
      // Cancelled by nothing of ours: it says so, rather than wait for ever.
      this.#set(summary ? { status: 'done', summary } : { status: 'failed' });
    } catch (e) {
      if (this.#asking !== request) return;
      this.#set({ status: 'failed', error: ipcErrorMessage(e) });
    }
    this.#asking = null;
  }

  retry(): void {
    if (this.#state.status === 'failed') void this.#load();
  }

  /** The engine is back (S3-11): what it could not answer is asked again. */
  engineBack(): void {
    if (this.#state.error === ENGINE_STOPPED) this.retry();
  }

  more(list: keyof SummarySnapshot['drawn']): void {
    const { drawn } = this.#state;
    this.#set({ drawn: { ...drawn, [list]: drawn[list] + ROWS_AT_ONCE } });
  }

  /** Its tab is gone: what is on its way goes too, and is asked again if it comes back. */
  close(): void {
    if (this.#asking === null) return;
    void this.#api.cancel(this.#asking);
    this.#asking = null;
    this.#set({ status: 'idle' });
  }
}
