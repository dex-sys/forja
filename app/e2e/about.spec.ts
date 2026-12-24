// "About Forja" (S3-10, RF-52): from the Help menu with the keyboard, its versions, what "Copy
// details" gives, the licence inventory, and the focus going back.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { code, engineOf, expect, id, openFromFilter, projectOpen, screen, test } from './helpers';

const APP_DIR = resolve(__dirname, '..');
const { version } = JSON.parse(readFileSync(join(APP_DIR, 'package.json'), 'utf8')) as {
  version: string;
};

// The inventory of the build under test, as `npm run dist` makes it.
test.beforeAll(() => {
  execFileSync(process.execPath, [join(APP_DIR, 'scripts', 'third-party-notices.mjs')]);
});

const dialog = (page: Page) => page.getByRole('dialog', { name: 'About Forja' });
const tab = (page: Page, name: 'About' | 'Licences') => dialog(page).getByRole('tab', { name });
const value = (page: Page, label: string) =>
  dialog(page)
    .locator('dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

/** Alt, H for Help, and down to "About Forja". */
async function openAbout(page: Page): Promise<void> {
  await page.keyboard.press('Alt');
  await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
  await page.keyboard.press('h');
  await expect(page.getByRole('menuitem', { name: 'Help', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu', { name: 'Help' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'About Forja' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tab(page, 'About')).toBeFocused();
}

test('About, without a project: versions, details to copy and the licences', async ({ launch }) => {
  const { app, page } = await launch({ open: false });
  await page.keyboard.press('Tab');
  const before = await page.evaluateHandle(() => document.activeElement);

  await openAbout(page);
  await expect(dialog(page).getByText(`Forja ${version}`, { exact: true })).toBeVisible();
  await expect(value(page, 'jadx')).toHaveText(/^\d+\.\d+\.\d+$/);
  await expect(value(page, 'Electron')).toHaveText(/^\d+\./);
  await expect(value(page, 'Engine')).not.toHaveText('Not running');
  await expect(value(page, 'Java')).toHaveText(/^\d+/);
  await screen(page, 's3-10-about');

  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('region', { name: 'About' })).toBeFocused();
  await page.keyboard.press('Tab');
  const copy = dialog(page).getByRole('button', { name: 'Copy details' });
  await expect(copy).toBeFocused();
  await app.evaluate(({ clipboard }) => {
    clipboard.clear();
  });
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('status')).toHaveText('Copied');
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(copied.split('\n')).toHaveLength(8);
  expect(copied).toContain(`Forja: ${version}\n`);
  expect(copied).not.toContain('/home');
  expect(copied).not.toContain(userInfo().username);

  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(tab(page, 'About')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'Licences')).toBeFocused();
  const list = dialog(page).getByRole('listbox', { name: 'Components' });
  await expect(list.getByRole('option').first()).toBeVisible();
  await expect(list.getByText(/^In the engine \(22\)$/)).toBeAttached();

  // Arrows, End and Home move through the list, and the text follows.
  await page.keyboard.press('Tab');
  const filter = dialog(page).getByRole('textbox', { name: 'Filter licences' });
  await expect(filter).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const options = list.getByRole('option');
  await expect(options.first()).toBeFocused();
  await expect(dialog(page).getByRole('region', { name: 'Licence of LICENSE' })).toContainText(
    'TERMS AND CONDITIONS',
  );
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toBeFocused();
  await expect(dialog(page).getByRole('region', { name: 'Licence of NOTICE' })).toContainText('Forja');
  await page.keyboard.press('End');
  await expect(options.last()).toBeFocused();
  await page.keyboard.press('Home');
  await expect(options.first()).toBeFocused();

  await filter.focus();
  await page.keyboard.type('jadx');
  await expect(options.first()).toContainText('jadx-core');
  await page.keyboard.press('Enter');
  const text = dialog(page).getByRole('region', { name: 'Licence of jadx-core' });
  await expect(text).toBeFocused();
  await expect(text).toContainText('Apache License');
  await expect(text).toContainText('Skylot');
  await screen(page, 's3-10-licences');

  // Chromium's is not shown: its file is, in its folder (the desktop's file manager stubbed).
  await app.evaluate(({ shell }) => {
    shell.showItemInFolder = (path) => {
      (globalThis as { shown?: string }).shown = path;
    };
  });
  await filter.fill('chromium');
  await expect(dialog(page).getByText('LICENSES.chromium.html')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Show in folder' }).press('Enter');
  await expect
    .poll(() => app.evaluate(() => (globalThis as { shown?: string }).shown ?? ''))
    .toMatch(/LICENSES\.chromium\.html$/);
  await screen(page, 's3-10-licences-chromium');
  await filter.fill('zzz');
  await expect(dialog(page).getByText('No component matches “zzz”.')).toBeVisible();

  // The narrowest window.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(900, 600);
  });
  await filter.fill('');
  await filter.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await screen(page, 's3-10-licences-narrow');
  await tab(page, 'About').click();
  await expect(value(page, 'System')).toBeVisible();
  await screen(page, 's3-10-about-narrow');

  // Esc closes it from a row of the list too, whose selection is not for Esc to clear.
  await tab(page, 'Licences').click();
  await filter.press('ArrowDown');
  await expect(list.getByRole('option', { selected: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => page.evaluate((el) => el === document.activeElement, before)).toBe(true);
});

test('About, with a project: jadx as the status bar says, and the focus goes back', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  const status = await page.getByText(/^jadx \d/).innerText();

  await openAbout(page);
  await expect(value(page, 'jadx')).toHaveText(status.replace('jadx ', ''));
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(editor).toBeFocused();
});

/** The part of the preload API the measurement asks. */
interface Licences {
  licences(): Promise<{ id: string; name: string; shippedAs?: string }[] | null>;
  licence(id: string): Promise<string>;
}

test('the longest licence text shows in under 50 ms (RNF-01)', async ({ launch }, info) => {
  const { page } = await launch({ open: false });
  await openAbout(page);
  await tab(page, 'Licences').click();
  const options = dialog(page).getByRole('option');
  await expect(options.first()).toBeVisible();
  const longest = await page.evaluate(async () => {
    const { about } = (window as unknown as { forja: { about: Licences } }).forja;
    const all = (await about.licences()) ?? [];
    let best = { name: '', length: 0 };
    for (const c of all.filter((c) => c.shippedAs === undefined)) {
      const { length } = await about.licence(c.id);
      if (length > best.length) best = { name: c.name, length };
    }
    return best;
  });
  // The longest today is the JRE's gcc.md, some 130 KB; the service gives up at 1 MB.
  expect(longest.length).toBeLessThan(200_000);

  // From the key that chooses it to its text laid out; the best of five, on a busy machine.
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    await options.first().click();
    await expect(dialog(page).locator('pre')).toContainText('Apache License');
    times.push(
      await page.evaluate(async ({ name, length }) => {
        const option = [...document.querySelectorAll<HTMLElement>('[role=option]')].find(
          (o) => o.querySelector('[slot=label]')?.textContent === name,
        );
        const root = document.querySelector('[role=dialog]');
        if (!option || !root) throw new Error('No such row');
        const start = performance.now();
        const done = new Promise<number>((finish) => {
          const watch = new MutationObserver(() => {
            const pre = root.querySelector('pre');
            if (pre?.textContent.length !== length) return;
            watch.disconnect();
            // Reading a size lays it out.
            const laidOut = pre.offsetHeight > 0;
            if (laidOut) finish(performance.now() - start);
          });
          watch.observe(root, { subtree: true, childList: true, characterData: true });
        });
        option.click();
        return done;
      }, longest),
    );
  }
  info.annotations.push({ type: 'time', description: JSON.stringify({ ...longest, times }) });
  const ms = times.map((t) => t.toFixed(1)).join(' ');
  console.log(`longest licence: ${longest.name}, ${String(longest.length)} chars, ms: ${ms}`);
  expect(Math.min(...times)).toBeLessThan(50);
});

test('the versions follow the engine while the dialog is open', async ({ launch }) => {
  const { app, page } = await launch({ open: false });
  await openAbout(page);
  await expect(value(page, 'Java')).toHaveText(/^\d+/);
  process.kill(await engineOf(app), 'SIGKILL');
  await expect(value(page, 'Engine')).toHaveText('Not running');
  await expect(value(page, 'Java')).toHaveText('Not running');
});
