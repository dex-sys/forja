// The rows of the command palette (S2-06): the menu bar's commands, flattened and searched.
import type { WindowState } from '@shared/window';
import { matchesQuery, shortcut, type Combo } from '../shortcuts/shortcuts';
import { strings } from '../strings';
import { canRun } from './commands';
import type { MenuBarState } from './MenuBar';
import { MENUS, type CommandId } from './menus';

export interface PaletteRow {
  readonly id: CommandId;
  /** As its menu reads it now. */
  readonly label: string;
  readonly menu: string;
  /** The first of its alternatives; empty if it has none. */
  readonly keys: Combo;
  readonly enabled: boolean;
  /** Where it can be done, said only of one that cannot be done now. */
  readonly where: string | undefined;
}

/** How well the name answers: it starts as typed, one of its words does, or neither. */
function rank(label: string, query: string): number {
  const name = label.toLowerCase();
  if (name.startsWith(query)) return 0;
  const first = query.split(/\s+/)[0] ?? '';
  return name.split(/\s+/).some((word) => word.startsWith(first)) ? 1 : 2;
}

/**
 * The commands that match every word of `query` by name, menu, other words or keys: those that can
 * be done first, then by how well the name answers, then as the menus have them.
 */
export function paletteRows(
  state: MenuBarState,
  win: WindowState | null,
  query: string,
): PaletteRow[] {
  const typed = query.trim().toLowerCase();
  const rows = MENUS.flatMap((menu) =>
    menu.entries.flatMap((entry) => {
      if (typeof entry !== 'object') return [];
      const { id } = entry;
      if (id === 'palette') return []; // it is open already
      const own = entry.shortcut === undefined ? undefined : shortcut(entry.shortcut);
      const label = state.labels?.[id] ?? strings.menu[id];
      const name = strings.menu[menu.id];
      const text = [label, name, strings.palette.also[id] ?? ''].join(' ');
      if (!matchesQuery(typed, text, own?.keys ?? [[]])) return [];
      const enabled = canRun(id, state, win);
      const where = enabled ? undefined : own?.where;
      return [{ id, label, menu: name, keys: own?.keys[0] ?? [], enabled, where }];
    }),
  );
  // The sort keeps the menus' order among equals.
  return rows.sort(
    (a, b) => Number(b.enabled) - Number(a.enabled) || rank(a.label, typed) - rank(b.label, typed),
  );
}
