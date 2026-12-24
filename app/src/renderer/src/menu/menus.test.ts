import { describe, expect, it } from 'vitest';
import { SHORTCUTS, shortcut } from '../shortcuts/shortcuts';
import { disabledIn, menuByLetter, MENUS, neighbourMenu, NOT_IN_MENU } from './menus';

const commands = MENUS.flatMap((m) => m.entries.filter((e) => typeof e === 'object'));

describe('the menu bar', () => {
  it('has File, Edit, View, Go, Tabs and Help', () => {
    expect(MENUS.map((m) => m.id)).toEqual(['file', 'edit', 'view', 'go', 'tabs', 'help']);
  });

  it('has an item for every action of the shortcuts list, or says why not', () => {
    const inMenu = new Set(commands.map((c) => c.shortcut));
    for (const { id } of SHORTCUTS) {
      expect(inMenu.has(id) !== id in NOT_IN_MENU, id).toBe(true);
    }
  });

  it('names every item once, with keys from the list', () => {
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
    for (const { shortcut: keys } of commands) {
      if (keys) expect(() => shortcut(keys)).not.toThrow();
    }
  });

  it('disables what nothing runs', () => {
    const help = MENUS.find((m) => m.id === 'help');
    expect(help && disabledIn(help, () => false)).toEqual(['shortcuts', 'about']);
    expect(help && disabledIn(help, () => true)).toEqual([]);
  });

  it('goes round the menus, and to a menu by its first letter', () => {
    expect(neighbourMenu('file', -1)).toBe('help');
    expect(neighbourMenu('help', 1)).toBe('file');
    expect(neighbourMenu('edit', 1)).toBe('view');
    expect(menuByLetter('g', 'file')).toBe('go');
    expect(menuByLetter('T', 'help')).toBe('tabs');
    expect(menuByLetter('z', 'file')).toBeNull();
  });
});
