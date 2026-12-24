// The user's work as a value (S3-05), with the steps to undo and redo it. Notes now; bookmarks
// (S3-06) and renames (S3-03) are to join them.
import { MAX_NOTE_TEXT, MAX_NOTES, type Note, type NoteChange } from '@shared/project-file';
import type { NoteAnchor } from '@shared/protocol';

export const MAX_STEPS = 100;

interface Step {
  readonly kind: 'note';
  /** `null`: it did not exist. */
  readonly before: Note | null;
  /** `null`: it was deleted. */
  readonly after: Note | null;
}

export interface Edits {
  readonly notes: readonly Note[];
  readonly undo: readonly Step[];
  readonly redo: readonly Step[];
}

/** Edits after something was done, and what the file has to hear of it. */
export interface Done {
  readonly edits: Edits;
  readonly change: NoteChange;
}

export const editsOf = (notes: readonly Note[]): Edits => ({ notes, undo: [], redo: [] });

export const anchorKey = (node: string, offset: number | null | undefined): string =>
  `${node}@${offset === null || offset === undefined ? '' : String(offset)}`;

export const noteAt = (notes: readonly Note[], anchor: NoteAnchor): Note | undefined => {
  const key = anchorKey(anchor.node, anchor.offset);
  return notes.find((n) => anchorKey(n.node, n.offset) === key);
};

/** The text as a note keeps it, or '' for one with nothing to say. */
function clean(text: string): string {
  const kept = text.replaceAll('\0', '').slice(0, MAX_NOTE_TEXT);
  return kept.trim() === '' ? '' : kept;
}

/** `notes` with `from` turned into `to`, in its place; new ones go last. */
function swap(notes: readonly Note[], from: Note | null, to: Note | null): readonly Note[] {
  const at = notes.findIndex((n) => n.id === (from ?? to)?.id);
  if (at < 0) return to ? [...notes, to] : notes;
  return to ? notes.with(at, to) : notes.toSpliced(at, 1);
}

const changeOf = (from: Note | null, to: Note | null): NoteChange =>
  to ? { set: [to], remove: [] } : { set: [], remove: from ? [from.id] : [] };

function done(edits: Edits, before: Note | null, after: Note | null): Done {
  return {
    edits: {
      notes: swap(edits.notes, before, after),
      undo: [...edits.undo, { kind: 'note' as const, before, after }].slice(-MAX_STEPS),
      redo: [],
    },
    change: changeOf(before, after),
  };
}

/**
 * Writes `text` in the note `id`, or in a new one on `anchor`. No text deletes it. `null` when
 * nothing changes.
 */
export function writeNote(
  edits: Edits,
  target: { readonly id: string } | { readonly anchor: NoteAnchor; readonly newId: string },
  text: string,
  now: string,
): Done | null {
  const before = 'id' in target ? edits.notes.find((n) => n.id === target.id) : undefined;
  const written = clean(text);
  if (before) {
    if (written === before.text) return null;
    return done(edits, before, written ? { ...before, text: written, updatedAt: now } : null);
  }
  if (!('anchor' in target) || !written || edits.notes.length >= MAX_NOTES) return null;
  const { node, offset } = target.anchor;
  return done(edits, null, {
    id: target.newId,
    node,
    ...(offset !== null && { offset }),
    text: written,
    createdAt: now,
    updatedAt: now,
  });
}

export function deleteNote(edits: Edits, id: string): Done | null {
  const note = edits.notes.find((n) => n.id === id);
  return note ? done(edits, note, null) : null;
}

export function undo(edits: Edits): Done | null {
  const step = edits.undo.at(-1);
  if (!step) return null;
  return {
    edits: {
      notes: swap(edits.notes, step.after, step.before),
      undo: edits.undo.slice(0, -1),
      redo: [...edits.redo, step],
    },
    change: changeOf(step.after, step.before),
  };
}

export function redo(edits: Edits): Done | null {
  const step = edits.redo.at(-1);
  if (!step) return null;
  return {
    edits: {
      notes: swap(edits.notes, step.before, step.after),
      undo: [...edits.undo, step],
      redo: edits.redo.slice(0, -1),
    },
    change: changeOf(step.before, step.after),
  };
}
