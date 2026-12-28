// The command palette (S2-06, RF-14), with the keyboard: it runs the menu bar's commands on what
// had the focus.
import type { Page } from '@playwright/test';
import {
  caretIn,
  caretLine,
  code,
  expect,
  filterField,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
} from './helpers';

const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });
const field = (page: Page) => palette(page).getByRole('textbox', { name: 'Type a command' });
const command = (page: Page, name: string) =>
  palette(page).getByRole('option', { name, exact: true });
/** The row Enter runs, as a screen reader is told of it. */
const chosen = (page: Page) => palette(page).locator('[role=option][data-focused]');

/** Ctrl+Shift+P, `query`, and Enter on the row `name`. */
async function run(page: Page, query: string, name: string): Promise<void> {
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(query);
  await expect(chosen(page)).toHaveAccessibleName(name);
  await page.keyboard.press('Enter');
  await expect(palette(page)).toBeHidden();
}

test('runs a command on what had the focus', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('class Greeter');

  // The caret on a method: its usages.
  await caretIn(editor, 'greet');
  await run(page, 'usages', 'Find usages, Go');
  await expect(page.getByRole('region', { name: 'Usages' })).toContainText('usages in');
  await page.keyboard.press('Shift+Escape');
  await expect(editor).toBeFocused();

  // In a field, Select all and Copy are the field's.
  await app.evaluate(({ clipboard }) => {
    return clipboard.writeText('nothing');
  });
  await filterField(page).fill('Gree');
  await expect(filterField(page)).toBeFocused();
  await run(page, 'select all', 'Select all, Edit');
  await expect(filterField(page)).toBeFocused();
  // It runs two frames after the box goes: until then there is nothing to copy.
  await expect(filterField(page)).toHaveJSProperty('selectionEnd', 4);
  await expect(filterField(page)).toHaveJSProperty('selectionStart', 0);
  await run(page, 'copy', 'Copy, Edit');
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Gree');

  // A dialog opens once the palette has gone, and Esc goes back to the code.
  await editor.focus();
  await run(page, 'about', 'About Forja, Help');
  const about = page.getByRole('dialog', { name: 'About Forja' });
  await expect(about).toBeVisible();
  // A dialog keeps the keys.
  await page.keyboard.press('Control+Shift+P');
  await expect(palette(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
  await expect(editor).toBeFocused();

  // F1, which the box announces, opens the shortcuts in its place.
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('F1');
  await expect(palette(page)).toBeHidden();
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(editor).toBeFocused();

  // With no row chosen, after Backspace, Enter runs the first that can.
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('aboutx');
  await page.keyboard.press('Backspace');
  await expect(command(page, 'About Forja, Help')).toBeVisible();
  await expect(chosen(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(about).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // From a title of the menu bar, a command acts on what had the focus before it.
  await caretIn(editor, 'greet');
  await page.keyboard.press('F10');
  await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
  await run(page, 'usages', 'Find usages, Go');
  await expect(page.getByRole('region', { name: 'Usages' })).toContainText('usages in');
  await page.keyboard.press('Shift+Escape');
  await expect(editor).toBeFocused();

  // Ctrl+N, which the box names, goes to go to in its place.
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+n');
  await expect(palette(page)).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Go to class or symbol' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // Ctrl+P is still go to.
  await page.keyboard.press('Control+p');
  const goTo = page.getByRole('dialog', { name: 'Go to class or symbol' });
  await expect(goTo).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(goTo).toBeHidden();
});

test('gives the focus back with the caret where it was, from the menu bar too', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('class Greeter');
  await caretIn(editor, 'greet');
  await expect(caretLine(page)).toHaveText('11');

  // As on a slow machine: the editor is not told that the selection went to the palette. The caret
  // it last saw is then the right one, and it leaves there what the browser puts on focus.
  await editor.evaluate((el) => {
    let away = false;
    el.addEventListener('blur', () => (away = true));
    el.addEventListener('focus', () => (away = false));
    const deaf = (e: Event) => {
      if (away) e.stopImmediatePropagation();
    };
    window.addEventListener('selectionchange', deaf, true);
  });
  // By the menu bar too, whose titles leave the text selection in the code. A few rounds: without
  // the fix, one in five comes out right.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('F10');
    await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
    await page.keyboard.press('Control+Shift+P');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toBeHidden();
    await expect(editor).toBeFocused();
    // Down and up again: from where it was, not from the first line.
    await page.keyboard.press('ArrowDown');
    await expect(caretLine(page)).toHaveText('12', { timeout: 2_000 });
    await page.keyboard.press('ArrowUp');
    await expect(caretLine(page)).toHaveText('11');
  }
});

test('lists, searches and closes, giving the focus back', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('class Greeter');
  await caretIn(editor, 'greet');

  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await expect(command(page, 'Find usages, Go')).toContainText('ShiftF12');
  // The pointer off the list: no row drawn as hovered.
  await page.mouse.move(0, 799);
  await screen(page, 's2-06-palette');
  // The same keys close it, and so does Esc.
  await page.keyboard.press('Control+Shift+P');
  await expect(palette(page)).toBeHidden();
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
  await expect(editor).toBeFocused();

  // The list is longer than the box: the chosen row is kept in sight, both ways.
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  for (let i = 0; i < 30; i++) await page.keyboard.press('ArrowDown');
  await expect(chosen(page)).toBeInViewport({ ratio: 1 });
  await expect(command(page, 'Open…, File')).not.toBeInViewport();
  for (let i = 0; i < 29; i++) await page.keyboard.press('ArrowUp');
  await expect(chosen(page)).toBeInViewport({ ratio: 1 });
  // The scrollbar dragged: the list moves, and the caret stays in the field.
  const list = palette(page).getByRole('group', { name: 'Commands' });
  const at = await list.boundingBox();
  if (!at) throw new Error('No list');
  await list.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.mouse.move(at.x + at.width - 4, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width - 4, at.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // What cannot be done now is last, disabled, with its place.
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('book');
  await expect(command(page, 'Add bookmark, Edit')).toBeVisible();
  await expect(command(page, 'Next bookmark, Go')).toHaveAttribute('aria-disabled', 'true');
  await expect(palette(page).getByRole('option').last()).toHaveAttribute('aria-disabled', 'true');
  await expect(palette(page).getByRole('status')).toHaveText('6 commands');
  await screen(page, 's2-06-palette-search');
  await field(page).fill('qqqq');
  const none = 'No command matches “qqqq”. For classes and methods, press Ctrl+N.';
  await expect(palette(page).getByRole('paragraph')).toHaveText(none);
  await expect(palette(page).getByRole('status')).toHaveText(none);
  await screen(page, 's2-06-palette-none');
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
  await expect(editor).toBeFocused();

  // A press outside.
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await page.mouse.click(20, 780);
  await expect(palette(page)).toBeHidden();
  await expect(editor).toBeFocused();

  // From the View menu, what had the focus before the bar is what a command acts on.
  await page.keyboard.press('F10');
  await page.keyboard.press('v');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu', { name: 'View' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: /^Command palette/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('usages');
  await expect(chosen(page)).toHaveAccessibleName('Find usages, Go');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Usages' })).toContainText('usages in');
});

test('without a project it offers what can be done', async ({ launch }) => {
  const { page } = await launch({ open: false });
  await page.keyboard.press('Control+Shift+P');
  await expect(field(page)).toBeFocused();
  await expect(command(page, 'Open…, File')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(command(page, 'Save project, File')).toHaveAttribute('aria-disabled', 'true');
  await screen(page, 's2-06-palette-welcome');
  await page.keyboard.type('qqqq');
  // Nothing to go to yet.
  await expect(palette(page).getByRole('paragraph')).toHaveText('No command matches “qqqq”.');
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
});
