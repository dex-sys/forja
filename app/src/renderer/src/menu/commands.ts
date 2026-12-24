// What the menu bar (S2-23) and the command palette (S2-06) share: what can be done now.
import type { WindowState } from '@shared/window';
import { fieldCommands } from './field-commands';
import type { MenuBarState } from './MenuBar';
import type { CommandId } from './menus';

/** The screen's commands, as they apply to what had the focus. */
export function stateFor(read: () => MenuBarState, origin: HTMLElement | null): MenuBarState {
  const screen = read();
  return { ...screen, run: { ...screen.run, ...fieldCommands(origin) } };
}

/** Whether `id` can be done now. The zoom is the window's to say: it stops at its limits. */
export function canRun(id: CommandId, state: MenuBarState, win: WindowState | null): boolean {
  if (id === 'zoomIn') return win?.canZoomIn !== false;
  if (id === 'zoomOut') return win?.canZoomOut !== false;
  return state.run[id] !== undefined;
}
