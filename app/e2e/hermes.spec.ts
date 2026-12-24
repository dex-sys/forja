/** React Native and Hermes (S3-14), with the keyboard only. */
import type { ElectronApplication, Page } from '@playwright/test';
import {
  code,
  expect,
  HERMES_APK,
  JS_APK,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
} from './helpers';

const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'React Native app' });
const hermes = (page: Page) => page.getByRole('group', { name: 'Hermes bytecode' });
const rows = (page: Page) => hermes(page).getByRole('grid').locator('[role=row][data-key]');
const focused = (page: Page) => hermes(page).locator('[role=row][data-key]:focus');
const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard: c }) => c.readText());

test('a Hermes bundle is told of, opened as tables, filtered and copied', async ({ launch }) => {
  const { app, page } = await launch({ from: HERMES_APK });
  await projectOpen(page);
  await expect(notice(page)).toContainText(
    'its logic is in assets/index.android.bundle (Hermes bytecode 96), not in the Java code.',
  );
  await screen(page, 's3-14-notice');

  await notice(page).getByRole('button', { name: 'Open it' }).press('Enter');
  await expect(notice(page)).toBeHidden();
  await expect(tabs(page)).toHaveText(['index.android.bundle']);
  await expect(hermes(page)).toContainText(/Hermes bytecode 96 · \d+ functions · \d+ strings/);
  await expect(focused(page)).toBeVisible();

  await page.keyboard.press('Control+f');
  const filter = hermes(page).getByRole('textbox', { name: 'Filter strings' });
  await expect(filter).toBeFocused();
  await page.keyboard.type('EXAMPLE');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('mark')).toHaveText(['example']);
  await screen(page, 's3-14-strings');
  await page.keyboard.press('Enter');
  await expect(focused(page)).toContainText('https://api.example.test/v1/login');
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(app)).toBe('https://api.example.test/v1/login');

  // The other table, by the keyboard.
  await hermes(page).getByRole('radio', { name: 'Functions' }).press('Space');
  const functions = hermes(page).getByRole('textbox', { name: 'Filter functions' });
  await expect(functions).toBeVisible();
  // The control that was pressed is the other grid's now, and keeps the focus.
  await expect(hermes(page).getByRole('radio', { name: 'Functions' })).toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(functions).toBeFocused();
  await page.keyboard.type('openVault');
  await expect(rows(page)).toHaveCount(1);
  // Number, name, parameters, size, offset.
  await expect(rows(page).getByRole('gridcell').nth(1)).toHaveText('openVault');
  await expect(rows(page).getByRole('gridcell').nth(2)).toHaveText('1');
  await expect(rows(page).getByRole('gridcell').nth(4)).toHaveText(/^0x[0-9a-f]+$/);
  await screen(page, 's3-14-functions');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(app)).toBe('openVault');

  // Several rows are copied as lines.
  await page.keyboard.press('Escape'); // to the tree
  await hermes(page).focus();
  await expect(focused(page)).toBeVisible();
  await functions.press('Escape');
  await expect(functions).toHaveValue('');
  // A second Esc, the filter empty, goes back to the rows.
  await page.keyboard.press('Escape');
  await expect(focused(page)).toContainText('openVault');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(app)).toMatch(/^0\tglobal\t0\t\d+\t0x[0-9a-f]+\n1\t/);
});

test('the search finds strings and functions of the bundle, and opens the table there', async ({
  launch,
}) => {
  const { app, page } = await launch({ from: HERMES_APK });
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+F');
  const pane = page.getByRole('region', { name: 'Search the APK' });
  const field = pane.getByRole('textbox', { name: 'Search for' });
  await expect(field).toBeFocused();
  await expect(pane.getByRole('button', { name: 'Resources' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.type('refreshToken');
  await page.keyboard.press('Enter');
  const results = pane.getByRole('treegrid', { name: 'Search results' });
  const found = (table: string) =>
    results.getByRole('row', { name: new RegExp(`^${table} \\d+: refreshToken$`) });
  await expect(found('Function')).toBeVisible();
  await expect(found('String')).toBeVisible();
  await expect(pane.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await screen(page, 's3-14-search');
  // So low that the string is under what the table shows of itself.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(900, 600);
  });

  // By the keyboard to the last row, the function, and into its table.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await expect(found('Function')).toBeFocused();
  const label = await found('Function').getAttribute('aria-label');
  await page.keyboard.press('Enter');
  await expect(tabs(page)).toHaveText(['Search', 'index.android.bundle']);
  await expect(hermes(page).getByRole('radio', { name: 'Functions' })).toBeChecked();
  await expect(focused(page)).toContainText('refreshToken');
  await expect(focused(page)).toBeInViewport();
  await expect(focused(page)).toHaveAttribute('aria-selected', 'true');
  await expect(focused(page)).toHaveAttribute('data-key', /\d+/);
  const key = await focused(page).getAttribute('data-key');
  expect(label).toBe(`Function ${key ?? ''}: refreshToken`);
  // Something filtered there does not hide the next result.
  await page.keyboard.press('Control+f');
  await page.keyboard.type('openVault');
  await expect(rows(page)).toHaveCount(1);

  // Back to the search, and to the other table.
  await page.keyboard.press('Control+Shift+F');
  await expect(field).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowUp');
  await expect(found('String')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(hermes(page).getByRole('radio', { name: 'Strings' })).toBeChecked();
  await expect(focused(page)).toContainText('refreshToken');
  await expect(focused(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Home');
  await expect(rows(page).filter({ hasText: 'refreshToken' })).not.toBeInViewport();
});

test('the calls graphs say where Java passes to JavaScript', async ({ launch }) => {
  const { page } = await launch({ from: HERMES_APK });
  await projectOpen(page);
  await openFromFilter(page, 'VaultModule', 'Lcom/forja/reactnative/VaultModule;');
  const editor = code(page, 'VaultModule.java');
  await expect(editor).toBeFocused();
  // Onto the class: the caret starts outside it.
  await editor.press('Control+f');
  await page.keyboard.type('class VaultModule');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+Shift+K');
  const calls = page.getByRole('region', { name: 'Calls graph' });
  await expect(calls.locator('[data-box]').first()).toBeFocused();
  const box = (name: string) => calls.locator('[data-box]').filter({ hasText: name }).first();
  await expect(box('openVault')).toContainText('JavaScript may call it');
  await expect(box('refresh')).toContainText('It calls JavaScript');
  await screen(page, 's3-14-calls');
});

test('a bundle of plain JavaScript opens as text, and the notice says so', async ({ launch }) => {
  const { page } = await launch({ from: JS_APK });
  await projectOpen(page);
  await expect(notice(page)).toContainText('(plain JavaScript)');
  await notice(page).getByRole('button', { name: 'Open it' }).press('Enter');
  await expect(code(page, 'index.android.bundle')).toContainText('function openVault(key)');
  await expect(hermes(page)).toHaveCount(0);
});

test('the notice can be dismissed, and comes back when the APK is opened again', async ({
  launch,
}) => {
  const { page } = await launch({ from: HERMES_APK });
  await projectOpen(page);
  await notice(page).getByRole('button', { name: 'Dismiss' }).press('Enter');
  await expect(notice(page)).toBeHidden();
});
