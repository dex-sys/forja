/** The summary of the APK (S2-14, RF-33), with the keyboard only. */
import type { Page } from '@playwright/test';
import {
  axeSource,
  code,
  codeRegion,
  expect,
  projectOpen,
  screen,
  SUMMARY_APK,
  tabs,
  test,
  tree,
} from './helpers';

const region = (page: Page) => page.getByRole('region', { name: 'APK summary' });
const list = (page: Page, name: string) => region(page).getByRole('list', { name });
const fact = (page: Page, name: string) =>
  region(page).locator('dl > div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

/** From the command palette. */
async function openSummary(page: Page) {
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('manifest');
  await expect(page.getByRole('option', { name: /APK summary/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(region(page)).toBeFocused();
}

test('says what the manifest declares and what other apps can reach', async ({ launch }) => {
  const { page } = await launch({ from: SUMMARY_APK });
  await projectOpen(page);
  await openSummary(page);
  await expect(tabs(page)).toHaveText(['Summary']);

  await expect(fact(page, 'Package')).toHaveText('com.forja.summary');
  await expect(fact(page, 'Version name')).toHaveText('1.4.2');
  await expect(fact(page, 'Version code')).toHaveText('42');
  await expect(fact(page, 'Minimum SDK')).toHaveText('21');
  await expect(fact(page, 'Target SDK')).toHaveText('30');
  await expect(fact(page, 'Debuggable')).toHaveText('yes (declared)');
  await expect(fact(page, 'Allows backup')).toHaveText('yes (default for target 30)');
  await expect(fact(page, 'Cleartext traffic')).toHaveText('no (declared)');

  const components = list(page, 'Exported components').getByRole('listitem');
  await expect(components).toHaveCount(4);
  await expect(components.nth(0)).toContainText('Exported: declared');
  await expect(components.nth(0)).toContainText('No permission required');
  await expect(components.nth(1)).toContainText('com.forja.summary.Launcher');
  await expect(components.nth(1)).toContainText('Exported: has an intent filter');
  await expect(components.nth(1).getByRole('button')).toHaveText('com.forja.summary.MainActivity');
  await expect(components.nth(2)).toContainText('Permission: com.forja.summary.SYNC');
  // Not in the APK: said, and nothing to press.
  await expect(components.nth(3)).toContainText('com.vendor.sdk.BootReceiver not in this APK');
  await expect(components.nth(3).getByRole('button')).toHaveCount(0);

  const permissions = list(page, 'Permissions').getByRole('listitem');
  await expect(permissions).toHaveCount(3);
  await expect(permissions.nth(1)).toContainText('Up to SDK 28');
  // A Cyrillic letter that passes for a Latin one is marked.
  await expect(permissions.nth(2).locator('[data-odd]')).toHaveCount(1);
  await screen(page, 's2-14-summary');

  await page.evaluate(axeSource());
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(context: Element, options: object): Promise<{ violations: { id: string }[] }> };
    };
    const found = await axe.run(document.querySelector('[aria-label="APK summary"]') ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      preload: false,
    });
    return found.violations.map((v) => v.id);
  });
  expect(violations).toEqual([]);
});

test('a component opens its class, and coming back finds it', async ({ launch }) => {
  const { page } = await launch({ from: SUMMARY_APK });
  await projectOpen(page);
  await openSummary(page);

  // An inner class: at its declaration, in the tab of its class.
  const sync = region(page).getByRole('button', { name: 'com.forja.summary.Outer$Sync' });
  await sync.focus();
  await page.keyboard.press('Enter');
  const inner = code(page, 'Sync.java');
  await expect(inner).toBeFocused();
  await expect(codeRegion(page).locator('.cm-activeLine')).toContainText('class Sync');
  await expect(tabs(page)).toHaveText(['Summary', 'Outer']);

  await page.keyboard.press('Alt+ArrowLeft');
  await expect(sync).toBeFocused();

  // Opened again, it is the same tab.
  await openAgain(page);
  await expect(tabs(page)).toHaveText(['Summary', 'Outer']);

  // Esc: to the tree.
  await page.keyboard.press('Escape');
  await expect(tree(page).locator(':focus')).toHaveCount(1);
});

async function openAgain(page: Page) {
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('summary');
  await page.keyboard.press('Enter');
  await expect(region(page)).toBeVisible();
  await expect(region(page).locator(':focus')).toHaveCount(1);
}
