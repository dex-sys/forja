// Settings (S3-07): Ctrl+, on every screen, the text of the code at once and after a restart, the
// engine's memory for the next APK, and a broken file.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  projectOpen,
  screen,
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
