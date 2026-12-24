// The notes of the open project in the window (S3-05): what the user does to them goes to the
// main process at once, and what the engine says they are on is kept here.
import type { Note, NoteChange } from '@shared/project-file';
import type { NodeDescription, NoteAnchor } from '@shared/protocol';
import { deleteNote, editsOf, redo, undo, writeNote, type Done, type Edits } from '../project/edits';

export interface NotesSnapshot {
  readonly edits: Edits;
  /** By id; `null` for what the APK does not have. Not there: not asked yet. */
  readonly names: ReadonlyMap<string, NodeDescription | null>;
  /** Entries of the file that are not notes. */
  readonly unread: number;
}

export interface NotesApi {
  readonly send: (change: NoteChange) => void;
  readonly describe: (
    ids: readonly string[],
  ) => Promise<readonly (NodeDescription | null)[] | null>;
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

  constructor(notes: readonly Note[], unread: number, api: NotesApi) {
    this.#snapshot = { edits: editsOf(notes), names: new Map(), unread };
    this.#api = api;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly snapshot = (): NotesSnapshot => this.#snapshot;

  write(target: { readonly id: string } | { readonly anchor: NoteAnchor }, text: string): void {
    const full = 'id' in target ? target : { anchor: target.anchor, newId: newId() };
    this.#apply(writeNote(this.#snapshot.edits, full, text, now()));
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

  /** Asks for the names not known yet. */
  describe(ids: readonly string[]): void {
    const wanted = [...new Set(ids)].filter(
      (id) => !this.#snapshot.names.has(id) && !this.#asking.has(id),
    );
    if (wanted.length === 0) return;
    for (const id of wanted) this.#asking.add(id);
    void this.#api
      .describe(wanted)
      .then((found) => {
        if (!found) return;
        const names = new Map(this.#snapshot.names);
        wanted.forEach((id, i) => names.set(id, found[i] ?? null));
        this.#set({ ...this.#snapshot, names });
      })
      .finally(() => {
        for (const id of wanted) this.#asking.delete(id);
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
