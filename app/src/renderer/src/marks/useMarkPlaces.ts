// Where the code on screen shows each note and bookmark (S3-05, S3-04): asked when a class's code
// is shown, and then only for the places that are new.
import { useEffect, useMemo, useState } from 'react';
import type { Bookmark, Note } from '@shared/project-file';
import type { NoteAnchor, NotePlace } from '@shared/protocol';
import type { PlacedBookmark, PlacedNote } from '../code/code-marks';
import { useEngine } from '../engine/engine-life';
import { anchorKey } from '../project/edits';
import { PER_REQUEST } from './store';

let asked = 0;
/** A number for a request about notes and bookmarks, to cancel it by. */
export const nextRequest = (): number => ++asked;

export interface ShownClass {
  readonly classId: string;
  readonly view: 'java' | 'smali';
  /** The code on screen: another one, and every place is asked again. */
  readonly doc: object;
}

type Places = ReadonlyMap<string, NotePlace | null>;
const NONE: Places = new Map();

export function useMarkPlaces(
  shown: ShownClass | null,
  notes: readonly Note[],
  bookmarks: readonly Bookmark[],
): { readonly notes: readonly PlacedNote[]; readonly bookmarks: readonly PlacedBookmark[] } {
  const [known, setKnown] = useState<{ readonly doc: object; readonly places: Places }>();
  const doc = shown?.doc;
  const classId = shown?.classId;
  const view = shown?.view;
  const places = known && known.doc === doc ? known.places : NONE;

  // What could not be asked without the engine is asked when it is back (S3-11).
  const { life } = useEngine();

  const missing = useMemo(() => {
    const out = new Map<string, NoteAnchor>();
    for (const marks of [notes, bookmarks]) {
      for (const { node, offset = null } of marks) {
        const key = anchorKey(node, offset);
        if (!places.has(key)) out.set(key, { node, offset });
      }
    }
    return out;
  }, [notes, bookmarks, places]);
  // As text, so that the request changes only when what it asks for does.
  const wanted = JSON.stringify([...missing.values()]);

  useEffect(() => {
    const anchors = JSON.parse(wanted) as NoteAnchor[];
    if (!doc || classId === undefined || !view || anchors.length === 0) return;
    let live = true;
    const requests: number[] = [];
    for (let at = 0; at < anchors.length; at += PER_REQUEST) {
      const some = anchors.slice(at, at + PER_REQUEST);
      const request = nextRequest();
      requests.push(request);
      void window.forja.notes
        .places(request, classId, view, some)
        // Not drawn, then: the panel has them all, and the next change asks again.
        .catch(() => null)
        .then((found) => {
          if (!live || !found) return;
          setKnown((was) => {
            const next = new Map(was?.doc === doc ? was.places : NONE);
            some.forEach((a, i) => next.set(anchorKey(a.node, a.offset), found[i] ?? null));
            return { doc, places: next };
          });
        });
    }
    return () => {
      live = false;
      for (const request of requests) void window.forja.notes.cancel(request);
    };
  }, [doc, classId, view, wanted, life]);

  const placedNotes = useMemo(
    () =>
      notes.flatMap((note) => {
        const place = places.get(anchorKey(note.node, note.offset));
        return place ? [{ note, start: place.start, exact: place.exact }] : [];
      }),
    [notes, places],
  );
  const placedBookmarks = useMemo(
    () =>
      bookmarks.flatMap((bookmark) => {
        const place = places.get(anchorKey(bookmark.node, bookmark.offset));
        return place ? [{ bookmark, start: place.start, exact: place.exact }] : [];
      }),
    [bookmarks, places],
  );
  return { notes: placedNotes, bookmarks: placedBookmarks };
}
