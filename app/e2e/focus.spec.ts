// The focus always has somewhere useful to go, and a screen reader is told the ends of what is
// under way (#198). With the keyboard only.
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  CALLS_APK,
  caretIn,
  code,
  expect,
  filterField,
  id,
  JS_APK,
  openFromFilter,
  projectOpen,
  STRINGS_APK,
  tabs,
  test,
  tree,
  treeRow,
} from './helpers';

const focusedRow = (page: Page) => tree(page).locator('[role=row]:focus');

interface Handlers {
  readonly _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
}

/** The answers of `channel` never come. */
async function silence(app: ElectronApplication, channel: string): Promise<void> {
  await app.evaluate(({ ipcMain }, name) => {
    const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
    if (!handlers.has(name)) throw new Error(`No handler for ${name}`);
    handlers.set(name, () => new Promise(() => undefined));
  }, channel);
}

test('with no tab the focus goes to the tree: on opening, closing the last tab and a panel', async ({
  launch,
}) => {
  const { app, page, apk } = await launch({ open: false });
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(focusedRow(page)).toBeVisible();
  // Nobody chose a row.
  await expect(tree(page).locator('[aria-selected=true]')).toHaveCount(0);

  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await page.keyboard.press('Control+w');
  await expect(tabs(page)).toHaveCount(0);
  await expect(focusedRow(page)).toBeVisible();

  // With its class in a package folded since: the tree opens down to it.
  await filterField(page).fill('');
  await page.keyboard.press('Control+n');
  await page.keyboard.type('Greeter');
  await expect(page.getByRole('option').first()).toContainText('Greeter');
  await page.keyboard.press('Enter');
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await treeRow(page, 'pkg:com.forja.demo').press('ArrowLeft');
  await expect(treeRow(page, id('Greeter'))).toHaveCount(0);
  await code(page, 'Greeter.java').focus();
  await page.keyboard.press('Control+w');
  await expect(treeRow(page, id('Greeter'))).toBeFocused();

  await page.keyboard.press('Control+Shift+B');
  const panel = page.getByRole('region', { name: 'Bookmarks' });
  await expect(panel).toBeVisible();
  await expect.poll(() => panel.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Shift+Escape');
  await expect(panel).toBeHidden();
  await expect(focusedRow(page)).toBeVisible();
});

test('Stop in the usages leaves the focus in the panel', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const greeter = code(page, 'Greeter.java');
  await caretIn(greeter, 'greet');
  await silence(app, 'code:usages-in');
  await greeter.press('Shift+F12');
  const panel = page.getByRole('region', { name: 'Usages' });
  await panel.getByRole('button', { name: 'Stop' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await expect(panel).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(greeter).toBeFocused();
});

test('a search for usages is announced at its ends, not class by class', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const greeter = code(page, 'Greeter.java');
  await caretIn(greeter, 'greet');
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-area=usages] [role=status]')) {
        const text = el.textContent;
        if (text !== said.at(-1)) said.push(text);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await greeter.press('Shift+F12');
  const panel = page.getByRole('region', { name: 'Usages' });
  await expect(panel.getByRole('status')).toHaveText('4 usages in 3 classes');
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said.filter((text) => / of \d/.test(text))).toEqual([]);
  expect(said.at(-1)).toBe('4 usages in 3 classes');
});

test('Try again in the strings table leaves the focus in it', async ({ launch }) => {
  const { app, page } = await launch({ from: STRINGS_APK });
  await projectOpen(page);
  /** The next answer is a failure. */
  const fail = () =>
    app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
      const real = handlers.get('table:strings');
      if (!real) throw new Error('No handler for table:strings');
      handlers.set('table:strings', () => {
        handlers.set('table:strings', real);
        return Promise.reject(new Error('Injected failure'));
      });
    });
  await fail();
  await page.keyboard.press('Control+Shift+L');
  const table = page.getByRole('region', { name: 'Strings table' });
  const again = table.getByRole('button', { name: 'Try again' });
  const row = table.locator('[role=row][data-key]:focus');
  await again.press('Enter');
  await expect(row).toContainText('app_name');

  // Also once there were rows: another language fails.
  await fail();
  await table.getByRole('combobox', { name: 'Language' }).selectOption({ index: 1 });
  await again.press('Enter');
  await expect(row).toBeVisible();
});

test('dismissing a notice gives the focus back to where it was', async ({ launch }) => {
  const { page } = await launch({ from: JS_APK });
  await projectOpen(page);
  await expect(focusedRow(page)).toHaveCount(1);
  const from = await focusedRow(page).getAttribute('data-key');
  await page
    .getByRole('status')
    .filter({ hasText: 'React Native app' })
    .getByRole('button', { name: 'Dismiss' })
    .press('Enter');
  await expect(focusedRow(page)).toHaveAttribute('data-key', from ?? '');
  // And it goes on from there.
  await page.keyboard.press('ArrowDown');
  await expect(focusedRow(page)).not.toHaveAttribute('data-key', from ?? '');
});

test('the last Undo and Redo of a call graph leave the focus in it', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Vault', 'Lcom/forja/calls/Vault;');
  const editor = code(page, 'Vault.java');
  await caretIn(editor, 'open');
  await editor.press('Control+Shift+G');
  const pane = page.getByRole('region', { name: 'Call graph' });
  const inGraph = pane.locator('[data-box]:focus');
  await expect(inGraph).toBeVisible();
  await page.keyboard.press('[');
  for (const name of ['Undo', 'Redo']) {
    const button = pane.getByRole('button', { name });
    await expect(button).toBeEnabled();
    await button.press('Enter');
    await expect(button).toBeDisabled();
    await expect(inGraph).toBeVisible();
  }
});

test('the filter says when nothing matches', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await filterField(page).fill('nothinglikethis');
  await expect(page.locator('[data-area=tree] [aria-live=polite]')).toHaveText(
    'No class or file name contains “nothinglikethis”.',
  );
});

test('Page Down and Page Up go by pages in the command palette (#168)', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('textbox')).toBeFocused();
  const chosen = () =>
    palette
      .getByRole('option')
      .evaluateAll((all) => all.findIndex((el) => el.hasAttribute('data-focused')));
  const count = await palette.getByRole('option').count();
  await page.keyboard.press('ArrowDown');
  const first = await chosen();
  await page.keyboard.press('PageDown');
  await expect.poll(chosen).toBeGreaterThan(first + 2);
  const second = await chosen();
  expect(second).toBeLessThan(count - 5);
  await expect(palette.locator('[role=option][data-focused]')).toBeInViewport();
  await expect(palette.getByRole('textbox')).toBeFocused();
  // ← takes the mark off in the field, and the page goes on from the same row.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('PageDown');
  await expect.poll(chosen).toBeGreaterThan(second);
  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  await expect.poll(chosen).toBe(first);
});
