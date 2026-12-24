// The image of one graph (S2-19): the user says where, the worker paints the whole graph in the
// format chosen and the main process writes it. It outlives its pane, so that changing tab neither
// starts a second one nor loses what happened to the first.
import type { PictureChosen, PictureFormat } from '@shared/picture';
import { ipcErrorMessage } from '../ipc';
import { strings } from '../strings';
import type { Picture, PictureSource } from './picture';

export interface ImageExportDeps {
  readonly choose: (name: string) => Promise<PictureChosen | null>;
  readonly make: (source: PictureSource, format: PictureFormat) => Promise<Picture>;
  readonly save: (file: number, image: string | Uint8Array) => Promise<void>;
}

/** What is said of an export, and of what was on screen when it was said. */
export interface Said {
  readonly about: unknown;
  readonly text: string;
  readonly failed: boolean;
}

export class ImageExport {
  readonly #deps: ImageExportDeps;
  readonly #listeners = new Set<() => void>();
  #busy = false;
  #about: unknown = null;
  #said: Said | null = null;

  constructor(deps: ImageExportDeps) {
    this.#deps = deps;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly snapshot = (): Said | null => this.#said;

  /** What is on screen now: what is said next is of it. */
  on(about: unknown): void {
    this.#about = about;
  }

  /** What there is to say with `about` on screen: another graph takes away what was said. */
  of(about: unknown): Said | null {
    return this.#said?.about === about ? this.#said : null;
  }

  #say(text: string | null, failed = false): void {
    this.#said = text === null ? null : { about: this.#about, text, failed };
    for (const listener of this.#listeners) listener();
  }

  async run(source: PictureSource, name: string): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    this.#say(null);
    try {
      const chosen = await this.#deps.choose(name);
      if (!chosen) return;
      this.#say(strings.picture.exporting);
      const { image, percent } = await this.#deps.make(source, chosen.format);
      await this.#deps.save(chosen.file, image);
      this.#say(percent < 100 ? strings.picture.scaled(percent) : strings.picture.exported);
    } catch (e) {
      this.#say(strings.picture.failed(ipcErrorMessage(e)), true);
    } finally {
      this.#busy = false;
    }
  }
}
