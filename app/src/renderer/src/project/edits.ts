// The user's work as a value (S3-05, S3-04): notes and bookmarks, with one stack of steps to undo
// and redo both. Renames (S3-03) are to join them.
import {
  MAX_BOOKMARK_NAME,
  MAX_BOOKMARKS,
  MAX_NOTE_TEXT,
  MAX_NOTES,
  type Bookmark,
  type MarkChange,
  type Note,
} from '@shared/project-file';
import type { NoteAnchor } from '@shared/protocol';

export const MAX_STEPS = 100;

/** `null` before: it did not exist. `null` after: it was deleted. */
export type Step =
  | { readonly kind: 'note'; readonly before: Note | null; readonly after: Note | null }
  | {
      readonly kind: 'bookmark';
      readonly before: Bookmark | null;
      readonly after: Bookmark | null;
      /** Deleted with it: a line's flag can be of several. */
      readonly others?: readonly Bookmark[];
    };

export interface Edits {
  readonly notes: readonly Note[];
  readonly bookmarks: readonly Bookmark[];
  readonly undo: readonly Step[];
  readonly redo: readonly Step[];
}

/** Edits after something was done, and what the file has to hear of it. */
export interface Done {
  readonly edits: Edits;
  readonly change: MarkChange;
}

export const editsOf = (
  notes: readonly Note[],
  bookmarks: readonly Bookmark[] = [],
): Edits => ({ notes, bookmarks, undo: [], redo: [] });

export const anchorKey = (node: string, offset: number | null | undefined): string =>
  `${node}@${offset === null || offset === undefined ? '' : String(offset)}`;

/** The note, or the bookmark, on `anchor`. */
export function markAt<T extends Note | Bookmark>(
  marks: readonly T[],
  anchor: NoteAnchor,
): T | undefined {
  const key = anchorKey(anchor.node, anchor.offset);
  return marks.find((m) => anchorKey(m.node, m.offset) === key);
}

/** `marks` with `from` turned into `to`, in its place; new ones go last. */
function swap<T extends { readonly id: string }>(
  marks: readonly T[],
  from: T | null,
  to: T | null,
): readonly T[] {
  const at = marks.findIndex((m) => m.id === (from ?? to)?.id);
  if (at < 0) return to ? [...marks, to] : marks;
  return to ? marks.with(at, to) : marks.toSpliced(at, 1);
}

const toChange = <T extends { readonly id: string }>(from: T | null, to: T | null) =>
  to ? { set: [to], remove: [] } : { set: [], remove: from ? [from.id] : [] };

/** `edits` with one mark gone from `from` to `to`, and the change for the file. */
function moved(edits: Edits, step: Step, backwards: boolean): Done {
  if (step.kind === 'note') {
    const [from, to] = backwards ? [step.after, step.before] : [step.before, step.after];
    return {
      edits: { ...edits, notes: swap(edits.notes, from, to) },
      change: { notes: toChange(from, to) },
    };
  }
  const [from, to] = backwards ? [step.after, step.before] : [step.before, step.after];
  const change = toChange(from, to);
  const others = step.others ?? [];
  return {
    edits: {
      ...edits,
      bookmarks: others.reduce(
        (all, b) => (backwards ? swap(all, null, b) : swap(all, b, null)),
        swap(edits.bookmarks, from, to),
      ),
    },
    change: {
      bookmarks: backwards
        ? { ...change, set: [...change.set, ...others] }
        : { ...change, remove: [...change.remove, ...others.map((b) => b.id)] },
    },
  };
}

function done(edits: Edits, step: Step): Done {
  const next = moved(edits, step, false);
  return {
    ...next,
    edits: { ...next.edits, undo: [...edits.undo, step].slice(-MAX_STEPS), redo: [] },
  };
}

/** The text as a note keeps it, or '' for one with nothing to say. */
function clean(text: string): string {
  const kept = text.replaceAll('\0', '').slice(0, MAX_NOTE_TEXT);
  return kept.trim() === '' ? '' : kept;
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
    const after = written ? { ...before, text: written, updatedAt: now } : null;
    return done(edits, { kind: 'note', before, after });
  }
  if (!('anchor' in target) || !written || edits.notes.length >= MAX_NOTES) return null;
  const { node, offset } = target.anchor;
  return done(edits, {
    kind: 'note',
    before: null,
    after: {
      id: target.newId,
      node,
      ...(offset !== null && { offset }),
      text: written,
      createdAt: now,
      updatedAt: now,
    },
  });
}

export function deleteNote(edits: Edits, id: string): Done | null {
  const before = edits.notes.find((n) => n.id === id);
  return before ? done(edits, { kind: 'note', before, after: null }) : null;
}

/** A name as a bookmark keeps it: one line, or '' for none. */
export const cleanName = (name: string): string =>
  name
    .replaceAll('\0', '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .slice(0, MAX_BOOKMARK_NAME)
    .trim();

/** A new bookmark on `anchor`. `null` with no room for it. */
export function addBookmark(
  edits: Edits,
  anchor: NoteAnchor,
  newId: string,
  now: string,
  name = '',
): Done | null {
  if (edits.bookmarks.length >= MAX_BOOKMARKS) return null;
  const { node, offset } = anchor;
  const named = cleanName(name);
  return done(edits, {
    kind: 'bookmark',
    before: null,
    after: {
      id: newId,
      node,
      ...(offset !== null && { offset }),
      ...(named && { name: named }),
      createdAt: now,
    },
  });
}

/** Gives the bookmark `id` a name; an empty one takes it off. `null` when nothing changes. */
export function nameBookmark(edits: Edits, id: string, name: string): Done | null {
  const before = edits.bookmarks.find((b) => b.id === id);
  const named = cleanName(name);
  if (!before || named === (before.name ?? '')) return null;
  const { node, offset, createdAt } = before;
  const after = {
    id,
    node,
    ...(offset !== undefined && { offset }),
    ...(named && { name: named }),
    createdAt,
  };
  return done(edits, { kind: 'bookmark', before, after });
}

/** Takes off those bookmarks, in one step. */
export function deleteBookmarks(edits: Edits, ids: readonly string[]): Done | null {
  const [before, ...others] = edits.bookmarks.filter((b) => ids.includes(b.id));
  if (!before) return null;
  return done(edits, {
    kind: 'bookmark',
    before,
    after: null,
    ...(others.length > 0 && { others }),
  });
}

export function undo(edits: Edits): Done | null {
  const step = edits.undo.at(-1);
  if (!step) return null;
  const next = moved(edits, step, true);
  return {
    ...next,
    edits: { ...next.edits, undo: edits.undo.slice(0, -1), redo: [...edits.redo, step] },
  };
}

export function redo(edits: Edits): Done | null {
  const step = edits.redo.at(-1);
  if (!step) return null;
  const next = moved(edits, step, false);
  return {
    ...next,
    edits: { ...next.edits, undo: [...edits.undo, step], redo: edits.redo.slice(0, -1) },
  };
}
