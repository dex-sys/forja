// The Frida panel (S5-03), outside React: coming back to its tab finds the same device chosen.
import type { FridaPanelState } from '@shared/frida';

export interface FridaApi {
  state(): Promise<FridaPanelState>;
  open(): Promise<void>;
  close(): Promise<void>;
  check(): Promise<void>;
  onState(listener: (state: FridaPanelState) => void): () => void;
}

export interface FridaSnapshot {
  readonly panel: FridaPanelState;
  /** The device the user chose; it may not be connected now. */
  readonly chosen: string | null;
}

const NOTHING: FridaPanelState = {
  computer: { state: 'starting' },
  adb: { state: 'starting' },
  devices: [],
  checking: false,
};

export class FridaStore {
  readonly #api: FridaApi;
  readonly #listeners = new Set<() => void>();
  #stopListening: (() => void) | null = null;
  #state: FridaSnapshot = { panel: NOTHING, chosen: null };

  constructor(api: FridaApi) {
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): FridaSnapshot => this.#state;

  #set(change: Partial<FridaSnapshot>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Its tab is on screen. From here on Frida and adb run, until `close`. */
  run(): void {
    if (this.#stopListening) return;
    this.#stopListening = this.#api.onState((panel) => {
      this.#set({ panel });
    });
    void this.#api.open();
  }

  check(): void {
    void this.#api.check();
  }

  choose(id: string): void {
    this.#set({ chosen: id });
  }

  /** Its tab is gone. */
  close(): void {
    if (!this.#stopListening) return;
    this.#stopListening();
    this.#stopListening = null;
    void this.#api.close();
    this.#set({ panel: NOTHING });
  }
}
