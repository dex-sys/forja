import { code, expect, filterField, id, projectOpen, screen, tabs, test, treeRow } from './helpers';

test('preview, keep, move, close and close others', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  const click = async (name: string) => {
    await filterField(page).fill(name);
    await expect(treeRow(page, id(name)).locator('mark')).toBeVisible();
    await treeRow(page, id(name)).click();
    await expect(code(page, `${name}.java`)).toBeVisible();
  };
  const names = async (...expected: string[]) => {
    await expect(tabs(page)).toHaveText(expected);
  };

  // A click previews: the next one takes its tab.
  await click('Greeter');
  await click('Report');
  await names('Report');
  await expect(tabs(page)).toHaveAccessibleName('Report, preview');

  // A double click keeps it, and so do the keys.
  await tabs(page).filter({ hasText: 'Report' }).dblclick();
  await expect(tabs(page)).toHaveAccessibleName('Report');
  await click('Greeter');
  await code(page, 'Greeter.java').press('Control+Shift+Enter');
  await click('LongList');
  await names('Report', 'Greeter', 'LongList');
  await screen(page, '09-tabs');

  await code(page, 'LongList.java').press('Control+Shift+PageUp');
  await names('Report', 'LongList', 'Greeter');
  await page.keyboard.press('Control+Tab');
  await expect(code(page, 'Greeter.java')).toBeVisible();

  await page.keyboard.press('Control+w');
  await names('Report', 'LongList');
  await tabs(page).filter({ hasText: 'Report' }).click({ button: 'middle' });
  await names('LongList');

  // LongList is still the preview: kept, so that the next one opens beside it.
  await code(page, 'LongList.java').press('Control+Shift+Enter');
  await click('Greeter');
  await tabs(page).filter({ hasText: 'Greeter' }).click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Tab actions' });
  await expect(menu).toBeVisible();
  await screen(page, '10-tab-menu');
  await menu.getByRole('menuitem', { name: 'Close others' }).click();
  await names('Greeter');
});
