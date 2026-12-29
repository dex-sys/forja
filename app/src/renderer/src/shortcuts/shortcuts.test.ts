import { describe, expect, it } from 'vitest';
import {
  filterShortcuts,
  GROUPS,
  keysText,
  matches,
  SHORTCUTS,
  type KeyPress,
  type ShortcutId,
} from './shortcuts';

interface Mods { ctrl?: boolean; shift?: boolean; alt?: boolean }

const press = (key: string, mods: Mods = {}): KeyPress => ({
  key,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
  metaKey: false,
});

/** The same keys on purpose: each does its own thing where its `where` says. */
const SHARED: Readonly<Record<string, readonly ShortcutId[]>> = {
  Esc: ['cancelOpen', 'goToClose', 'findClose', 'stepBack'],
  Enter: ['goToOpen', 'runSearch', 'findEnter', 'consolePlace', 'terminalRun', 'traceOpen', 'openRow'],
  // The same key there and back, as in IDA.
  Space: ['flow', 'flowOpen', 'callsFlow'],
  E: ['callsUnfold', 'traceExpand'],
  'Shift+Enter': ['findEnter', 'terminalLine'],
  'Ctrl+C': ['copy', 'terminalStop'],
  'Ctrl+E': ['exportTrace', 'exportImage'],
  'Ctrl+Z': ['undo', 'egoUndo'],
  'Ctrl+Shift+Z': ['redo', 'egoRedo'],
  Delete: ['egoRemove', 'markDelete'],
  F2: ['rename', 'markEdit', 'renameInTree'],
  '↑': ['goToChoose', 'terminalHistory', 'traceMove', 'rows'],
  '↓': ['goToChoose', 'toResults', 'terminalHistory', 'traceMove', 'rows'],
  '←': ['traceMove', 'branches'],
  '→': ['traceMove', 'branches'],
  // The wheel's direction tells them apart.
  'Ctrl+Wheel': ['traceZoomIn', 'traceZoomOut', 'zoomIn', 'zoomOut'],
};

const ids = (query: string) => filterShortcuts(query).map((s) => s.id);

describe('the list of shortcuts', () => {
  it('has unique ids, every one with a label and keys, in group order', () => {
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
    expect(SHORTCUTS.every((s) => s.label && s.keys.length > 0)).toBe(true);
    const order = SHORTCUTS.map((s) => GROUPS.indexOf(s.group));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('gives no keys to two actions, unless they work in different places', () => {
    const owners = new Map<string, ShortcutId[]>();
    for (const s of SHORTCUTS) {
      for (const combo of s.keys) {
        const k = combo.join('+');
        owners.set(k, [...(owners.get(k) ?? []), s.id]);
      }
    }
    for (const [keys, who] of owners) {
      if (who.length === 1) continue;
      expect(who, keys).toEqual(SHARED[keys]);
      const places = who.map((id) => SHORTCUTS.find((s) => s.id === id)?.where);
      if (keys !== 'Ctrl+Wheel') expect(new Set(places).size, keys).toBe(who.length);
    }
  });

  it('writes the keys as text for the hints', () => {
    expect(keysText('closeTab')).toBe('Ctrl+W');
  });
});

describe('matching a key press', () => {
  it('takes letters in either case', () => {
    expect(matches(press('o', { ctrl: true }), 'open')).toBe(true);
    expect(matches(press('O', { ctrl: true }), 'open')).toBe(true);
    expect(matches(press('F', { ctrl: true, shift: true }), 'search')).toBe(true);
    expect(matches(press('f', { ctrl: true }), 'search')).toBe(false);
  });

  it('takes Ctrl+/ with or without Shift (a Spanish keyboard types it with Shift+7), and F1', () => {
    expect(matches(press('/', { ctrl: true }), 'shortcuts')).toBe(true);
    expect(matches(press('/', { ctrl: true, shift: true }), 'shortcuts')).toBe(true);
    expect(matches(press('F1'), 'shortcuts')).toBe(true);
    expect(matches(press('/'), 'shortcuts')).toBe(false);
    expect(matches(press('/', { ctrl: true, alt: true }), 'shortcuts')).toBe(false);
  });

  it('takes the brackets typed with AltGr, which Windows reads as Ctrl+Alt', () => {
    expect(matches(press('['), 'egoCallers')).toBe(true);
    expect(matches(press(']', { ctrl: true, alt: true }), 'egoCallees')).toBe(true);
    expect(matches(press(']', { ctrl: true }), 'egoCallees')).toBe(false);
  });

  it('asks for exactly its modifiers', () => {
    expect(matches(press('Escape', { shift: true }), 'closeUsages')).toBe(true);
    expect(matches(press('Escape'), 'closeUsages')).toBe(false);
    expect(matches(press('F6'), 'nextArea')).toBe(true);
    expect(matches(press('F6', { shift: true }), 'nextArea')).toBe(false);
    expect(matches(press('F6', { shift: true }), 'previousArea')).toBe(true);
    expect(matches(press('Enter', { ctrl: true, shift: true }), 'keepTab')).toBe(true);
    expect(matches(press('Enter'), 'keepTab')).toBe(false);
    expect(matches(press('W', { ctrl: true, shift: true }), 'closeOthers')).toBe(true);
    expect(matches(press('w', { ctrl: true }), 'closeOthers')).toBe(false);
  });
});

describe('the filter of the sheet', () => {
  it('shows everything with no words', () => {
    expect(filterShortcuts('  ')).toHaveLength(SHORTCUTS.length);
  });

  it('matches the action, the group and the place, all words in any order', () => {
    expect(ids('usages close')).toEqual(['closeUsages']);
    expect(ids('TABS next')).toEqual(['nextTab']);
    expect(ids('nothing like this')).toEqual([]);
  });

  it('matches keys, together in one alternative', () => {
    expect(ids('ctrl f')).toEqual(expect.arrayContaining(['find', 'search']));
    expect(ids('ctrl f')).not.toContain('findNext');
    expect(ids('ctrl+f')).toEqual(ids('f ctrl'));
    expect(ids('f12')).toEqual(['definition', 'usages']);
    expect(ids('shift esc')).toEqual(['closeUsages']);
    expect(ids('alt left')).toEqual(['back']);
    // F12 is one alternative, Ctrl+Click another: no single one is both.
    expect(ids('ctrl f12')).toEqual([]);
  });

  it('takes one letter as the start of a word of the action, the group or the place', () => {
    expect(ids('u')).toEqual(expect.arrayContaining(['usages', 'closeUsages']));
    expect(ids('close t')).toContain('closeTab');
    // In the middle of a word it does not count.
    expect(ids('k')).not.toContain('back');
  });

  it('takes the names of the keys as shown or as commonly typed', () => {
    expect(ids('middle click')).toEqual(['closeTab']);
    expect(ids('double click')).toEqual(['keepTab']);
    expect(ids('mouse back')).toEqual(['back']);
    expect(ids('ctrl + f')).toEqual(ids('ctrl f'));
    expect(ids('ctrl+shift+f')).toEqual(['search']);
    expect(ids('page up')).toEqual(expect.arrayContaining(['previousTab', 'moveTabLeft']));
    expect(ids('ctrl page up')).toEqual(expect.arrayContaining(['previousTab', 'moveTabLeft']));
    expect(ids('pgup')).toEqual(expect.arrayContaining(['previousTab', 'moveTabLeft']));
    expect(ids('up')).toEqual(expect.arrayContaining(['goToChoose', 'rows', 'moveTabLeft']));
    expect(ids('ctrl++')).toEqual(['zoomIn']);
    expect(ids('ctrl + +')).toEqual(['zoomIn']);
    expect(ids('ctrl +')).toEqual(['zoomIn']);
  });
});
