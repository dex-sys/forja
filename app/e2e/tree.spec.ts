import type { ElectronApplication, Page } from '@playwright/test';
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
  await expect(
    page.getByRole('treegrid').getByText('No class or file name contains'),
  ).toBeVisible();
});

/** The largest package of Binary Eye, with invented classes: Many0000 … Many2638. */
async function manyClasses(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (
      ipcMain as unknown as { _invokeHandlers: Map<string, (...args: unknown[]) => unknown> }
    )._invokeHandlers;
    const children = handlers.get('tree:children');
    if (!children || !handlers.has('tree:filter')) throw new Error('No handlers');
    const pkg = 'pkg:com.forja';
    const many = Array.from({ length: 2639 }, (_, i) => {
      const name = `Many${String(i).padStart(4, '0')}`;
      return { id: `Lcom/forja/${name};`, kind: 'class', name, hasChildren: false };
    });
    handlers.set('tree:children', (event, id) => (id === pkg ? many : children(event, id)));
    handlers.set('tree:filter', () => ({
      roots: [
        {
          node: { id: pkg, kind: 'package', name: 'com.forja', hasChildren: true },
          children: many.map((node) => ({ node, match: { start: 0, end: 4 }, children: [] })),
        },
      ],
      matches: many.length,
      truncated: false,
    }));
  });
}

const many = (page: Page, n: string) => treeRow(page, `Lcom/forja/Many${n};`);
const wholeHeight = (page: Page) => () => tree(page).evaluate((el) => el.scrollHeight);

test('a package of thousands of classes comes in parts, in the tree and in the filter', async ({
  launch,
}) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await manyClasses(app);
  const row = (n: string) => many(page, n);

  const root = treeRow(page, 'pkg:com.forja');

  // ↓ from the filter lands on the first match, with the rest still to come.
  await filterField(page).fill('Many');
  await expect(page.getByText('2,639 matches', { exact: true })).toBeVisible();
  await expect(row('0000').locator('mark')).toHaveText('Many');
  await filterField(page).press('ArrowDown');
  await expect(row('0000')).toBeFocused();
  await expect.poll(wholeHeight(page)).toBeGreaterThan(2639 * 24);
  await row('0000').press('End');
  await expect(row('2638')).toBeFocused();

  // Back to the whole tree, on the class picked: the last row to come.
  await row('2638').press('Escape');
  await expect(tree(page)).toHaveAccessibleName('Classes');
  await expect(row('2638')).toBeFocused();
  await expect(row('2638')).toBeInViewport();

  // Out of the filter from its field: the same class.
  await filterField(page).fill('Many');
  await expect(tree(page)).toHaveAccessibleName('Classes and files matching Many');
  await filterField(page).press('Escape');
  await expect(tree(page)).toHaveAccessibleName('Classes');
  await expect(row('2638')).toBeFocused();
  await expect(row('2638')).toBeInViewport();

  // Closed and open again.
  await row('2638').press('Home');
  await expect(root).toBeFocused();
  await root.press('ArrowLeft');
  await expect(root).toHaveAttribute('aria-expanded', 'false');
  await root.press('ArrowRight');
  await expect(row('0000')).toBeVisible();
  await expect.poll(wholeHeight(page)).toBeGreaterThan(2639 * 24);
  // The last row of the tree is another root's: the class is just above.
  await root.press('End');
  await expect(row('2638')).toBeInViewport();
});

test('a row picked while the rest are still to come keeps the focus', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await manyClasses(app);
  await filterField(page).fill('Many');
  await expect(many(page, '0000').locator('mark')).toHaveText('Many');
  await filterField(page).press('ArrowDown');
  await expect(many(page, '0000')).toBeFocused();
  await many(page, '0000').press('ArrowDown');
  await expect(many(page, '0001')).toBeFocused();

  // Each part takes its time, as in a slow machine.
  await page.evaluate(() => {
    const now = window.setTimeout.bind(window);
    window.setTimeout = ((fn: () => void, ms?: number) =>
      now(fn, ms === 0 ? 150 : ms)) as typeof window.setTimeout;
  });
  await many(page, '0001').press('Escape');
  await expect(many(page, '0001')).toBeFocused();
  await many(page, '0003').click();
  expect(await wholeHeight(page)()).toBeLessThan(2639 * 24);
  await expect.poll(wholeHeight(page)).toBeGreaterThan(2639 * 24);
  await page.waitForTimeout(500);
  await expect(many(page, '0003')).toBeFocused();
  await expect(many(page, '0003')).toHaveAttribute('aria-selected', 'true');
  await expect(many(page, '0003')).toBeInViewport();
});
