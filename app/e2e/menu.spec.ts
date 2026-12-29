// The classic menu bar (S2-23): every menu with the keyboard, an action of each, what is disabled
// and where the focus ends up.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretIn,
  caretLine,
  code,
  codeRegion,
  engineOf,
  expect,
  filterField,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  treeRow,
} from './helpers';

type Handler = (...args: unknown[]) => unknown;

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

/** The bar gives the focus back, and acts, a few frames after a menu closes: no person is faster. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await new Promise((next) => requestAnimationFrame(next));
  });

async function escape(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await settled(page);
}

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
  await settled(page);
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
  await escape(page);
  await expect(title(page, 'File')).toBeFocused();
  await escape(page);
  return found;
}

const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.readText());

test('without a project the menus list everything and disable what cannot be done', async ({
  launch,
}) => {
  const { page } = await launch({ open: false });
  expect(await disabled(page, '30-menu-empty')).toEqual({
    File: [
      'Save project',
      'Save project as…',
      'Import from jadx-gui…',
      'Export the trace…',
      'Export the image…',
    ],
    Edit: [
      'Copy',
      'Copy as Frida hook',
      'Add Frida hook to script…',
      'Select all',
      'Rename…',
      'Add a note…',
      'Add bookmark',
      'Undo the last change',
      'Redo the change',
      'Find in the code',
      'Find next',
      'Find previous',
      'Search the whole APK',
    ],
    View: ['Java', 'Smali', 'Strings table', 'APK summary', 'Frida', 'Notes panel', 'Bookmarks panel', 'Close usages panel'],
    Go: [
      'Back',
      'Forward',
      'Previous bookmark',
      'Next bookmark',
      'Class or symbol…',
      'Line…',
      'Definition',
      'Find usages',
      'Trace this value',
      'Show flow graph',
      'Show calls in the class',
      'Show call graph',
      'Filter classes and files',
    ],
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
  await escape(page);
  await page.keyboard.press('Space');
  await expect(menu(page, 'Edit')).toBeVisible();
  await page.keyboard.type('sea');
  await expect(item(page, 'Edit', 'Search the whole APK')).toBeFocused();
  await escape(page);
  await expect(menu(page, 'Edit')).toBeHidden();
  await expect(title(page, 'Edit')).toBeFocused();
  await escape(page);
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

test('a menu opened right after another was closed stays open', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await title(page, 'Go').click();
  await expect(menu(page, 'Go')).toBeVisible();
  // A busy machine: what closing leaves for the next frames comes after the second click.
  await page.evaluate(() => {
    const own = window.requestAnimationFrame.bind(window);
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (later) => held.push(later);
    Object.assign(window, {
      goOn: () => {
        window.requestAnimationFrame = own;
        for (const later of held) own(later);
      },
    });
  });
  await title(page, 'Go').click();
  await expect(menu(page, 'Go')).toBeHidden();
  await title(page, 'View').click();
  await expect(menu(page, 'View')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { goOn: () => void }).goOn();
  });
  await settled(page);
  await expect(menu(page, 'View')).toBeVisible();
  // And what had the focus gets it back in the end.
  await escape(page);
  await escape(page);
  await expect(code(page, 'Greeter.java')).toBeFocused();
});

test('each menu acts on what had the focus, and gives it back', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  // One class just opened: nothing selected, nothing under the caret, nowhere to go back to. Its
  // calls can be shown: they need no name under the caret.
  expect(await disabled(page, '36-menu-project')).toEqual({
    File: ['Export the trace…', 'Export the image…'],
    Edit: ['Copy', 'Copy as Frida hook', 'Add Frida hook to script…', 'Undo the last change', 'Redo the change'],
    View: ['Close usages panel'],
    Go: [
      'Back',
      'Forward',
      'Previous bookmark',
      'Next bookmark',
      'Definition',
      'Find usages',
      'Trace this value',
      'Show flow graph',
    ],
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
  await escape(page);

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
  await escape(page);
  await expect(box).toBeHidden();
  await expect(editor).toBeFocused();

  // View: the radio of the view on show, and switching it.
  await openMenu(page, 'View');
  await expect(item(page, 'View', 'Java')).toHaveAttribute('aria-checked', 'true');
  await expect(item(page, 'View', 'Smali')).toHaveAttribute('aria-checked', 'false');
  await escape(page);
  await escape(page);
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
  await escape(page);
  await escape(page);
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
  await escape(page);
  await escape(page);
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
  // Select all is the field's.
  await expect(item(page, 'Edit', 'Select all')).not.toHaveAttribute('aria-disabled', 'true');
  await escape(page);
  await escape(page);
  await expect(field).toBeFocused();

  // Next area goes on from what had the focus; Help opens the sheet, which gives it back.
  await choose(page, 'Go', 'Next area');
  await expect(field).not.toBeFocused();
  const status = page.getByRole('button', { name: 'Keyboard shortcuts' });
  await status.focus();
  await choose(page, 'Help', 'Keyboard shortcuts');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await escape(page);
  await expect(status).toBeFocused();
});

test('a menu opened while the last one gives the focus back stays open', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  // Frames that come when told to, for a click between any two of them.
  await page.evaluate(() => {
    const waiting = new Map<number, FrameRequestCallback>();
    let count = 0;
    window.requestAnimationFrame = (f) => {
      waiting.set(++count, f);
      return count;
    };
    window.cancelAnimationFrame = (n) => {
      waiting.delete(n);
    };
    (window as unknown as { frames: (n: number) => void }).frames = (n) => {
      for (let i = 0; i < n; i++) {
        const now = [...waiting.values()];
        waiting.clear();
        for (const f of now) f(performance.now());
      }
    };
  });
  const frames = (n: number) =>
    page.evaluate((k) => {
      (window as unknown as { frames: (n: number) => void }).frames(k);
    }, n);
  for (let between = 0; between < 5; between++) {
    await title(page, 'Go').click();
    await frames(8);
    await expect(menu(page, 'Go')).toBeVisible();
    await title(page, 'Go').click();
    await frames(between);
    await title(page, 'View').click();
    await frames(8);
    await expect(menu(page, 'View'), `${String(between)} frames after`).toBeVisible();
    await expect(menu(page, 'Go')).toBeHidden();
    await title(page, 'View').click();
    await frames(8);
    await expect(menu(page, 'View')).toBeHidden();
    await expect(code(page, 'Greeter.java')).toBeFocused();
  }
});

test('the menu bar gone to right as the shortcuts sheet closes', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  // Frames that take their time, as in a busy window.
  await page.evaluate(() => {
    const real = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) =>
      real(() =>
        window.setTimeout(() => {
          f(performance.now());
        }, 300),
      );
  });
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const closeSheet = async () => {
    await page.keyboard.press('F1');
    await expect(sheet).toBeVisible();
    // The focus is in its filter, and nothing of its opening is still to come.
    await expect(sheet.getByRole('textbox')).toBeFocused();
    await page.waitForTimeout(700);
    await page.keyboard.press('Escape');
  };

  // On a title: it stays there, and Esc goes back to the code.
  await closeSheet();
  await page.keyboard.press('F10');
  await page.waitForTimeout(1_000);
  await expect(title(page, 'File')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // In an open menu: it stays open.
  await closeSheet();
  await page.keyboard.press('F10');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1_000);
  await expect(menu(page, 'File')).toBeVisible();
  await escape(page);
  await escape(page);
  await expect(editor).toBeFocused();

  // In and out at once: the code has the focus, not nothing.
  await closeSheet();
  await page.keyboard.press('F10');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1_500);
  await expect(editor).toBeFocused();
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
  await escape(page);
  await expect(recent).toBeHidden();
  await escape(page);
  await expect(menu(page, 'File')).toBeHidden();
  await expect(title(page, 'File')).toBeFocused();
  await escape(page);
  await expect(code(page, 'Greeter.java')).toBeFocused();

  // With the pointer too: over "Open recent" its list opens, and a press stays in the menus.
  await filterField(page).evaluate((field) => {
    field.setAttribute('data-before-reopening', '');
  });
  await title(page, 'File').click();
  await item(page, 'File', 'Open recent').hover();
  await expect(recent).toBeVisible();
  await recent.getByRole('menuitem', { name: /forja-fixtures\.apk/ }).click();
  await expect(menu(page, 'File')).toBeHidden();
  // Open again, and not still the one before: its screen is a new one, with the filter it had
  // brought back (S3-03).
  await expect(page.locator('[data-before-reopening]')).toHaveCount(0);
  await expect(filterField(page)).toHaveValue('Greeter');
  await projectOpen(page);
  await expect(code(page, 'Greeter.java')).toBeVisible();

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
    await escape(page);
    await escape(page);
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
  await escape(page);
  await escape(page);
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

test('the Esc that closes a menu or leaves the bar does nothing else, held too', async ({
  launch,
}) => {
  const { app, page, apk } = await launch({ open: false });
  await expect(page.getByText(/Engine .* · Java/)).toBeVisible();
  // Counts what reaches the main process: Esc on the opening screen asks to cancel.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const real = handlers.get('project:cancel-open');
    (globalThis as { cancels?: number }).cancels = 0;
    handlers.set('project:cancel-open', (...args) => {
      const counter = globalThis as { cancels?: number };
      counter.cancels = (counter.cancels ?? 0) + 1;
      return real?.(...args);
    });
  });
  // A round trip first: whatever the key sent before it has arrived.
  const cancels = async () => {
    await page.evaluate(() =>
      (window as unknown as { forja: { project: { state(): unknown } } }).forja.project.state(),
    );
    return app.evaluate(() => (globalThis as { cancels?: number }).cancels);
  };

  // A stopped engine never answers: the opening stays for as long as the test wants.
  const engine = await engineOf(app);
  process.kill(engine, 'SIGSTOP');
  try {
    await answerOpenDialog(app, apk);
    await page.keyboard.press('Control+o');
    const cancel = page.getByRole('button', { name: /^Cancel/ });
    await expect(cancel).toBeFocused();

    await page.keyboard.press('F10');
    await expect(title(page, 'File')).toBeFocused();
    await escape(page);
    await expect(cancel).toBeFocused();
    expect.soft(await cancels(), 'Esc leaving the bar').toBe(0);

    await openMenu(page, 'View');
    await escape(page);
    await expect(menu(page, 'View')).toBeHidden();
    await expect(title(page, 'View')).toBeFocused();
    await escape(page);
    await expect(cancel).toBeFocused();
    expect.soft(await cancels(), 'Esc closing a menu, then leaving').toBe(0);

    // A menu with every row disabled has the focus on itself.
    await openMenu(page, 'Tabs');
    await escape(page);
    await expect(menu(page, 'Tabs')).toBeHidden();
    await expect(title(page, 'Tabs')).toBeFocused();
    await escape(page);
    await expect(cancel).toBeFocused();
    expect.soft(await cancels(), 'Esc closing a menu with nothing enabled').toBe(0);

    // With the pointer: the focus is on the title, or in the menu.
    await title(page, 'File').click();
    await escape(page);
    await expect(menu(page, 'File')).toBeHidden();
    await escape(page);
    await expect(cancel).toBeFocused();
    expect.soft(await cancels(), 'Esc after a click').toBe(0);

    // Held: the second keydown is a repeat.
    await page.keyboard.press('F10');
    await page.keyboard.down('Escape');
    await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    await expect(cancel).toBeFocused();
    expect.soft(await cancels(), 'a held Esc').toBe(0);

    // Out of the bar, Esc cancels as ever.
    await escape(page);
    await expect.poll(cancels).toBeGreaterThan(0);
  } finally {
    // Gone already if a cancel restarted it.
    if (existsSync(`/proc/${String(engine)}`)) process.kill(engine, 'SIGCONT');
  }
  await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
});

/** A few frames on: what the bar does once its menu has gone has run. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        let left = 6;
        const next = () => {
          if (--left > 0) requestAnimationFrame(next);
          else done();
        };
        next();
      }),
  );

/** The part of a field's text that is selected. */
const selection = (field: Locator) =>
  field.evaluate((el: HTMLInputElement) =>
    el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0),
  );

test('Copy and Select all act on the text field that had the focus', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  const inField = async (field: Locator, text: string) => {
    await app.evaluate(({ clipboard }) => clipboard.writeText(''));
    // A caret and no selection: nothing to copy, whatever the code has selected.
    await field.press('End');
    await openMenu(page, 'Edit');
    await expect.soft(item(page, 'Edit', 'Copy')).toHaveAttribute('aria-disabled', 'true');
    await expect.soft(item(page, 'Edit', 'Select all')).not.toHaveAttribute('aria-disabled', 'true');
    await escape(page);
    await escape(page);
    await expect(field).toBeFocused();

    await field.press('Home');
    for (let i = 0; i < 3; i++) await field.press('Shift+ArrowRight');
    await choose(page, 'Edit', 'Copy');
    await expect(field).toBeFocused();
    await expect.soft.poll(() => clipboard(app)).toBe(text.slice(0, 3));
    expect.soft(await selection(field)).toBe(text.slice(0, 3));

    await choose(page, 'Edit', 'Select all');
    await expect.soft(field).toBeFocused();
    await expect.soft.poll(() => selection(field)).toBe(text);
    // The same with the pointer.
    await title(page, 'Edit').click();
    await item(page, 'Edit', 'Copy').click();
    await expect.soft(field).toBeFocused();
    await expect.soft.poll(() => clipboard(app)).toBe(text);
  };

  await editor.press('Control+f');
  const find = codeRegion(page).getByRole('textbox', { name: 'Find' });
  await find.fill('count');
  await inField(find, 'count');
  // Leaving the bar with Esc is not an Esc for the find bar.
  await page.keyboard.press('F10');
  await escape(page);
  await expect(find).toBeFocused();

  const filter = page.getByRole('textbox', { name: 'Filter classes and files' });
  await filter.fill('Greet');
  await inField(filter, 'Greet');

  await page.keyboard.press('Control+Shift+F');
  const search = page.getByRole('textbox', { name: 'Search for' });
  await search.fill('greet');
  await inField(search, 'greet');
});

test('Line… ends in the go-to-line box, open already or not', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  const line = codeRegion(page).locator('.cm-dialog input');
  const inBox = async (how: string) => {
    // The action runs frames after the menu goes: judged once it has.
    await frames(page);
    await expect.soft(line, how).toBeFocused({ timeout: 2000 });
    await expect.soft.poll(() => selection(line), { message: how, timeout: 2000 }).toBe('12');
  };
  /** Typed into the box, the caret left after it: nothing selected. */
  const type = async () => {
    await line.fill('12');
    await line.press('End');
  };

  await editor.press('Control+Alt+g');
  await expect(line).toBeFocused();
  await type();
  await choose(page, 'Go', 'Line…');
  await inBox('the menu, from the box');

  await type();
  await editor.focus();
  await choose(page, 'Go', 'Line…');
  await inBox('the menu, from the code');

  // The text still selected from before: selecting it again brings no focus by itself.
  await choose(page, 'Go', 'Line…');
  await inBox('the menu, from the box, its text selected');
  await editor.focus();
  await choose(page, 'Go', 'Line…');
  await inBox('the menu, from the code, its text selected');
  await editor.focus();
  await page.keyboard.press('Control+Alt+g');
  await inBox('Ctrl+Alt+G, from the code, its text selected');

  await type();
  await editor.focus();
  await page.keyboard.press('Control+Alt+g');
  await inBox('Ctrl+Alt+G, from the code');

  const click = async () => {
    await title(page, 'Go').click();
    await item(page, 'Go', 'Line…').click();
  };
  await click();
  await inBox('the menu clicked, from the box, its text selected');
  await editor.focus();
  await click();
  await inBox('the menu clicked, from the code, its text selected');

  await type();
  await page.keyboard.press('Control+Alt+g');
  await inBox('Ctrl+Alt+G, from the box');
});

test('an action of the menu does not take the focus from a field that has it meanwhile', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await openMenu(page, 'Tabs');
  // In the same frame: the item is chosen, and the filter takes the focus.
  await item(page, 'Tabs', 'Keep open').evaluate((el) => {
    (el as HTMLElement).click();
    document.querySelector<HTMLElement>('aside input')?.focus();
  });
  await expect(menu(page, 'Tabs')).toBeHidden();
  await settled(page);
  await expect(page.locator('aside input')).toBeFocused();
});
