import {
  code,
  expect,
  filterField,
  id,
  projectOpen,
  screen,
  test,
  tree,
  treeRow,
} from './helpers';

test('packages and members open with the keyboard', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  const root = treeRow(page, 'pkg:com.forja');
  await root.press('ArrowRight');
  const demo = treeRow(page, 'pkg:com.forja.demo');
  await expect(demo).toBeVisible();
  await demo.press('ArrowRight');
  const main = treeRow(page, id('MainActivity'));
  await expect(main).toBeVisible();
  await main.press('ArrowRight');
  const onStart = tree(page).getByRole('row', { name: /onStart/ });
  await expect(onStart).toBeVisible();
  await expect(tree(page).getByRole('row', { name: /greeter/ })).toBeVisible();
  await screen(page, '05-tree-members');

  // A member opens its class at its declaration.
  await onStart.press('Enter');
  const editor = code(page, 'MainActivity.java');
  await expect(editor).toBeFocused();
  await expect(editor.locator('.cm-activeLine')).toContainText('public void onStart()');

  await main.press('ArrowLeft');
  await expect(onStart).toBeHidden();
});

test('the filter finds classes anywhere and Escape shows the pick in the tree', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await treeRow(page, 'pkg:com.forja').press('/');
  await expect(filterField(page)).toBeFocused();
  await filterField(page).fill('LongList');
  await expect(page.getByText('1 match', { exact: true })).toBeVisible();
  await expect(treeRow(page, id('LongList')).locator('mark')).toHaveText('LongList');
  await screen(page, '06-tree-filter');

  await filterField(page).press('ArrowDown');
  await expect(treeRow(page, id('LongList'))).toBeFocused();
  await filterField(page).press('Escape');
  await expect(filterField(page)).toHaveValue('');
  await expect(treeRow(page, id('LongList'))).toBeFocused();
  await expect(treeRow(page, 'pkg:com.forja.demo')).toHaveAttribute('aria-expanded', 'true');

  await filterField(page).fill('nothing-has-this-name');
  await expect(page.getByText('No class or file name contains')).toBeVisible();
});
