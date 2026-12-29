// Tells when the scripts of the open project change on disk (S5-05). The window also reads them
// again as it gets the focus: a folder that cannot be watched is only slower to notice.
import { watch, type FSWatcher } from 'node:fs';
import { folderProblem, scriptsIn } from './script-files';

const QUIET_MS = 200;

export class ScriptWatch {
  readonly #changed: () => void;
  #folder: string | null = null;
  #watcher: FSWatcher | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #asked = 0;

  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /** The folder beside the open project, or null; the same one again if it is not watched yet. */
  async follow(folder: string | null): Promise<void> {
    if (folder === this.#folder && (this.#watcher || folder === null)) return;
    this.stop();
    this.#folder = folder;
    const asked = ++this.#asked;
    if (folder === null || (await folderProblem(folder)) || asked !== this.#asked) return;
    try {
      const watcher = watch(scriptsIn(folder), { persistent: false }, () => {
        this.#soon();
      });
      watcher.on('error', () => {
        watcher.close();
        if (this.#watcher === watcher) this.#watcher = undefined;
      });
      this.#watcher = watcher;
    } catch {
      // No watches left, say.
    }
  }

  stop(): void {
    this.#asked++;
    this.#watcher?.close();
    this.#watcher = undefined;
    this.#folder = null;
    clearTimeout(this.#timer);
  }

  /** An editor writes a file in several steps: once they are over. */
  #soon(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#tell(), QUIET_MS);
  }

  /**
   * Watched anew each time: if the folder was deleted and made again, the watch stays on the old one
   * and says nothing. Told after, so that what is written meanwhile is read.
   */
  async #tell(): Promise<void> {
    const folder = this.#folder;
    this.stop();
    await this.follow(folder);
    if (folder === this.#folder) this.#changed();
  }
}
