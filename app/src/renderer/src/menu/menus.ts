// What the menu bar holds (S2-23). Pure: the bar draws it, and the test checks that no action of
// the shortcuts list is missing from it.
import type { ShortcutId } from '../shortcuts/shortcuts';
import { strings } from '../strings';

export type MenuId = 'file' | 'edit' | 'view' | 'go' | 'tabs' | 'help';

/** An action of the bar: named after its shortcut, when it has one of its own. */
export type CommandId = Exclude<keyof typeof strings.menu, MenuId | 'label' | 'openRecent' | 'noRecent' | 'missing'>;

export interface MenuCommand {
  readonly id: CommandId;
  /** Whose keys it shows, if it has any. */
  readonly shortcut?: ShortcutId;
  /** A radio of the two views, or a check box. */
  readonly mark?: 'radio' | 'check';
}

export type MenuEntry = MenuCommand | 'separator' | 'recent';

export interface MenuSpec {
  readonly id: MenuId;
  readonly entries: readonly MenuEntry[];
}

const item = (id: CommandId & ShortcutId): MenuCommand => ({ id, shortcut: id });
/** Both views show the key that goes from one to the other. */
const view = (id: 'java' | 'smali'): MenuCommand => ({ id, shortcut: 'switchView', mark: 'radio' });

export const MENUS: readonly MenuSpec[] = [
  {
    id: 'file',
    entries: [
      item('open'),
      'recent',
      'separator',
      item('saveProject'),
      { id: 'saveProjectAs' },
      { id: 'importJadx' },
      'separator',
      item('exportTrace'),
      item('exportImage'),
      'separator',
      item('settings'),
      'separator',
      item('exit'),
    ],
  },
  {
    id: 'edit',
    entries: [
      item('copy'),
      item('fridaHook'),
      { id: 'addHook' },
      item('selectAll'),
      item('rename'),
      'separator',
      item('note'),
      item('bookmark'),
      item('undo'),
      item('redo'),
      'separator',
      item('find'),
      item('findNext'),
      item('findPrevious'),
      'separator',
      item('search'),
    ],
  },
  {
    id: 'view',
    entries: [
      view('java'),
      view('smali'),
      'separator',
      item('stringsTable'),
      { id: 'summary' },
      { id: 'frida' },
      item('notes'),
      item('bookmarks'),
      item('closeUsages'),
      'separator',
      item('zoomIn'),
      item('zoomOut'),
      item('zoomReset'),
      'separator',
      { ...item('fullScreen'), mark: 'check' },
      'separator',
      item('palette'),
    ],
  },
  {
    id: 'go',
    entries: [
      item('back'),
      item('forward'),
      item('previousBookmark'),
      item('nextBookmark'),
      'separator',
      item('goTo'),
      item('goToLine'),
      'separator',
      item('definition'),
      item('usages'),
      item('trace'),
      item('flow'),
      item('calls'),
      item('callGraph'),
      'separator',
      item('filter'),
      item('nextArea'),
      item('previousArea'),
    ],
  },
  {
    id: 'tabs',
    entries: [
      item('nextTab'),
      item('previousTab'),
      'separator',
      item('moveTabLeft'),
      item('moveTabRight'),
      'separator',
      item('keepTab'),
      'separator',
      item('closeTab'),
      item('closeOthers'),
    ],
  },
  { id: 'help', entries: [item('shortcuts'), 'separator', { id: 'about' }] },
];

/** The shortcuts with no item of their own, and why. */
export const NOT_IN_MENU: Partial<Record<ShortcutId, string>> = {
  runScript: 'a button of the script on screen, in the Frida tab',
  consolePlace: 'a key of the Frida console',
  terminalRun: 'a key of the Frida terminal',
  terminalLine: 'a key of the Frida terminal',
  terminalComplete: 'a key of the Frida terminal',
  terminalHistory: 'a key of the Frida terminal',
  terminalStop: 'a key of the Frida terminal',
  cancelOpen: 'the Cancel button of the opening screen, the only thing on it',
  goToChoose: 'a key inside the Go to box',
  goToOpen: 'a key inside the Go to box',
  goToClose: 'a key inside the Go to box',
  codeEnds: 'moves the caret',
  symbolInfo: 'what resting the pointer on a name shows, at the caret',
  runSearch: 'a key inside Search',
  toResults: 'a key inside Search',
  findEnter: 'a key inside the find bar',
  findClose: 'a key inside the find bar',
  matchCase: 'a toggle shown in the find bar and Search',
  wholeWord: 'a toggle shown in the find bar and Search',
  regexp: 'a toggle shown in the find bar and Search',
  contextMenu: 'opens a menu itself',
  stringsCopyName: 'a key inside the strings table, and in its context menu',
  renameInTree: 'a key on a row of the class tree; in the code, Edit > Rename…',
  markEdit: 'a key inside the notes and bookmarks panel',
  markDelete: 'a key inside the notes and bookmarks panel',
  traceMove: 'moves inside the graph',
  traceStart: 'moves inside the graph',
  traceOpen: 'a key inside the graph',
  flowOpen: 'a key inside the graph',
  callsUnfold: 'a key inside the graph, and a click on the box',
  callsFlow: 'a key inside the graph',
  egoCallers: 'a button on the box',
  egoCallees: 'a button on the box',
  egoRemove: 'a button of the details',
  egoUndo: 'a button of the graph',
  egoRedo: 'a button of the graph',
  traceZoomIn: 'a button of the graph',
  traceZoomOut: 'a button of the graph',
  traceFit: 'a button of the graph',
  traceFull: 'a key inside the graph',
  traceExpand: 'a button of the graph',
  traceMore: 'a button of the graph',
  tracePan: 'moves the graph',
  menuBar: 'goes to the bar',
  stepBack: 'what Esc does depends on where the focus is',
  rows: 'moves inside a list',
  branches: 'moves inside a tree',
  openRow: 'a key inside a list',
};

/** The commands of `menu` that cannot be done now: those nothing runs. */
export function disabledIn(menu: MenuSpec, can: (id: CommandId) => boolean): CommandId[] {
  return menu.entries.flatMap((e) => (typeof e === 'object' && !can(e.id) ? [e.id] : []));
}

/** The menu `by` places from `id`, round the ends. */
export function neighbourMenu(id: MenuId, by: -1 | 1): MenuId {
  const at = MENUS.findIndex((m) => m.id === id);
  return MENUS[(at + by + MENUS.length) % MENUS.length]?.id ?? id;
}

/** The next menu after `from` whose name starts with `letter`, if any. */
export function menuByLetter(letter: string, from: MenuId): MenuId | null {
  const at = MENUS.findIndex((m) => m.id === from);
  const round = [...MENUS.slice(at + 1), ...MENUS.slice(0, at + 1)];
  const wanted = letter.toLowerCase();
  return round.find((m) => strings.menu[m.id].toLowerCase().startsWith(wanted))?.id ?? null;
}
