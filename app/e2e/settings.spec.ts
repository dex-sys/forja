// Settings (S3-07): Ctrl+, on every screen, the text of the code at once and after a restart, the
// engine's memory for the next APK, and a broken file.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretLine,
  code,
  engineOf,
  expect,
  id,
  openFromFilter,
  OPTIONS_APK,
  projectOpen,
  screen,
  tabs,
  test,
  treeRow,
} from './helpers';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
const size = (page: Page) => dialog(page).getByRole('textbox', { name: 'Font size (px)' });
const profile = (app: ElectronApplication) => app.evaluate(({ app: main }) => main.getPath('userData'));

/** The `-Xmx` of the engine that is running, from its command line; nothing while there is none. */
async function heapOf(app: ElectronApplication): Promise<string | undefined> {
  const pid = await engineOf(app).catch(() => null);
  if (pid === null) return undefined;
  const args = readFileSync(`/proc/${String(pid)}/cmdline`, 'utf8').split('\0');
  return args.find((a) => a.startsWith('-Xmx'));
}

test('the text of the code changes at once, clicks land on their line, and it is kept', async ({
  launch,
}) => {
  const { app, page, home } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  const editor = code(page, 'MainActivity.java');
  await expect(editor).toBeFocused();
  const row = treeRow(page, id('MainActivity'));
  const rowHeight = (await row.boundingBox())?.height;
  const line = editor.locator('.cm-line').first();
  expect((await line.boundingBox())?.height).toBe(22);

  await page.keyboard.press('Control+,');
  await expect(size(page)).toBeFocused();
  await expect(size(page)).toHaveValue('14');
  await screen(page, 's3-07-settings');
  // All by keyboard: the arrows change the number, Tab goes on to the spacing and the switch.
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  await expect(size(page)).toHaveValue('20');
  await expect.poll(async () => (await line.boundingBox())?.height).toBe(31);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const ligatures = dialog(page).getByRole('switch', { name: 'Ligatures' });
  await expect(ligatures).toBeFocused();
  await page.keyboard.press('Space');
  await expect(ligatures).toBeChecked();
  await screen(page, 's3-07-settings-20');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(editor).toBeFocused();
  // One typed counts without Enter too, and 20 again.
  for (const [typed, height] of [['11', 17], ['20', 31]] as const) {
    await page.keyboard.press('Control+,');
    await size(page).fill(typed);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect.poll(async () => (await line.boundingBox())?.height).toBe(height);
  }
  await expect(editor).toBeFocused();

  // A click in the middle of the tenth line drawn puts the caret there.
  const tenth = editor.locator('.cm-line').nth(9);
  const box = await tenth.boundingBox();
  if (!box) throw new Error('No tenth line');
  await page.mouse.click(box.x + 4, box.y + box.height / 2);
  await expect(caretLine(page)).toHaveText('10');
  expect((await row.boundingBox())?.height).toBe(rowHeight);
  await screen(page, 's3-07-code-20');
  await app.close();

  const again = await launch({ home });
  await projectOpen(again.page);
  await openFromFilter(again.page, 'MainActivity', id('MainActivity'));
  const first = code(again.page, 'MainActivity.java').locator('.cm-line').first();
  expect((await first.boundingBox())?.height).toBe(31);
  await again.page.keyboard.press('Control+,');
  await expect(size(again.page)).toHaveValue('20');
  await expect(dialog(again.page).getByRole('switch', { name: 'Ligatures' })).toBeChecked();
});

test('the memory chosen is the engine’s from the next APK on, or once restarted', async ({
  launch,
}) => {
  const { app, page, apk } = await launch({ open: false });
  await expect.poll(() => heapOf(app)).toMatch(/^-Xmx\d+m$/);
  const automatic = await heapOf(app);
  expect(automatic).not.toBe('-Xmx1024m');
  await page.keyboard.press('Control+,');
  await dialog(page).getByRole('radio', { name: '1 GB', exact: true }).click();
  const file = join(await profile(app), 'settings.json');
  await expect
    .poll(() => (existsSync(file) ? readFileSync(file, 'utf8') : ''))
    .toContain('"memoryGb": 1');
  await page.keyboard.press('Escape');
  // The keys are the dialog's until it is gone.
  await expect(dialog(page)).toBeHidden();
  // Not until an APK is opened.
  expect(await heapOf(app)).toBe(automatic);
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  expect(await heapOf(app)).toBe('-Xmx1024m');
  // With an APK on screen, a change does not touch its engine.
  await page.keyboard.press('Control+,');
  await dialog(page).getByRole('radio', { name: /^Automatic \(/ }).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  expect(await heapOf(app)).toBe('-Xmx1024m');
  // The engine gone, "Restart engine" starts one with the memory of now.
  process.kill(await engineOf(app), 'SIGKILL');
  await page.getByRole('button', { name: 'Restart engine' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The engine is back.' })).toBeVisible();
  expect(await heapOf(app)).toBe(automatic);
});

test('a broken file gives the defaults, and the next change writes a good one', async ({ launch }) => {
  const first = await launch({ open: false });
  const dir = await profile(first.app);
  await first.app.close();
  writeFileSync(join(dir, 'settings.json'), '{"code": {"size": 1e999, "spacing"');
  const { page } = await launch({ open: false, home: first.home });
  await page.keyboard.press('Control+,');
  await expect(size(page)).toHaveValue('14');
  await dialog(page).getByRole('radio', { name: 'Relaxed' }).click();
  await expect
    .poll(() => readFileSync(join(dir, 'settings.json'), 'utf8'))
    .toContain('"spacing": "relaxed"');
});

test('the options of jadx: Reopen now gives other code, and the work stays', async ({ launch }) => {
  const A = 'La/b/a;';
  const forja = await launch({ from: OPTIONS_APK });
  const { page } = forja;
  await projectOpen(page);
  await openFromFilter(page, 'a', A);
  const editor = code(page, 'a.java');
  await expect(editor).toContainText('public int c(int');
  await expect(editor).toContainText('while (');

  // Work of the user: a name and a note, on the field and the method.
  const on = async (line: string, name: string) => {
    const span = editor.locator('.cm-line', { hasText: line }).getByText(name, { exact: true });
    await span.click({ position: { x: 1, y: 5 } });
    await editor.press('ArrowRight');
  };
  await on('public int b;', 'b');
  await expect(caretLine(page)).toHaveText('5');
  await editor.press('n');
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page.keyboard.type('total');
  await page.keyboard.press('Enter');
  await expect(editor).toContainText('public int total;');
  await on('public int c(', 'c');
  await editor.press(';');
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page.keyboard.type('adds to it');
  await page.keyboard.press('Enter');
  await expect(editor).toContainText('adds to it');
  // And a search, which is of the code of now.
  await page.keyboard.press('Control+Shift+F');
  await page.keyboard.type('total');
  await expect(page.getByRole('tab', { name: 'Search' })).toBeVisible();

  await page.keyboard.press('Control+,');
  const reopen = dialog(page).getByRole('button', { name: 'Reopen now' });
  await expect(dialog(page)).toContainText('apply when an APK is opened');
  await expect(reopen).toBeHidden();
  await dialog(page).getByRole('switch', { name: 'Deobfuscate names' }).focus();
  await page.keyboard.press('Space');
  await expect(dialog(page)).toContainText('forja-options.apk is open with other settings.');
  // Back as it was opened: there is nothing to reopen for.
  await page.keyboard.press('Space');
  await expect(reopen).toBeHidden();
  await page.keyboard.press('Space');
  await dialog(page).getByRole('radio', { name: 'Errors' }).click();
  await dialog(page).getByRole('switch', { name: 'Show inconsistent code' }).focus();
  await page.keyboard.press('Space');
  await screen(page, 's3-07-settings-jadx');
  // Nothing has changed behind.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press('Control+,');
  await reopen.press('Enter');

  await expect(dialog(page)).toBeHidden();
  const again = code(page, /^C\d+a\.java$/);
  await expect(again).toContainText('Method not decompiled', { timeout: 60_000 });
  await expect(again).toContainText(/public class C\d+a/);
  await expect(again).toContainText(/public int m\d+c\(int/);
  await expect(again).toContainText('package a.b;');
  await expect(again).not.toContainText('JADX WARN');
  await expect(again).toContainText('public int total;');
  await expect(again).toContainText('adds to it');
  await expect(tabs(page)).toHaveText([/^C\d+a/]);
  await screen(page, 's3-07-deobfuscated');

  // Restarting the engine keeps the options of the code on screen, whatever Settings says by then.
  await page.keyboard.press('Control+,');
  await dialog(page).getByRole('switch', { name: 'Deobfuscate names' }).focus();
  await page.keyboard.press('Space');
  await expect(reopen).toBeVisible();
  await page.keyboard.press('Escape');
  process.kill(await engineOf(forja.app), 'SIGKILL');
  await page.getByRole('button', { name: 'Restart engine' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The engine is back.' })).toBeVisible();
  await expect(treeRow(page, A)).toContainText(/C\d+a/);
});

/** Searches the code of the open APK and waits for its end. */
async function searchCode(page: Page, query: string): Promise<void> {
  await page.keyboard.press('Control+Shift+F');
  const pane = page.getByRole('region', { name: 'Search the APK' });
  const field = pane.getByRole('textbox', { name: 'Search for' });
  await field.fill(query);
  await field.press('Enter');
  await expect(pane.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  const results = pane.getByRole('treegrid', { name: 'Search results' });
  await expect(results.getByRole('row', { name: /^Code \d/ })).toBeVisible();
}

test('the code searched stays on disk for the next session, and is cleared or turned off', async ({
  launch,
}) => {
  const first = await launch();
  const { home } = first;
  const kept = join(home, '.cache', 'forja');
  const files = () =>
    existsSync(kept)
      ? readdirSync(kept).flatMap(
          // The folder is there a moment without its file, as it is made and as it goes.
          (apk) => statSync(join(kept, apk, 'search-text'), { throwIfNoEntry: false })?.size ?? [],
        )
      : [];
  await projectOpen(first.page);
  await searchCode(first.page, 'greeter');
  await expect.poll(() => files()[0] ?? 0).toBeGreaterThan(1000);
  const [size] = files();
  await first.app.close();

  const { app, page, apk } = await launch({ home });
  await projectOpen(page);
  await searchCode(page, 'greeter');
  // All of it was there: nothing was added.
  expect(files()).toEqual([size]);

  const disk = dialog(page).getByRole('status', { name: 'On disk' });
  const keep = dialog(page).getByRole('switch', { name: 'Keep code on disk' });
  await page.keyboard.press('Control+,');
  await expect(disk).toHaveText(/^\d+(\.\d)? kB$/);
  await expect(dialog(page)).toContainText('stays in ~/.cache/forja');
  const clear = dialog(page).getByRole('button', { name: 'Clear the searched code on disk' });
  await clear.scrollIntoViewIfNeeded();
  await screen(page, 's3-08-searched-code');
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(disk).toHaveText('Nothing');
  await expect(clear).toBeFocused();
  expect(files()).toEqual([]);
  await page.keyboard.press('Escape');
  await searchCode(page, 'greet');

  // Opened again it is kept again, until it is turned off.
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await expect.poll(() => files().length).toBe(1);
  await projectOpen(page);
  await page.keyboard.press('Control+,');
  await keep.focus();
  await page.keyboard.press('Space');
  await expect(keep).not.toBeChecked();
  await expect.poll(files).toEqual([]);
  await page.keyboard.press('Escape');
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await searchCode(page, 'greeter');
  expect(files()).toEqual([]);
});
