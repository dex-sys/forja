// The results as a flat list of rows (S2-07): only what is under open rows, so a list of any size
// costs what it shows; and what each key does in it.
import type {
  HermesTable,
  SearchGroup,
  SymbolHit,
  TextScope,
  TreeNode,
  UsagePlace,
} from '@shared/protocol';
import type { CodeTarget } from '../code/code-model';
import { definitionOfHit } from '../code/symbol-search';
import { classNodeOf } from '../code/visits';
import { countMatches, COUNT_CAP, groupKey, sectionKey, type SectionKind } from './model';
import type { RunState } from './runner';

interface Position {
  readonly id: string;
  /** From 1, as ARIA counts. */
  readonly level: number;
  /** The row it is under. */
  readonly parent: string | null;
  readonly posinset: number;
  readonly setsize: number;
  /** Null for a row that holds no others. */
  readonly open: boolean | null;
}

export type Row = Position &
  (
    | {
        readonly type: 'section';
        readonly kind: SectionKind;
        readonly count: number;
        readonly more: boolean;
      }
    | { readonly type: 'name'; readonly hit: SymbolHit }
    | { readonly type: 'group'; readonly kind: TextScope; readonly group: SearchGroup }
    | { readonly type: 'place'; readonly node: TreeNode; readonly place: UsagePlace }
    | {
        readonly type: 'more';
        readonly kind: TextScope;
        readonly node: TreeNode;
        readonly more: number;
        /** The matches were not counted to the end. */
        readonly capped: boolean;
      }
  );

export function rowsOf(
  run: Pick<RunState, 'names' | 'code' | 'resources'>,
  expanded: ReadonlyMap<string, boolean>,
): Row[] {
  const rows: Row[] = [];
  const isOpen = (id: string) => expanded.get(id) === true;
  const sections = [
    run.names.hits.length > 0 ? ('names' as const) : null,
    run.code?.groups.length ? ('code' as const) : null,
    run.resources?.groups.length ? ('resources' as const) : null,
  ].filter((s) => s !== null);
  sections.forEach((kind, s) => {
    const id = sectionKey(kind);
    const open = isOpen(id);
    const at = { id, level: 1, parent: null, posinset: s + 1, setsize: sections.length, open };
    if (kind === 'names') {
      const { hits, more } = run.names;
      rows.push({ ...at, type: 'section', kind, count: hits.length, more });
      if (!open) return;
      hits.forEach((hit, i) => {
        rows.push({
          type: 'name',
          id: `name:${hit.id}`,
          level: 2,
          parent: id,
          posinset: i + 1,
          setsize: hits.length,
          open: null,
          hit,
        });
      });
      return;
    }
    const groups = run[kind]?.groups ?? [];
    const { count, capped } = countMatches(groups);
    rows.push({ ...at, type: 'section', kind, count, more: capped });
    if (!open) return;
    groups.forEach((group, i) => {
      const key = groupKey(kind, group);
      const groupOpen = isOpen(key);
      rows.push({
        type: 'group',
        id: key,
        level: 2,
        parent: id,
        posinset: i + 1,
        setsize: groups.length,
        open: groupOpen,
        kind,
        group,
      });
      if (!groupOpen) return;
      const { node, places } = group;
      const more = group.count - places.length;
      const setsize = places.length + (more > 0 ? 1 : 0);
      const under = { level: 3, parent: key, setsize, open: null };
      places.forEach((place, j) => {
        const at = place.table ? `${place.table}:${String(place.line)}` : String(place.start);
        const lineId = `${key}@${at}`;
        rows.push({ ...under, type: 'place', id: lineId, posinset: j + 1, node, place });
      });
      if (more > 0) {
        rows.push({
          ...under,
          type: 'more',
          id: `more:${key}`,
          posinset: setsize,
          kind,
          node,
          more,
          capped: group.count >= COUNT_CAP,
        });
      }
    });
  });
  return rows;
}

/** A row of a Hermes file's tables (S3-14). */
export interface TableRow {
  readonly table: HermesTable;
  readonly index: number;
}

/** Opens a result; `row`: in the tables of a Hermes file, which have no text to have a target in. */
export type SearchOpen = (
  node: TreeNode,
  target: CodeTarget | null,
  row: TableRow | undefined,
) => void;

/** Where a row leads; null for a row that only holds others. */
export function destinationOf(row: Row): {
  readonly node: TreeNode;
  readonly target: CodeTarget | null;
  readonly row?: TableRow;
} | null {
  switch (row.type) {
    case 'name': {
      const { hit } = row;
      // As from go to symbol: a class as from the tree, a member at its declaration.
      return hit.id === hit.classId
        ? { node: classNodeOf(hit.id), target: null }
        : { node: classNodeOf(hit.classId), target: definitionOfHit(hit) };
    }
    case 'place': {
      const { text, from, to, start, table, line } = row.place;
      if (table) return { node: { ...row.node }, target: null, row: { table, index: line } };
      // A new node object each time: the code pane asks again, the cache answers.
      return { node: { ...row.node }, target: { at: start, expect: { text, from, to } } };
    }
    case 'more':
      return { node: { ...row.node }, target: null };
    default:
      return null;
  }
}

export type KeyStep =
  | { readonly type: 'focus'; readonly index: number }
  | { readonly type: 'toggle' }
  | { readonly type: 'activate' };

/**
 * What `key` does on the row at `index` (the WAI-ARIA tree keys); `page` rows are on screen. Null
 * for a key the list does not take.
 */
export function keyStep(
  rows: readonly Row[],
  index: number,
  key: string,
  page: number,
): KeyStep | null {
  const row = rows[index];
  if (!row) return null;
  const focus = (to: number): KeyStep => ({
    type: 'focus',
    index: Math.max(0, Math.min(rows.length - 1, to)),
  });
  switch (key) {
    case 'ArrowDown':
      return focus(index + 1);
    case 'ArrowUp':
      return focus(index - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'PageDown':
      return focus(index + page);
    case 'PageUp':
      return focus(index - page);
    case 'ArrowRight':
      if (row.open === false) return { type: 'toggle' };
      return focus(row.open ? index + 1 : index);
    case 'ArrowLeft': {
      if (row.open) return { type: 'toggle' };
      const parent = rows.findIndex((r) => r.id === row.parent);
      return focus(parent < 0 ? index : parent);
    }
    case 'Enter':
      return row.open === null ? { type: 'activate' } : { type: 'toggle' };
    default:
      return null;
  }
}

/**
 * The row whose name starts with what was typed, from the one at `index` round the list; -1 if
 * none. One letter goes on to the next such row; more letters can stay on this one.
 */
export function typeTo(rows: readonly Row[], index: number, typed: string): number {
  const prefix = typed.toLowerCase();
  const start = typed.length === 1 ? index + 1 : index;
  for (let i = 0; i < rows.length; i++) {
    const at = (start + i) % rows.length;
    const row = rows[at];
    const name =
      row?.type === 'name' ? row.hit.name : row?.type === 'group' ? row.group.node.name : null;
    if (name?.toLowerCase().startsWith(prefix)) return at;
  }
  return -1;
}
