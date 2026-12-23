// The classic menu bar (S2-23): every menu with the keyboard, an action of each, what is disabled
// and where the focus ends up.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  caretIn,
  caretLine,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  treeRow,
} from './helpers';

const MENUS = ['File', 'Edit', 'View', 'Go', 'Tabs', 'Help'] as const;
type MenuName = (typeof MENUS)[number];

const bar = (page: Page) => page.getByRole('menubar', { name: 'Menu bar' });
const title = (page: Page, name: MenuName) =>
  bar(page).getByRole('menuitem', { name, exact: true });
const menu = (page: Page, name: string) => page.getByRole('menu', { name, exact: true });
/** A row of the open menu, by its label: its keys are part of its name. */
const item = (page: Page, name: MenuName, label: string) =>
  menu(page, name)
    .locator('[role^=menuitem]')
    .filter({ has: page.getByText(label, { exact: true }) });

/** F10, along the bar, and down into `name`. */
async function openMenu(page: Page, name: MenuName): Promise<void> {
  // The last one has given the focus back.
  await expect(bar(page).locator(':focus')).toHaveCount(0);
  await page.keyboard.press('F10');
  await expect(title(page, 'File')).toBeFocused();
  for (let i = 0; i < MENUS.indexOf(name); i++) await page.keyboard.press('ArrowRight');
  await expect(title(page, name)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu(page, name)).toBeVisible();
}

/** Opens `name`, walks down to `label` and presses Enter. */
async function choose(page: Page, name: MenuName, label: string): Promise<void> {
  await openMenu(page, name);
  const wanted = item(page, name, label);
  await expect(wanted).not.toHaveAttribute('aria-disabled', 'true');
  for (let i = 0; i < 20; i++) {
    if (await wanted.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('ArrowDown');
  }
  await expect(wanted).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu(page, name)).toBeHidden();
}

/** The labels of the disabled rows of each menu, as ← → goes through them. */
async function disabled(page: Page, shot?: string): Promise<Record<string, string[]>> {
  const found: Record<string, string[]> = {};
  await openMenu(page, 'File');
  for (const name of MENUS) {
    await expect(menu(page, name)).toBeVisible();
    // The window's state (zoom limits, full screen) arrives just after.
    found[name] = await menu(page, name)
      .locator('[role^=menuitem][aria-disabled=true] [slot=label]')
      .allTextContents();
    if (shot) await screen(page, `${shot}-${name.toLowerCase()}`);
    await page.keyboard.press('ArrowRight');
  }
  // Round the end, to the first again.
  await expect(menu(page, 'File')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(title(page, 'File')).toBeFocused();
  await page.keyboard.press('Escape');
  return found;
}

const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.readText());

test('without a project the menus list everything and disable what cannot be done', async ({
  launch,
}) => {
  const { page } = await launch({ open: false });
  expect(await disabled(page, '30-menu-empty')).toEqual({
    File: [],
    Edit: [
      'Copy',
      'Select all',
      'Find in the code',
      'Find next',
      'Find previous',
      'Search the whole APK',
    ],
    View: ['Java', 'Smali', 'Close usages panel'],
    Go: ['Back', 'Forward', 'Class or symbol…', 'Line…', 'Definition', 'Find usages', 'Filter classes and files'],
    Tabs: ['Next', 'Previous', 'Move left', 'Move right', 'Keep open', 'Close', 'Close others'],
    Help: [],
  });

  // No recent files yet: the submenu says so.
  await openMenu(page, 'File');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const recent = menu(page, 'Open recent');
  await expect(recent.getByRole('menuitem', { name: 'No recent files' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await screen(page, '31-menu-no-recents');
  await page.keyboard.press('ArrowLeft');
  await expect(recent).toBeHidden();
  await expect(menu(page, 'File')).toBeVisible();
});

test('the bar is one stop, opened by Alt or F10, with letters, arrows and Esc', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  // Alt alone, and again: there and back, the caret included.
  await page.keyboard.press('Alt');
  await expect(title(page, 'File')).toBeFocused();
  await page.keyboard.press('Alt');
  await expect(editor).toBeFocused();
  // Alt with another key, or with the window losing the focus in between, is not Alt alone.
  await page.keyboard.press('Alt+c');
  await expect(editor).toBeFocused();
  await page.keyboard.down('Alt');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.keyboard.up('Alt');
  await expect(editor).toBeFocused();
  await page.keyboard.press('AltRight');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+Alt');
  await expect(editor).toBeFocused();

  // Letters, arrows round the ends, Home and End; one Tab stop.
  await page.keyboard.press('F10');
  await page.keyboard.press('g');
  await expect(title(page, 'Go')).toBeFocused();
  await page.keyboard.press('End');
  await expect(title(page, 'Help')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(title(page, 'File')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(title(page, 'Help')).toBeFocused();
  await expect(bar(page).locator('[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(bar(page).locator(':focus')).toHaveCount(0);

  // Enter and Space open on the first item; letters jump to one; Esc twice leaves.
  await editor.focus();
  await page.keyboard.press('F10');
  await page.keyboard.press('e');
  await page.keyboard.press('Enter');
  await expect(item(page, 'Edit', 'Select all')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await expect(menu(page, 'Edit')).toBeVisible();
  await page.keyboard.type('sea');
  await expect(item(page, 'Edit', 'Search the whole APK')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page, 'Edit')).toBeHidden();
  await expect(title(page, 'Edit')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // The pointer: a click opens, hovering another switches, a click outside closes.
  await title(page, 'File').click();
  await expect(menu(page, 'File')).toBeVisible();
  await title(page, 'Go').hover();
  await expect(menu(page, 'Go')).toBeVisible();
  await expect(menu(page, 'File')).toBeHidden();
  await title(page, 'Go').click();
  await expect(menu(page, 'Go')).toBeHidden();
  await title(page, 'View').click();
  await expect(menu(page, 'View')).toBeVisible();
  await page.getByText('Local only').click();
  await expect(menu(page, 'View')).toBeHidden();

  // F6 reaches the bar.
  await editor.focus();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('F6');
    if (await bar(page).locator(':focus').count()) break;
  }
  await expect(bar(page).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Shift+F6');
  await expect(bar(page).locator(':focus')).toHaveCount(0);
});

test('each menu acts on what had the focus, and gives it back', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  // One class just opened: nothing selected, nothing under the caret, nowhere to go back to.
  expect(await disabled(page, '36-menu-project')).toEqual({
    File: [],
    Edit: ['Copy'],
    View: ['Close usages panel'],
    Go: ['Back', 'Forward', 'Definition', 'Find usages'],
    Tabs: ['Next', 'Previous', 'Move left', 'Move right', 'Close others'],
    Help: [],
  });
  await expect(editor).toBeFocused();

  // Copy, with a selection made in the code; the focus stays in it.
  await caretIn(editor, 'greet', 0, 0);
  await editor.press('Home');
  await editor.press('Shift+End');
  await choose(page, 'Edit', 'Copy');
  await expect(editor).toBeFocused();
  await expect.poll(() => clipboard(app)).toContain('greet');

  // The same with the pointer: the action gets what had the focus.
  await title(page, 'Edit').click();
  await item(page, 'Edit', 'Select all').click();
  await expect(menu(page, 'Edit')).toBeHidden();
  await expect(editor).toBeFocused();
  await title(page, 'Edit').click();
  await item(page, 'Edit', 'Copy').click();
  await expect(editor).toBeFocused();
  await expect.poll(() => clipboard(app)).toContain('class Greeter');
  // A second click on the open title closes it and gives the focus back.
  await title(page, 'Tabs').click();
  await title(page, 'Tabs').click();
  await expect(menu(page, 'Tabs')).toBeHidden();
  await expect(editor).toBeFocused();
  await app.evaluate(({ clipboard }) => clipboard.writeText(''));

  // Select all, then Copy from the tree's row: what was selected in the code.
  await choose(page, 'Edit', 'Select all');
  await expect(editor).toBeFocused();
  const row = treeRow(page, id('Greeter'));
  await row.focus();
  await choose(page, 'Edit', 'Copy');
  await expect(row).toBeFocused();
  await expect.poll(() => clipboard(app)).toContain('class Greeter');

  // An item that moves the focus wins over giving it back.
  await choose(page, 'Edit', 'Find in the code');
  const find = codeRegion(page).getByRole('textbox', { name: 'Find' });
  await expect(find).toBeFocused();
  await find.press('Escape');
  await choose(page, 'Go', 'Filter classes and files');
  await expect(page.getByRole('textbox', { name: 'Filter classes and files' })).toBeFocused();
  await page.keyboard.press('Escape');

  await editor.focus();
  await choose(page, 'Go', 'Line…');
  const line = codeRegion(page).locator('.cm-dialog input');
  await expect(line).toBeFocused();
  await line.fill('1');
  await line.press('Enter');
  await expect(caretLine(page)).toHaveText('1');
  await expect(editor).toBeFocused();

  // Definition from the caret, then Back and Forward.
  await choose(page, 'Go', 'Class or symbol…');
  const box = page.getByRole('dialog', { name: 'Go to class or symbol' });
  await expect(box).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(editor).toBeFocused();

  // View: the radio of the view on show, and switching it.
  await openMenu(page, 'View');
  await expect(item(page, 'View', 'Java')).toHaveAttribute('aria-checked', 'true');
  await expect(item(page, 'View', 'Smali')).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await choose(page, 'View', 'Smali');
  const smali = code(page, 'Greeter.smali');
  await expect(smali).toContainText('.class');
  await expect(smali).toBeFocused();
  await choose(page, 'View', 'Java');
  await expect(editor).toBeFocused();

  const width = () => page.evaluate(() => window.innerWidth);
  const before = await width();
  await choose(page, 'View', 'Zoom in');
  await expect.poll(width).toBeLessThan(before);
  await choose(page, 'View', 'Actual size');
  await expect.poll(width).toBe(before);
  await expect(editor).toBeFocused();

  // The headless platform has no full screen: the window keeps what it was asked for.
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    let full = false;
    win.isFullScreen = () => full;
    win.setFullScreen = (value) => {
      full = value;
    };
  });
  const fullScreen = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFullScreen());
  await choose(page, 'View', 'Full screen');
  await expect.poll(fullScreen).toBe(true);
  await openMenu(page, 'View');
  await expect(item(page, 'View', 'Full screen')).toHaveAttribute('aria-checked', 'true');
  await screen(page, '32-menu-view-full-screen');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('F11');
  await expect.poll(fullScreen).toBe(false);

  // Usages from the caret, and closing the panel from the menu.
  await choose(page, 'Go', 'Line…');
  await line.fill('1');
  await line.press('Enter');
  await caretIn(editor, 'greet');
  await choose(page, 'Go', 'Find usages');
  const usages = page.getByRole('region', { name: 'Usages' });
  await expect(usages).toContainText('usages in');
  await choose(page, 'View', 'Close usages panel');
  await expect(usages).toBeHidden();

  // Tabs: keep the preview, a second class, round them, move and close.
  await choose(page, 'Tabs', 'Keep open');
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await expect(tabs(page)).toHaveCount(2);
  await choose(page, 'Tabs', 'Previous');
  await expect(editor).toBeFocused();
  await choose(page, 'Tabs', 'Next');
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await openMenu(page, 'Tabs');
  await expect(item(page, 'Tabs', 'Move right')).toHaveAttribute('aria-disabled', 'true');
  await expect(item(page, 'Tabs', 'Move left')).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await choose(page, 'Tabs', 'Move left');
  await expect(tabs(page).first()).toContainText('MainActivity');
  await choose(page, 'Go', 'Back');
  await expect(editor).toBeFocused();
  await choose(page, 'Go', 'Forward');
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await choose(page, 'Tabs', 'Close others');
  await expect(tabs(page)).toHaveCount(1);
  await choose(page, 'Tabs', 'Close');
  await expect(tabs(page)).toHaveCount(0);

  // With Search in front, the code behind it is out of reach.
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(editor).toBeFocused();
  await choose(page, 'Edit', 'Search the whole APK');
  const field = page.getByRole('textbox', { name: 'Search for' });
  await expect(field).toBeFocused();
  await openMenu(page, 'Edit');
  await expect(item(page, 'Edit', 'Find in the code')).toHaveAttribute('aria-disabled', 'true');
  await expect(item(page, 'Edit', 'Select all')).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();

  // Next area goes on from what had the focus; Help opens the sheet, which gives it back.
  await choose(page, 'Go', 'Next area');
  await expect(field).not.toBeFocused();
  const status = page.getByRole('button', { name: 'Keyboard shortcuts' });
  await status.focus();
  await choose(page, 'Help', 'Keyboard shortcuts');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
});

test('File opens, reopens a recent file and quits; narrow windows keep the bar', async ({
  launch,
}) => {
  const first = await launch();
  await projectOpen(first.page);
  const { app, page } = first;
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();

  await openMenu(page, 'File');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const recent = menu(page, 'Open recent');
  await expect(recent.getByRole('menuitem', { name: /forja-fixtures\.apk/ })).toBeFocused();
  await screen(page, '33-menu-recents');
  // Esc closes the menus, the next one leaves the bar.
  await page.keyboard.press('Escape');
  await expect(recent).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(menu(page, 'File')).toBeHidden();
  await expect(title(page, 'File')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(code(page, 'Greeter.java')).toBeFocused();

  // With the pointer too: over "Open recent" its list opens, and a press stays in the menus.
  await title(page, 'File').click();
  await item(page, 'File', 'Open recent').hover();
  await expect(recent).toBeVisible();
  await recent.getByRole('menuitem', { name: /forja-fixtures\.apk/ }).click();
  await expect(menu(page, 'File')).toBeHidden();
  await projectOpen(page);

  await app.evaluate(({ dialog }) => {
    dialog.showOpenDialog = () => {
      (globalThis as { opened?: boolean }).opened = true;
      return Promise.resolve({ canceled: true, filePaths: [] });
    };
  });
  await choose(page, 'File', 'Open…');
  await expect.poll(() => app.evaluate(() => (globalThis as { opened?: boolean }).opened)).toBe(true);

  // 900 px: the file's name gives way, not the bar.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(900, 600);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(900);
  for (const name of MENUS) {
    await openMenu(page, name);
    await screen(page, `34-menu-900-${name.toLowerCase()}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
  // And at 200 %.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    contents?.setZoomFactor(2);
  });
  await openMenu(page, 'View');
  await expect(item(page, 'View', 'Zoom in')).toHaveAttribute('aria-disabled', 'true');
  // Playwright's screenshot crops a zoomed page: Electron's takes all of it.
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const image = await BrowserWindow.getAllWindows()[0]?.webContents.capturePage();
    return image?.toPNG().toString('base64') ?? '';
  });
  writeFileSync(join(__dirname, 'out', 'screens', '35-menu-200-view.png'), png, 'base64');
  // The bar stays whole; the file's name is what gives way.
  const help = await title(page, 'Help').boundingBox();
  expect(help && help.x + help.width).toBeLessThanOrEqual(450);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(1);
  });

  const closed = app.waitForEvent('close');
  await choose(page, 'File', 'Exit').catch(() => undefined);
  await closed;

  // A new start: the recent file opens from the menu, and Ctrl+Q quits.
  const again = await launch({ open: false, home: first.home });
  await openMenu(again.page, 'File');
  await again.page.keyboard.press('ArrowDown');
  await again.page.keyboard.press('ArrowRight');
  await expect(
    menu(again.page, 'Open recent').getByRole('menuitem', { name: /forja-fixtures\.apk/ }),
  ).toBeFocused();
  await again.page.keyboard.press('Enter');
  await projectOpen(again.page);
  const quit = again.app.waitForEvent('close');
  await again.page.keyboard.press('Control+q').catch(() => undefined);
  await quit;
});
