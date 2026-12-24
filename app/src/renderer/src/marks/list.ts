// The notes, or the bookmarks, as the panel lists them (S3-05, S3-04): filtered, by class and in
// the order of the code.
import type { Bookmark, Note } from '@shared/project-file';
import type { NodeDescription } from '@shared/protocol';
import { strings } from '../strings';
import { memberName } from './names';

export type Mark = Note | Bookmark;

export interface MarkRow<M extends Mark = Mark> {
  readonly mark: M;
  /** `null`: the APK does not have what it is on. */
  readonly found: NodeDescription | null;
}

export interface MarkGroup<M extends Mark = Mark> {
  readonly id: string;
  readonly name: string;
  readonly where: string;
  /** Of the class, for its glyph; '' for the group of what is not in the APK. */
  readonly kind: string;
  readonly rows: readonly MarkRow<M>[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The member as declared, then its instructions by address. */
function inCode(a: MarkRow, b: MarkRow): number {
  return (
    (a.found?.order ?? 0) - (b.found?.order ?? 0) ||
    byText(a.mark.node, b.mark.node) ||
    (a.mark.offset ?? -1) - (b.mark.offset ?? -1) ||
    byText(a.mark.createdAt, b.mark.createdAt)
  );
}

/** `textOf`: what the row says of a mark, searched with its class and member. */
export function listMarks<M extends Mark>(
  marks: readonly M[],
  names: ReadonlyMap<string, NodeDescription | null>,
  query: string,
  textOf: (mark: M) => string,
): { readonly loading: boolean; readonly groups: readonly MarkGroup<M>[] } {
  if (marks.some((m) => !names.has(m.node))) return { loading: true, groups: [] };
  const wanted = query.trim().toLowerCase();
  const groups = new Map<string, { group: MarkGroup<M>; rows: MarkRow<M>[] }>();
  for (const mark of marks) {
    const found = names.get(mark.node) ?? null;
    if (wanted) {
      const haystack = [
        textOf(mark),
        memberName(mark.node, found),
        found?.pkg ?? '',
        found ? '' : mark.node,
      ];
      if (!haystack.join('\n').toLowerCase().includes(wanted)) continue;
    }
    const id = found ? `class:${found.classId}` : 'missing';
    let group = groups.get(id);
    if (!group) {
      group = {
        rows: [],
        group: {
          id,
          name: found ? found.top : strings.marks.missing,
          where: found?.pkg ?? '',
          kind: found ? 'class' : '',
          rows: [],
        },
      };
      groups.set(id, group);
    }
    group.rows.push({ mark, found });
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
      .map(({ group, rows }) => ({ ...group, rows: rows.sort(inCode) })),
  };
}

/** Where Alt+PageDown and Alt+PageUp are in the bookmarks: the last one gone to. */
export interface BookmarkCursor {
  readonly id: string;
  readonly at: number;
}

/**
 * The index, in `ids` (the panel's order), of the bookmark `by` steps from the last one gone to,
 * round the ends. From nowhere, the first or the last. If that one is gone, the one that took its
 * place.
 */
export function stepFrom(
  ids: readonly string[],
  cursor: BookmarkCursor | null,
  by: -1 | 1,
): number {
  const count = ids.length;
  if (!cursor) return by === 1 ? 0 : count - 1;
  const at = ids.indexOf(cursor.id);
  const from = at >= 0 ? at + by : by === 1 ? cursor.at : cursor.at - 1;
  return ((from % count) + count) % count;
}
