/** The strings table (S2-11, RF-32), with the keyboard only. */
import type { ElectronApplication, Page } from '@playwright/test';
import {
  caretLine,
  code,
  codeRegion,
  expect,
  openFromFilter,
  projectOpen,
  screen,
  STRINGS_APK,
  tabs,
  test,
  treeRow,
  type Forja,
} from './helpers';

const table = (page: Page) => page.getByRole('region', { name: 'Strings table' });
const rows = (page: Page) => table(page).getByRole('grid').locator('[role=row][data-key]');
/** The row of the string of that exact name. */
const row = (page: Page, name: string) =>
  rows(page).filter({
    has: page.getByRole('gridcell', { name: new RegExp(`^${name.replace(/[[\]]/g, '\\$&')}( |$)`) }),
  });
const focused = (page: Page) => table(page).locator('[role=row][data-key]:focus');
const filter = (page: Page) => table(page).getByRole('textbox', { name: 'Filter strings' });
const count = (page: Page) => table(page).getByRole('status');
const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard: c }) => c.readText());

async function open(launch: (options: { from: string }) => Promise<Forja>): Promise<Forja> {
  const forja = await launch({ from: STRINGS_APK });
  await projectOpen(forja.page);
  await forja.page.keyboard.press('Control+Shift+L');
  await expect(focused(forja.page)).toContainText('app_name');
  return forja;
}

test('the table filters by value, opens the line in the XML, comes back and copies', async ({
  launch,
}) => {
  const { app, page } = await open(launch);
  await expect(tabs(page)).toHaveText(['Strings']);
  await expect(count(page)).toHaveText('310 strings');
  // Virtualized: far fewer rows than strings.
  expect(await rows(page).count()).toBeLessThan(80);
  await screen(page, 's2-11-strings');

  await page.keyboard.press('/');
  await expect(filter(page)).toBeFocused();
  await page.keyboard.type('WORLD');
  await expect(count(page)).toHaveText('1 of 310');
  await expect(rows(page).locator('mark')).toHaveText(['world']);
  await screen(page, 's2-11-strings-filtered');
  await page.keyboard.press('Enter');
  await expect(focused(page)).toContainText('greeting');

  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(app)).toBe('Hello, <b>world</b>');
  await page.keyboard.press('Control+Shift+C');
  await expect.poll(() => clipboard(app)).toBe('greeting');

  await page.keyboard.press('Enter');
  const xml = code(page, 'strings.xml');
  await expect(xml).toBeFocused();
  await expect(xml.locator('.cm-activeLine')).toContainText('name="greeting"');
  await expect(caretLine(page)).toBeVisible();
  // Its bar goes back to the table.
  await expect(codeRegion(page).getByRole('button', { name: 'Show as a table' })).toBeVisible();

  await page.keyboard.press('Alt+ArrowLeft');
  await expect(focused(page)).toContainText('greeting');
  await expect(filter(page)).toHaveValue('WORLD');
  await expect(count(page)).toHaveText('1 of 310');

  // Esc in the filter empties it, then goes back to the rows.
  await page.keyboard.press('Control+f');
  await page.keyboard.press('Escape');
  await expect(filter(page)).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(focused(page)).toContainText('greeting');
});

test('ranges and every string are copied as names and values', async ({ launch }) => {
  const { app, page } = await open(launch);
  await page.keyboard.press('End');
  await expect(focused(page)).toContainText('days[other]');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(app)).toBe('days[one]\t%d day\ndays[other]\t%d days');
  await page.keyboard.press('Home');
  await expect(focused(page)).toContainText('app_name');
  await page.keyboard.press('PageDown');
  await expect(focused(page)).not.toContainText('app_name');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(app)).split('\n').length).toBe(310);
  // With the mouse.
  await page.keyboard.press('Home');
  await row(page, 'greeting').click();
  await row(page, 'hostile').click({ modifiers: ['Shift'] });
  await expect(rows(page).and(page.locator('[data-selected]'))).toHaveCount(3);
  await page.keyboard.press('Control+c');
  await expect
    .poll(async () => (await clipboard(app)).split('\n').map((l) => l.split('\t')[0]))
    .toEqual(['greeting', 'farewell', 'hostile']);
});

test('nothing is copied as "everything" before everything is read', async ({ launch }) => {
  const { app, page } = await launch({ from: STRINGS_APK });
  await projectOpen(page);
  await app.evaluate(async ({ ipcMain, clipboard: c }) => {
    await c.writeText('untouched');
    const handlers = (
      ipcMain as unknown as {
        _invokeHandlers: Map<string, (event: unknown, ...args: unknown[]) => unknown>;
      }
    )._invokeHandlers;
    const real = handlers.get('table:strings');
    if (!real) throw new Error('No handler for table:strings');
    // Two slices, the second one slow.
    handlers.set('table:strings', async (event, request, locale, from) => {
      const all = (await real(event, request, locale, 0)) as { strings: unknown[] };
      if (from !== 0) await new Promise((r) => setTimeout(r, 1500));
      return { ...all, strings: from === 0 ? all.strings.slice(0, 5) : all.strings.slice(5) };
    });
  });
  await page.keyboard.press('Control+Shift+L');
  await expect(focused(page)).toContainText('app_name');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const early = table(page).getByRole('alert');
  await expect(early).toContainText('Nothing copied yet');
  expect(await clipboard(app)).toBe('untouched');
  await expect(count(page)).toHaveText('310 strings');
  await expect(early).toHaveCount(0);
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(app)).split('\n').length).toBe(310);
});

test('another language is shown beside the default value', async ({ launch }) => {
  const { page } = await open(launch);
  const language = table(page).getByRole('combobox', { name: 'Language' });
  await language.focus();
  await expect(language.locator('option')).toHaveText(['Default (310)', 'es (2)', 'pt-rBR (1)']);
  await page.keyboard.press('ArrowDown');
  await expect(language).toHaveValue('es');
  await expect(count(page)).toHaveText('2 strings');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('mundo');
  await page.keyboard.press('Enter');
  await expect(focused(page)).toContainText('Hola, mundo');
  const detail = table(page).getByRole('region', { name: 'Selected string' });
  await expect(detail).toContainText('Default value');
  await expect(detail).toContainText('Hello, <b>world</b>');
});

test('a hostile value is drawn as text, and its hidden characters are marked', async ({
  launch,
}) => {
  const { page } = await open(launch);
  await page.keyboard.press('/');
  await page.keyboard.type('hostile');
  await expect(row(page, 'hostile')).toContainText('<img src=x onerror=');
  await expect(table(page).locator('img')).toHaveCount(0);
  await screen(page, 's2-11-strings-hostile');
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  await filter(page).fill('reversed');
  await expect(row(page, 'reversed')).toContainText('U+202E');
});

test('the usages of a string are found, and the table is closed like a tab', async ({ launch }) => {
  const { page } = await open(launch);
  // Read through R$string by a name an obfuscator left: the id tells which.
  await page.keyboard.press('ArrowDown');
  await expect(focused(page)).toContainText('greeting');
  await page.keyboard.press('Shift+F12');
  const usages = page.getByRole('region', { name: 'Usages' });
  await expect(usages).toContainText('Screen');
  await expect(table(page)).toBeVisible();
  await page.keyboard.press('Shift+Escape');
  await expect(usages).toBeHidden();
  await expect(focused(page)).toContainText('greeting');
  await page.keyboard.press('Control+w');
  await expect(table(page)).toBeHidden();
});

test('a values file offers the table of its language', async ({ launch }) => {
  const { page } = await launch({ from: STRINGS_APK });
  await projectOpen(page);
  await openFromFilter(page, 'strings.xml', 'res:res/values-es/strings.xml');
  await expect(code(page, 'strings.xml')).toContainText('Hola');
  await code(page, 'strings.xml').press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Show as a table' }).press('Enter');
  await expect(table(page).getByRole('combobox', { name: 'Language' })).toHaveValue('es');
  await expect(focused(page)).toContainText('greeting');
  // The key opens the one there is.
  await treeRow(page, 'res:res/values-es/strings.xml').press('Enter');
  await page.keyboard.press('Control+Shift+L');
  await expect(tabs(page)).toHaveCount(2);
  await expect(focused(page)).toContainText('greeting');
});

test('an APK with resources and no table says there are no strings', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+L');
  await expect(table(page)).toContainText('This APK has no strings in this language.');
  await expect(count(page)).toHaveText('0 strings');
  await expect(table(page)).toBeFocused();
});

test('the menu of a row copies its R reference', async ({ launch }) => {
  const { app, page } = await open(launch);
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('menu', { name: 'String actions' });
  await menu.getByRole('menuitem', { name: 'Copy R reference of app_name' }).press('Enter');
  await expect.poll(() => clipboard(app)).toBe('R.string.app_name');
  await expect(focused(page)).toContainText('app_name');
});
