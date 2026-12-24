// The notes as the panel lists them (S3-05): filtered, by class and in the order of the code.
import type { Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { strings } from '../strings';
import { memberName } from './names';

export interface NoteRow {
  readonly note: Note;
  /** `null`: the APK does not have what it is on. */
  readonly found: NodeDescription | null;
}

export interface NoteGroup {
  readonly id: string;
  readonly name: string;
  readonly where: string;
  /** Of the class, for its glyph; '' for the group of what is not in the APK. */
  readonly kind: string;
  readonly notes: readonly NoteRow[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The member as declared, then its instructions by address. */
function inCode(a: NoteRow, b: NoteRow): number {
  return (
    (a.found?.order ?? 0) - (b.found?.order ?? 0) ||
    byText(a.note.node, b.note.node) ||
    (a.note.offset ?? -1) - (b.note.offset ?? -1) ||
    byText(a.note.createdAt, b.note.createdAt)
  );
}

export function listNotes(
  notes: readonly Note[],
  names: ReadonlyMap<string, NodeDescription | null>,
  query: string,
): { readonly loading: boolean; readonly groups: readonly NoteGroup[] } {
  if (notes.some((n) => !names.has(n.node))) return { loading: true, groups: [] };
  const wanted = query.trim().toLowerCase();
  const groups = new Map<string, { group: NoteGroup; notes: NoteRow[] }>();
  for (const note of notes) {
    const found = names.get(note.node) ?? null;
    const haystack = [note.text, memberName(note.node, found), found?.pkg ?? '', found ? '' : note.node];
    if (wanted && !haystack.join('\n').toLowerCase().includes(wanted)) continue;
    const id = found ? `class:${found.classId}` : 'missing';
    let group = groups.get(id);
    if (!group) {
      group = {
        notes: [],
        group: {
          id,
          name: found ? found.top : strings.notes.missing,
          where: found?.pkg ?? '',
          kind: found ? 'class' : '',
          notes: [],
        },
      };
      groups.set(id, group);
    }
    group.notes.push({ note, found });
  }
  return {
    loading: false,
    groups: [...groups.values()]
      .sort(
        (a, b) =>
          Number(a.group.id === 'missing') - Number(b.group.id === 'missing') ||
          byText(a.group.where, b.group.where) ||
          byText(a.group.name, b.group.name),
      )
      .map(({ group, notes }) => ({ ...group, notes: notes.sort(inCode) })),
  };
}
