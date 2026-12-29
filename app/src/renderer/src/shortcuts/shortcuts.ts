// Every keyboard shortcut of the app (S2-12, RF-50): the sheet lists them, the hints draw their
// keys from here and the handlers match them, so none can say something else.
import { strings } from '../strings';

export const GROUPS = [
  'file',
  'navigate',
  'search',
  'tabs',
  'code',
  'trace',
  'areas',
  'view',
] as const;

export type ShortcutGroup = (typeof GROUPS)[number];

/** Keys pressed together, as their caps read: `['Ctrl', 'O']`. */
export type Combo = readonly string[];

export interface Shortcut {
  readonly id: ShortcutId;
  readonly group: ShortcutGroup;
  readonly label: string;
  /** Alternatives: any of them does it. */
  readonly keys: readonly Combo[];
  /** Only for those that do not work everywhere. */
  readonly where?: string | undefined;
}

export type ShortcutId = keyof typeof strings.shortcuts.actions;

const WHERE = strings.shortcuts.where;

function entry(
  id: ShortcutId,
  group: ShortcutGroup,
  keys: readonly Combo[],
  where?: string,
): Shortcut {
  return { id, group, label: strings.shortcuts.actions[id], keys, where };
}

export const SHORTCUTS: readonly Shortcut[] = [
  entry('open', 'file', [['Ctrl', 'O']]),
  entry('saveProject', 'file', [['Ctrl', 'S']]),
  entry('exportTrace', 'file', [['Ctrl', 'E']], WHERE.trace),
  entry('exportImage', 'file', [['Ctrl', 'E']], WHERE.image),
  entry('settings', 'file', [['Ctrl', ',']]),
  entry('exit', 'file', [['Ctrl', 'Q']]),
  entry('cancelOpen', 'file', [['Esc']], WHERE.opening),

  entry('goTo', 'navigate', [['Ctrl', 'N'], ['Ctrl', 'P']]),
  entry('goToChoose', 'navigate', [['↑'], ['↓']], WHERE.goTo),
  entry('goToOpen', 'navigate', [['Enter']], WHERE.goTo),
  entry('goToClose', 'navigate', [['Esc']], WHERE.goTo),
  entry('definition', 'navigate', [['F12'], ['Ctrl', 'Click']], WHERE.code),
  entry('usages', 'navigate', [['Shift', 'F12']], WHERE.codeAndTable),
  entry('trace', 'navigate', [['Ctrl', 'Shift', 'T']], WHERE.code),
  entry('flow', 'navigate', [['Space']], WHERE.code),
  entry('calls', 'navigate', [['Ctrl', 'Shift', 'K']], WHERE.code),
  entry('callGraph', 'navigate', [['Ctrl', 'Shift', 'G']], WHERE.code),
  entry('stringsTable', 'navigate', [['Ctrl', 'Shift', 'L']]),
  entry('back', 'navigate', [['Alt', '←'], ['Mouse back']]),
  entry('forward', 'navigate', [['Alt', '→'], ['Mouse forward']]),
  entry('goToLine', 'navigate', [['Ctrl', 'Alt', 'G']], WHERE.code),
  entry('codeEnds', 'navigate', [['Ctrl', 'Home'], ['Ctrl', 'End']], WHERE.code),
  entry('nextBookmark', 'navigate', [['Alt', 'PgDn']]),
  entry('previousBookmark', 'navigate', [['Alt', 'PgUp']]),

  entry('search', 'search', [['Ctrl', 'Shift', 'F']]),
  entry('runSearch', 'search', [['Enter']], WHERE.search),
  entry('toResults', 'search', [['↓']], WHERE.search),
  entry('find', 'search', [['Ctrl', 'F']], WHERE.find),
  entry('findNext', 'search', [['F3']], WHERE.codeAndTrace),
  entry('findPrevious', 'search', [['Shift', 'F3']], WHERE.codeAndTrace),
  entry('findEnter', 'search', [['Enter'], ['Shift', 'Enter']], WHERE.findBar),
  entry('findClose', 'search', [['Esc']], WHERE.codeAndTrace),
  entry('matchCase', 'search', [['Alt', 'C']], WHERE.findAndSearch),
  entry('wholeWord', 'search', [['Alt', 'W']], WHERE.findAndSearch),
  entry('regexp', 'search', [['Alt', 'R']], WHERE.findAndSearch),

  entry('closeTab', 'tabs', [['Ctrl', 'W'], ['Middle click']]),
  entry('nextTab', 'tabs', [['Ctrl', 'Tab'], ['Ctrl', 'PgDn']]),
  entry('previousTab', 'tabs', [['Ctrl', 'Shift', 'Tab'], ['Ctrl', 'PgUp']]),
  entry('moveTabLeft', 'tabs', [['Ctrl', 'Shift', 'PgUp']]),
  entry('moveTabRight', 'tabs', [['Ctrl', 'Shift', 'PgDn']]),
  entry('keepTab', 'tabs', [['Ctrl', 'Shift', 'Enter'], ['Double-click']]),
  entry('closeOthers', 'tabs', [['Ctrl', 'Shift', 'W']]),

  entry('switchView', 'code', [['Ctrl', 'Shift', 'S']]),
  entry('symbolInfo', 'code', [['I']], WHERE.code),
  entry('rename', 'code', [['N'], ['F2']], WHERE.code),
  entry('note', 'code', [[';']], WHERE.code),
  entry('bookmark', 'code', [['Ctrl', 'F11']], WHERE.code),
  entry('undo', 'code', [['Ctrl', 'Z']], WHERE.notTyping),
  entry('redo', 'code', [['Ctrl', 'Shift', 'Z']], WHERE.notTyping),
  entry('copy', 'code', [['Ctrl', 'C']], WHERE.codeAndTable),
  entry('fridaHook', 'code', [['Ctrl', 'Shift', 'H']], WHERE.code),
  entry('runScript', 'code', [['Ctrl', 'Enter']], WHERE.frida),
  entry('consolePlace', 'code', [['Enter']], WHERE.console),
  entry('terminalRun', 'code', [['Enter']], WHERE.terminal),
  entry('terminalLine', 'code', [['Shift', 'Enter']], WHERE.terminal),
  entry('terminalComplete', 'code', [['Tab']], WHERE.terminal),
  entry('terminalHistory', 'code', [['↑'], ['↓']], WHERE.terminal),
  entry('terminalStop', 'code', [['Ctrl', 'C']], WHERE.terminal),
  entry('selectAll', 'code', [['Ctrl', 'A']], WHERE.codeAndTable),
  entry('contextMenu', 'code', [['Shift', 'F10'], ['Menu']], WHERE.codeAndTabs),

  entry('traceMove', 'trace', [['↑'], ['↓'], ['←'], ['→']], WHERE.graph),
  entry('traceStart', 'trace', [['Home']], WHERE.graph),
  entry('traceOpen', 'trace', [['Enter']], WHERE.graph),
  entry('flowOpen', 'trace', [['Space']], WHERE.flow),
  entry('callsUnfold', 'trace', [['E']], WHERE.calls),
  entry('callsFlow', 'trace', [['Space']], WHERE.calls),
  entry('egoCallers', 'trace', [['[']], WHERE.callGraph),
  entry('egoCallees', 'trace', [[']']], WHERE.callGraph),
  entry('egoRemove', 'trace', [['Delete']], WHERE.callGraph),
  entry('egoUndo', 'trace', [['Ctrl', 'Z']], WHERE.callGraph),
  entry('egoRedo', 'trace', [['Ctrl', 'Shift', 'Z']], WHERE.callGraph),
  entry('traceZoomIn', 'trace', [['+'], ['Ctrl', 'Wheel']], WHERE.graph),
  entry('traceZoomOut', 'trace', [['-'], ['Ctrl', 'Wheel']], WHERE.graph),
  entry('traceFit', 'trace', [['0']], WHERE.graph),
  entry('traceFull', 'trace', [['1']], WHERE.graph),
  entry('traceExpand', 'trace', [['E']], WHERE.trace),
  entry('traceMore', 'trace', [['Shift', 'E']], WHERE.trace),
  entry(
    'tracePan',
    'trace',
    [['Shift', '↑'], ['Shift', '↓'], ['Shift', '←'], ['Shift', '→']],
    WHERE.graph,
  ),

  // Alt alone is followed by the bar itself (menu/alt-key.ts): no combination matches it.
  entry('menuBar', 'areas', [['F10'], ['Alt']]),
  entry('nextArea', 'areas', [['F6']]),
  entry('previousArea', 'areas', [['Shift', 'F6']]),
  entry('closeUsages', 'areas', [['Shift', 'Esc']]),
  entry('notes', 'areas', [['Ctrl', 'Shift', 'N']]),
  entry('bookmarks', 'areas', [['Ctrl', 'Shift', 'B']]),
  entry('markEdit', 'areas', [['F2']], WHERE.marks),
  entry('markDelete', 'areas', [['Delete']], WHERE.marks),
  entry('renameInTree', 'areas', [['F2']], WHERE.trees),
  entry('stepBack', 'areas', [['Esc']], WHERE.stepBack),
  entry('filter', 'areas', [['/']], WHERE.outsideFields),
  entry('rows', 'areas', [['↑'], ['↓']], WHERE.lists),
  entry('branches', 'areas', [['←'], ['→']], WHERE.trees),
  entry('openRow', 'areas', [['Enter']], WHERE.lists),
  entry('stringsCopyName', 'areas', [['Ctrl', 'Shift', 'C']], WHERE.table),

  // Zoom is answered by the main process (zoom.ts): listed, never matched here.
  entry('zoomIn', 'view', [['Ctrl', '+'], ['Ctrl', 'Wheel']]),
  entry('zoomOut', 'view', [['Ctrl', '-'], ['Ctrl', 'Wheel']]),
  entry('zoomReset', 'view', [['Ctrl', '0']]),
  entry('fullScreen', 'view', [['F11']]),
  entry('palette', 'view', [['Ctrl', 'Shift', 'P']]),
  entry('shortcuts', 'view', [['F1'], ['Ctrl', '/']]),
];

export function shortcut(id: ShortcutId): Shortcut {
  const found = SHORTCUTS.find((s) => s.id === id);
  if (!found) throw new Error(`No shortcut ${id}`);
  return found;
}

/** The keys a hint shows: the first alternative. */
export function keysOf(id: ShortcutId): Combo {
  return shortcut(id).keys[0] ?? [];
}

/** The same as text: `Ctrl+W`. */
export function keysText(id: ShortcutId): string {
  return keysOf(id).join('+');
}

export type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** Caps whose `KeyboardEvent.key` reads otherwise. */
const EVENT_KEYS: Readonly<Record<string, string>> = {
  '←': 'arrowleft',
  '→': 'arrowright',
  '↑': 'arrowup',
  '↓': 'arrowdown',
  Esc: 'escape',
  PgUp: 'pageup',
  PgDn: 'pagedown',
  Space: ' ',
};

const MODIFIERS = ['Ctrl', 'Shift', 'Alt'];

/** Whether `e` is that combination. Mouse caps (`Click`) never match a key. */
export function matchesCombo(e: KeyPress, combo: Combo): boolean {
  const key = combo.find((cap) => !MODIFIERS.includes(cap));
  if (key === undefined) return false;
  // "/" is Shift+7 on a Spanish keyboard, ";" Shift+comma and "[" AltGr there: how they are typed
  // (AltGr reads as Ctrl+Alt on Windows) is not part of the shortcut.
  const bracket = key === '[' || key === ']';
  const typed = bracket || key === '/' || key === ';';
  if (!(bracket && e.ctrlKey && e.altKey)) {
    if ((e.ctrlKey || e.metaKey) !== combo.includes('Ctrl')) return false;
    if (e.altKey !== combo.includes('Alt')) return false;
  }
  if (!typed && e.shiftKey !== combo.includes('Shift')) return false;
  return e.key.toLowerCase() === (EVENT_KEYS[key] ?? key.toLowerCase());
}

export function matches(e: KeyPress, id: ShortcutId): boolean {
  return shortcut(id).keys.some((combo) => matchesCombo(e, combo));
}

/** Other words people type for a cap. */
const ALIASES: Readonly<Record<string, string>> = {
  '←': 'left arrow',
  '→': 'right arrow',
  '↑': 'up arrow',
  '↓': 'down arrow',
  Esc: 'escape',
  PgUp: 'pageup page up',
  PgDn: 'pagedown page down',
  Ctrl: 'control',
  ',': 'comma',
};

/**
 * A cap answers its name, each word of it ("middle click") and the other names, or their start;
 * one letter must be the whole cap.
 */
function capHas(cap: string, word: string): boolean {
  const name = cap.toLowerCase();
  const names = [name, ...name.split(/[ -]/), ...(ALIASES[cap]?.split(' ') ?? [])];
  return names.some((n) => n === word || (word.length > 1 && n.startsWith(word)));
}

/** One letter must start a word of the text: typing "usages" goes through "u". */
function textHas(text: string, word: string): boolean {
  return word.length > 1 ? text.includes(word) : text.split(' ').some((w) => w.startsWith(word));
}

/** The words of what is typed, lower case. */
function queryWords(query: string): string[] {
  return (
    query
      .toLowerCase()
      // A "+" between two keys joins them ("ctrl + f"); any other is the key itself ("ctrl ++").
      .replace(/(?<=[^\s+])\s*\+\s*(?=\S)/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
}

/** Whether `query` names all the keys of one of `combos`, and nothing else: "f1" is not F11. */
export function isExactKeys(query: string, combos: readonly Combo[]): boolean {
  const words = queryWords(query);
  return combos.some(
    (combo) =>
      combo.length > 0 &&
      combo.length === words.length &&
      combo.every((cap) =>
        words.some((w) => w === cap.toLowerCase() || ALIASES[cap]?.split(' ').includes(w)),
      ),
  );
}

/**
 * Whether every word of `query`, in any order, is in `text` or names a key ("ctrl f"). The keys must
 * all belong to one of `combos`: none at all would match nothing, so what has no keys gives `[[]]`.
 */
export function matchesQuery(query: string, text: string, combos: readonly Combo[]): boolean {
  const words = queryWords(query);
  // Beside Ctrl, Shift or Alt a lone letter is a key: "ctrl f" is not every Ctrl action with a
  // word in F.
  const keys = words.some((w) => ['ctrl', 'control', 'shift', 'alt'].includes(w));
  const low = text.toLowerCase();
  return combos.some((combo) =>
    words.every(
      (w) => (!(keys && w.length === 1) && textHas(low, w)) || combo.some((cap) => capHas(cap, w)),
    ),
  );
}

/** The shortcuts that match `query`, by action, group, place or keys. */
export function filterShortcuts(query: string): readonly Shortcut[] {
  return SHORTCUTS.filter((s) => {
    const text = [s.label, strings.shortcuts.groups[s.group], s.where ?? ''].join(' ');
    return matchesQuery(query, text, s.keys);
  });
}
