import { describe, expect, it } from 'vitest';
import { keysOf } from '../shortcuts/shortcuts';
import type { MenuBarState } from './MenuBar';
import { MENUS, type CommandId } from './menus';
import { paletteRows } from './palette-rows';

/** All but the palette itself. */
const commands = MENUS.flatMap((m) => m.entries.filter((e) => typeof e === 'object')).filter(
  (c) => c.id !== 'palette',
);

/** A screen on which everything, or only `ids`, can be done. */
const state = (ids: readonly CommandId[] = commands.map((c) => c.id)): MenuBarState => ({
  view: null,
  run: Object.fromEntries(ids.map((id) => [id, () => undefined])),
});

const found = (query: string, on = state()) => paletteRows(on, null, query).map((r) => r.id);

describe('the rows of the command palette', () => {
  it('are the commands of the menus, once each, in their order, with their first keys', () => {
    const rows = paletteRows(state(), null, '');
    expect(rows.map((r) => r.id)).toEqual(commands.map((c) => c.id));
    expect(rows.map((r) => r.keys)).toEqual(
      commands.map((c) => (c.shortcut ? keysOf(c.shortcut) : [])),
    );
  });

  it('match by keys, name and menu, with or without keys of their own', () => {
    expect(found('ctrl f')[0]).toBe('find');
    expect(found('about')).toEqual(['about']);
    expect(found('save as')).toEqual(['saveProjectAs']);
    expect(found('tabs close')).toEqual(['closeTab', 'closeOthers']);
    expect(found('nothing like it')).toEqual([]);
  });

  it('answer to other words', () => {
    expect(found('xref')[0]).toBe('usages');
    expect(found('cfg')).toEqual(['flow']);
    expect(found('hook')).toEqual(['fridaHook', 'addHook']);
    expect(found('snippet')).toEqual(['fridaHook']);
  });

  it('answer to their names in the shortcuts sheet', () => {
    expect(found('go to definition')).toEqual(['definition']);
    expect(found('go to line')).toEqual(['goToLine']);
  });

  it('put the command of exactly the typed keys first', () => {
    expect(found('f11')).toEqual(['fullScreen', 'bookmark']);
    expect(found('f1')[0]).toBe('shortcuts');
    expect(found('ctrl + f')[0]).toBe('find');
    expect(found('ctrl f11')[0]).toBe('bookmark');
    // What cannot be done still goes last.
    expect(found('f11', state(['bookmark']))).toEqual(['bookmark', 'fullScreen']);
  });

  it('put a name that starts as typed before one that has such a word further on', () => {
    // "Add bookmark" (Edit) comes before "Bookmarks panel" (View) in the menus.
    // Undo and redo say "bookmark" in the shortcuts sheet.
    expect(found('bookmark')).toEqual([
      'bookmarks',
      'bookmark',
      'previousBookmark',
      'nextBookmark',
      'undo',
      'redo',
    ]);
    expect(found('next')).toEqual(['nextBookmark', 'nextArea', 'nextTab', 'findNext']);
  });

  it('put what cannot be done last, disabled and with its place', () => {
    const rows = paletteRows(state(['usages']), null, 'us');
    expect(rows[0]).toMatchObject({ id: 'usages', enabled: true, where: undefined });
    expect(rows.slice(1).every((r) => !r.enabled)).toBe(true);
    const find = paletteRows(state([]), null, 'find usages')[0];
    expect(find).toMatchObject({ enabled: false, where: 'in the code and the strings table' });
    // "Close usages panel" comes first in the menus: enabled goes before that.
    expect(found('usages', state(['usages']))).toEqual(['usages', 'closeUsages']);
  });

  it('stop the zoom at the window’s limits', () => {
    const win = { canZoomIn: false, canZoomOut: true, fullScreen: false };
    const rows = paletteRows(state(), win, 'zoom');
    expect(rows.find((r) => r.id === 'zoomIn')?.enabled).toBe(false);
    expect(rows.find((r) => r.id === 'zoomOut')?.enabled).toBe(true);
  });

  it('read as the menu does now', () => {
    const on = { ...state(), labels: { note: 'Edit the note…' } };
    expect(paletteRows(on, null, 'edit the note')[0]?.label).toBe('Edit the note…');
  });
});
