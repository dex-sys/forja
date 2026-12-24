// The notes of the open project in the window (S3-05): what the user does to them goes to the
// main process at once, and what the engine says they are on is kept here.
import { MAX_NOTES, type Note, type NoteChange } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import {
  deleteNote,
  editsOf,
  noteAt,
  redo,
  undo,
  writeNote,
  type Done,
  type Edits,
} from '../project/edits';

export interface NotesSnapshot {
  readonly edits: Edits;
  /** By id; `null` for what the APK does not have. Not there: not asked yet. */
  readonly names: ReadonlyMap<string, NodeDescription | null>;
  /** Some could not be asked: `retry` does it again. */
  readonly failed: boolean;
  /** Entries of the file that are not notes. */
  readonly unread: number;
}

export interface NotesApi {
  readonly send: (change: NoteChange) => void;
  readonly describe: (
    ids: readonly string[],
  ) => Promise<readonly (NodeDescription | null)[] | null>;
}

/** What a box writes: the note it was opened on, or a new one on what its line is. */
export interface NoteTarget {
  readonly id?: string | undefined;
  readonly node: string;
  readonly offset?: number | null | undefined;
}

/** A UUID; `randomUUID` is only there in a secure context. */
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (b, i) =>
    (i === 6 ? (b & 0x0f) | 0x40 : i === 8 ? (b & 0x3f) | 0x80 : b).toString(16).padStart(2, '0'),
  ).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

const now = () => new Date().toISOString();

export class NotesStore {
  #snapshot: NotesSnapshot;
  readonly #api: NotesApi;
  readonly #listeners = new Set<() => void>();
  readonly #asking = new Set<string>();
  readonly #failed = new Set<string>();

  constructor(notes: readonly Note[], unread: number, api: NotesApi) {
    this.#snapshot = { edits: editsOf(notes), names: new Map(), failed: false, unread };
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly snapshot = (): NotesSnapshot => this.#snapshot;

  /**
   * Writes `text` in a note, or in a new one. The file may have been read again since its box
   * opened: a note that is gone is written anew, and one that is new there keeps its text too.
   * False if there is no room for another one.
   */
  write({ id, node, offset = null }: NoteTarget, text: string): boolean {
    const { edits } = this.#snapshot;
    const mine = edits.notes.find((n) => n.id === id);
    if (mine) {
      this.#apply(writeNote(edits, mine, text, now()));
      return true;
    }
    if (text.trim() === '') return true;
    const there = noteAt(edits.notes, { node, offset });
    if (there) {
      this.#apply(writeNote(edits, there, `${there.text}\n${text}`, now()));
      return true;
    }
    if (edits.notes.length >= MAX_NOTES) return false;
    this.#apply(writeNote(edits, { anchor: { node, offset }, newId: newId() }, text, now()));
    return true;
  }

  delete(id: string): void {
    this.#apply(deleteNote(this.#snapshot.edits, id));
  }

  /** Whether there was something to undo. */
  undo(): boolean {
    return this.#apply(undo(this.#snapshot.edits));
  }

  redo(): boolean {
    return this.#apply(redo(this.#snapshot.edits));
  }

  /** Asks again for the names that failed. */
  retry(): void {
    const ids = [...this.#failed];
    this.#failed.clear();
    this.#set({ ...this.#snapshot, failed: false });
    this.describe(ids);
  }

  /** Asks for the names not known yet. */
  describe(ids: readonly string[]): void {
    const wanted = [...new Set(ids)].filter(
      (id) => !this.#snapshot.names.has(id) && !this.#asking.has(id) && !this.#failed.has(id),
    );
    if (wanted.length === 0) return;
    for (const id of wanted) this.#asking.add(id);
    void this.#api
      .describe(wanted)
      .catch(() => null)
      .then((found) => {
        for (const id of wanted) this.#asking.delete(id);
        if (!found) {
          for (const id of wanted) this.#failed.add(id);
          this.#set({ ...this.#snapshot, failed: true });
          return;
        }
        const names = new Map(this.#snapshot.names);
        wanted.forEach((id, i) => names.set(id, found[i] ?? null));
        this.#set({ ...this.#snapshot, names });
      });
  }

  #apply(done: Done | null): boolean {
    if (!done) return false;
    this.#api.send(done.change);
    this.#set({ ...this.#snapshot, edits: done.edits });
    return true;
  }

  #set(snapshot: NotesSnapshot): void {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }
}
