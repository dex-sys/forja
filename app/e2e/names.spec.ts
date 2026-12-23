import {
  code,
  expect,
  filterField,
  id,
  LOOK_ALIKE,
  projectOpen,
  screen,
  tabs,
  test,
  treeRow,
} from './helpers';

test('a look-alike name is found with Latin letters and marked', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await filterField(page).fill('mainactivity');
  const latin = treeRow(page, id('MainActivity'));
  const odd = treeRow(page, id(LOOK_ALIKE));
  await expect(odd.locator('mark').first()).toBeVisible();
  await expect(odd).toHaveAccessibleName(`${LOOK_ALIKE}, has non-ASCII characters`);
  await expect(odd.getByText('U+', { exact: true })).toBeVisible();
  await expect(latin).toHaveAccessibleName('MainActivity');
  await expect(latin.getByText('U+', { exact: true })).toBeHidden();
  await screen(page, '19-names-filter');

  await odd.getByText('U+', { exact: true }).hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toContainText('U+0410');
  await expect(tip).toContainText('CYRILLIC CAPITAL LETTER A');
  await screen(page, '20-names-tip');

  await odd.press('Enter');
  const editor = code(page, `${LOOK_ALIKE}.java`);
  await expect(editor).toContainText(`public class ${LOOK_ALIKE}`);
  await expect(editor.locator('.cm-odd').first()).toHaveText('\u0410');
  await expect(tabs(page).getByText('U+', { exact: true })).toBeVisible();
  await screen(page, '21-names-code');
});
