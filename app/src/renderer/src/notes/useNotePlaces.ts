// Where the code on screen shows each note (S3-05): asked when a class's code is shown, and then
// only for the places that are new.
import { useEffect, useMemo, useState } from 'react';
import type { Note } from '@shared/project-file';
import type { NoteAnchor, NotePlace } from '@shared/protocol';
import type { PlacedNote } from '../code/note-marks';
import { anchorKey } from '../project/edits';

let asked = 0;
/** A number for a request about notes, to cancel it by. */
export const nextRequest = (): number => ++asked;

export interface ShownClass {
  readonly classId: string;
  readonly view: 'java' | 'smali';
  /** The code on screen: another one, and every place is asked again. */
  readonly doc: object;
}

type Places = ReadonlyMap<string, NotePlace | null>;
const NONE: Places = new Map();

export function useNotePlaces(
  shown: ShownClass | null,
  notes: readonly Note[],
): readonly PlacedNote[] {
  const [known, setKnown] = useState<{ readonly doc: object; readonly places: Places }>();
  const doc = shown?.doc;
  const classId = shown?.classId;
  const view = shown?.view;
  const places = known && known.doc === doc ? known.places : NONE;

  const missing = useMemo(() => {
    const out = new Map<string, NoteAnchor>();
    for (const note of notes) {
      const { node } = note;
      const offset = note.offset ?? null;
      const key = anchorKey(node, offset);
      if (!places.has(key)) out.set(key, { node, offset });
    }
    return out;
  }, [notes, places]);
  // As text, so that the request changes only when what it asks for does.
  const wanted = JSON.stringify([...missing.values()]);

  useEffect(() => {
    const anchors = JSON.parse(wanted) as NoteAnchor[];
    if (!doc || classId === undefined || !view || anchors.length === 0) return;
    const request = nextRequest();
    let live = true;
    void window.forja.notes
      .places(request, classId, view, anchors)
      // Not drawn, then: the panel has them all, and the next change asks again.
      .catch(() => null)
      .then((found) => {
        if (!live || !found) return;
        setKnown((was) => {
          const next = new Map(was?.doc === doc ? was.places : NONE);
          anchors.forEach((a, i) => next.set(anchorKey(a.node, a.offset), found[i] ?? null));
          return { doc, places: next };
        });
      });
    return () => {
      live = false;
      void window.forja.notes.cancel(request);
    };
  }, [doc, classId, view, wanted]);

  return useMemo(
    () =>
      notes.flatMap((note) => {
        const place = places.get(anchorKey(note.node, note.offset));
        return place ? [{ note, start: place.start, exact: place.exact }] : [];
      }),
    [notes, places],
  );
}
