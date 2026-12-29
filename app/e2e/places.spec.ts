// The place the user left in the code is where they come back to (#196): after renames that move
// its lines, in long lines, and with a rename box that belongs to another class.
import type { ElectronApplication, Page } from '@playwright/test';
import {
  caretIn,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  test,
} from './helpers';

const box = (page: Page) => page.getByRole('dialog', { name: /^New name for / });
const line = (page: Page) => codeRegion(page).locator('.cm-activeLine');
const GREET = 'public String greet(String str)';

async function rename(page: Page, name: string) {
  await page.keyboard.press('n');
  await expect(box(page).getByRole('textbox')).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeHidden();
}

/** The answers of `code:class` wait until `letGo`. */
async function hold(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers;
    const real = handlers.get('code:class');
    if (!real) throw new Error('No handler for code:class');
    const gate = new Promise<void>((done) => {
      Object.assign(globalThis, { letGo: done });
    });
    handlers.set('code:class', async (...args) => {
      await gate;
      return real(...args);
    });
  });
}
const letGo = (app: ElectronApplication) =>
  app.evaluate(() => {
    (globalThis as unknown as { letGo: () => void }).letGo();
  });

test('Back returns to the same method after a rename that moves its lines', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await caretIn(code(page, 'Greeter.java'), 'greet');
  await expect(line(page)).toContainText(GREET);
  await openFromFilter(page, 'Report', id('Report'));
  const report = code(page, 'Report.java');
  await caretIn(report, 'count');
  // jadx says above the field what it was called: what is below moves down.
  await rename(page, 'tally');
  await expect(report).toContainText('.tally');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(code(page, 'Greeter.java')).toContainText('tally');
  await expect(line(page)).toContainText(GREET);
});

test('Back returns to it too if it was left with the new names on their way', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const greeter = code(page, 'Greeter.java');
  await caretIn(greeter, 'count');
  await hold(app);
  await rename(page, 'tally');
  await caretIn(greeter, 'greet');
  await expect(greeter).not.toContainText('tally');
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await letGo(app);
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(greeter).toContainText('tally');
  await expect(line(page)).toContainText(GREET);
});

test('a long line stays scrolled to the right, after a rename and on Back', async ({ launch }) => {
  const { app, page } = await launch();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(960, 700);
  });
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const greeter = code(page, 'Greeter.java');
  const long = 'x'.repeat(190);
  await caretIn(greeter, 'count', 1);
  await rename(page, `${long}1`);
  await expect(greeter).toContainText(`this.${long}1`);
  await expect(line(page)).toContainText('this.');
  const left = () =>
    codeRegion(page)
      .locator('.cm-scroller')
      .evaluate((el) => el.scrollLeft);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  // Farther than the pane is wide, which is more than the editor scrolls to by itself.
  const width = async () => (await codeRegion(page).boundingBox())?.width ?? Infinity;
  await expect.poll(async () => (await left()) - (await width())).toBeGreaterThan(0);
  const was = await left();

  await rename(page, `${long}2`);
  await expect(greeter).toContainText(`this.${long}2`);
  await page.waitForTimeout(200);
  // Nor do the long names, in the status bar too, widen the window.
  expect(await width()).toBeLessThan(await page.evaluate(() => innerWidth));
  const keys = page.getByRole('contentinfo').getByRole('button', { name: 'Keyboard shortcuts' });
  expect((await keys.boundingBox())?.width).toBe(36);
  expect(Math.abs((await left()) - was)).toBeLessThanOrEqual(1);

  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(greeter).toBeFocused();
  await expect.poll(async () => Math.abs((await left()) - was)).toBeLessThanOrEqual(1);
});

test('the rename box goes when another class takes its tab', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await caretIn(code(page, 'Greeter.java'), 'count');
  await page.keyboard.press('n');
  await expect(box(page).getByRole('textbox')).toBeFocused();
  await page.keyboard.type('tally');
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeVisible();
  await expect(box(page)).toBeHidden();
});

test('Back leaves the code scrolled as it was, to the pixel', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'LongList', id('LongList'));
  await expect(code(page, 'LongList.java')).toBeFocused();
  const scroller = codeRegion(page).locator('.cm-scroller');
  const top = () => scroller.evaluate((el) => el.scrollTop);
  // In the middle of a line, with the caret out of sight.
  await scroller.evaluate((el) => {
    el.scrollTop = 1003;
  });
  await expect.poll(top).toBe(1003);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(code(page, 'LongList.java')).toBeFocused();
  await expect.poll(async () => Math.abs((await top()) - 1003)).toBeLessThanOrEqual(1);
});
