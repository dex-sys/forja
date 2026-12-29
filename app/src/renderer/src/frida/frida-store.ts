// The Frida panel (S5-03), outside React: coming back to its tab finds the same device chosen.
import type { FridaPanelState, ServerAction } from '@shared/frida';
import { canAttach } from './live-view';
import { LiveStore, type LiveApi } from './live-store';
import { shownDevice } from './frida-view';

export interface FridaApi extends LiveApi {
  state(): Promise<FridaPanelState>;
  open(): Promise<void>;
  close(): Promise<void>;
  check(): Promise<void>;
  server(device: string, action: ServerAction): Promise<void>;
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
  servers: [],
  checking: false,
};

export class FridaStore {
  readonly #api: FridaApi;
  /** The session in an app (S5-06). */
  readonly live: LiveStore;
  readonly #listeners = new Set<() => void>();
  #stopListening: (() => void) | null = null;
  #state: FridaSnapshot = { panel: NOTHING, chosen: null };

  constructor(api: FridaApi) {
    this.#api = api;
    this.live = new LiveStore(api);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): FridaSnapshot => this.#state;

  #set(change: Partial<FridaSnapshot>): void {
    const { checking } = this.#state.panel;
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
    const device = shownDevice(this.#state.panel.devices, this.#state.chosen);
    const there = canAttach(device) ? device : null;
    // Looked at again, or with another Frida: its apps may be others, or not have come before.
    const again = checking && !this.#state.panel.checking;
    this.live.appsFor(there?.id ?? null, there?.frida.state, again);
  }

  /** Its tab is on screen. From here on Frida and adb run, until `close`. */
  run(): void {
    if (this.#stopListening) return;
    this.#stopListening = this.#api.onState((panel) => {
      this.#set({ panel });
    });
    this.live.run();
    void this.#api.open();
  }

  check(): void {
    void this.#api.check();
  }

  /** The server that Forja starts in a device. */
  server(device: string, action: ServerAction): void {
    void this.#api.server(device, action);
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
    this.live.close();
  }
}
