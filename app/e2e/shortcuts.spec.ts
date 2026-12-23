import {
  code,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  treeRow,
} from './helpers';

test('the sheet filters, gives the focus back, and F6 goes round the areas', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  await editor.press('F1');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const field = sheet.getByRole('textbox', { name: 'Filter shortcuts' });
  await expect(field).toBeFocused();
  await screen(page, '22-shortcuts');
  await field.fill('usages');
  await expect(sheet.getByText('Find usages')).toBeVisible();
  await expect(sheet.getByText('Open an APK or DEX file')).toBeHidden();
  await field.fill('zzz');
  await expect(sheet.getByText('No shortcut matches “zzz”.').first()).toBeVisible();
  await field.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(editor).toBeFocused();

  await editor.press('Control+/');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Control+/');
  await expect(sheet).toBeHidden();
  await expect(editor).toBeFocused();

  // F6: code, status bar, menu bar, tree, tabs, and round again; Shift+F6 back.
  const status = page.getByRole('button', { name: 'Keyboard shortcuts' });
  const row = treeRow(page, id('Greeter'));
  const tab = tabs(page).filter({ hasText: 'Greeter' });
  await page.keyboard.press('F6');
  await expect(status).toBeFocused();
  await page.keyboard.press('F6');
  await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
  await page.keyboard.press('F6');
  await expect(row).toBeFocused();
  await page.keyboard.press('F6');
  await expect(tab).toBeFocused();
  await page.keyboard.press('F6');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Shift+F6');
  await expect(tab).toBeFocused();
});
