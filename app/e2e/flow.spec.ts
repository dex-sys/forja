// The flow graph of a method (S2-17): from the code to the graph and back, with the keyboard and
// the mouse.
import type { Locator, Page } from '@playwright/test';
import {
  code,
  expect,
  FLOW_APK,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
} from './helpers';

const SHAPES = 'Lcom/forja/flow/Shapes;';
const pane = (page: Page) => page.getByRole('region', { name: 'Flow graph' });
const graph = (page: Page) =>
  pane(page).getByRole('group', { name: 'The blocks of the method and the ways between them' });
const blocks = (page: Page) => graph(page).locator('[data-box]');
const selected = (page: Page) => graph(page).locator('[aria-current=true]');
/** The blocks whose name has `text` in its code. */
const block = (page: Page, text: string | RegExp) => graph(page).getByRole('button', { name: text });
const tab = (page: Page, name: string) => page.getByRole('tab', { name: `Flow of ${name}` });
const activeLine = (editor: Locator) => editor.locator('.cm-activeLine');

/** Where the graph is: the pan and the zoom. */
const view = (page: Page) =>
  graph(page).evaluate((el) => (el.firstElementChild as HTMLElement).style.transform);

/** Scrolls the code, which only draws the lines in sight, until `target` is one of them. */
async function reveal(editor: Locator, target: Locator): Promise<Locator> {
  await editor.press('Control+Home');
  await expect
    .poll(async () => {
      if ((await target.count()) > 0) return true;
      await editor.press('PageDown');
      return false;
    })
    .toBe(true);
  return target.first();
}

/** Puts the caret at the end of the line of the code that has `text`. */
async function caretOn(editor: Locator, text: string | RegExp): Promise<void> {
  const line = await reveal(editor, editor.locator('.cm-line', { hasText: text }));
  await line.click();
  await editor.press('End');
}

async function shapes(page: Page): Promise<Locator> {
  await projectOpen(page);
  await openFromFilter(page, 'Shapes', SHAPES);
  const editor = code(page, 'Shapes.java');
  await expect(editor).toBeFocused();
  return editor;
}

/** The name of the block the selected one's `way` goes to. */
async function follow(page: Page, way: 'yes' | 'no'): Promise<string> {
  const name = (await selected(page).getAttribute('aria-label')) ?? '';
  const to = new RegExp(`${way} to block (\\d+)`, 'i').exec(name)?.[1];
  expect(to, `${way} in: ${name}`).toBeDefined();
  return (await graph(page).locator(`[data-box="${String(Number(to) - 1)}"]`).getAttribute('aria-label')) ?? '';
}

test('from a line to its block and back, all with the keyboard', async ({ launch }) => {
  const { page } = await launch({ from: FLOW_APK });
  const editor = await shapes(page);
  await caretOn(editor, 'after();');
  await editor.press('Space');

  await expect(tab(page, 'choose')).toHaveAttribute('aria-selected', 'true');
  await expect(tabs(page)).toHaveCount(2);
  await expect(pane(page).locator('p', { hasText: 'Flow of' })).toHaveText('Flow of choose, in Shapes');
  // The block of the caret's line, not the start.
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/after\(\);/);
  await expect(blocks(page)).toHaveCount(4);
  await expect(pane(page).getByRole('status').filter({ hasText: 'blocks' })).toHaveText('4 blocks.');
  await screen(page, '50-flow-java');

  await page.keyboard.press('Home');
  await expect(selected(page)).toHaveAccessibleName(/^Block 1 of 4, Start\. if /);
  await page.keyboard.press('ArrowDown');
  await expect(selected(page)).not.toHaveAccessibleName(/Start/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(selected(page)).toHaveAccessibleName(/Start/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(selected(page)).toHaveAccessibleName(/after\(\);/);
  await page.keyboard.press('+');
  const before = await view(page);

  // Enter goes to the block's line; Back, to the graph as it was.
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await expect(activeLine(editor)).toContainText('after();');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/after\(\);/);
  expect(await view(page)).toBe(before);

  // The other view keeps the block, and Space goes to it in that one.
  await page.keyboard.press('Control+Shift+s');
  await expect(pane(page).getByRole('radio', { name: 'Smali' })).toBeChecked();
  await expect(selected(page)).toHaveAccessibleName(/->after\(\)V/);
  await expect(selected(page)).toBeFocused();
  await screen(page, '51-flow-smali');
  await page.keyboard.press('Space');
  const smali = code(page, 'Shapes.smali');
  await expect(smali).toBeFocused();
  // The block's first line: its label.
  await expect(activeLine(smali)).toContainText(':goto_');

  // Asked again from the code, at another line: the same tab, at that block.
  await caretOn(smali, '->no()V');
  await smali.press('Space');
  await expect(tabs(page)).toHaveCount(2);
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/->no\(\)V/);

  // Zoomed in on its start, the block asked for comes into sight, not only into the selection.
  await page.keyboard.press('Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('+');
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowUp');
  await expect(block(page, /->after\(\)V/)).not.toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(smali).toBeFocused();
  await caretOn(smali, '->after()V');
  await smali.press('Space');
  await expect(selected(page)).toHaveAccessibleName(/->after\(\)V/);
  await expect(selected(page)).toBeInViewport({ ratio: 0.5 });

  // Esc to the tree, and the tab closes as any other.
  await page.keyboard.press('Escape');
  await expect(page.locator(`aside [role=row][data-key="${SHAPES}"]`)).toBeFocused();
  await tab(page, 'choose').click();
  await page.keyboard.press('Control+w');
  await expect(tab(page, 'choose')).toHaveCount(0);
});

test('yes and no are the shown condition’s, though the bytecode jumps to the else', async ({ launch }) => {
  const { page } = await launch({ from: FLOW_APK });
  const editor = await shapes(page);
  await caretOn(editor, 'after();');
  await editor.press('Space');
  await expect(selected(page)).toBeFocused();

  // What the Java has inside its if.
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(activeLine(editor)).toContainText('if (');
  const condition = await activeLine(editor).innerText();
  await editor.press('ArrowDown');
  const body = (await activeLine(editor).innerText()).trim();
  expect(['yes();', 'no();']).toContain(body);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(selected(page)).toHaveAccessibleName(new RegExp('Start'));
  expect(await follow(page, 'yes'), condition).toContain(body);
  expect(await follow(page, 'no')).toContain(body === 'yes();' ? 'no();' : 'yes();');
  await expect(graph(page).locator('[data-label=yes]')).toHaveText('yes');
  await expect(graph(page).locator('[data-label=no]')).toHaveText('no');

  // In smali the condition is the jump's: it holds on the way to the else.
  await pane(page).getByRole('radio', { name: 'Smali' }).press('Space');
  await expect(selected(page)).toHaveAccessibleName(/if-ltz/);
  expect(await follow(page, 'yes')).toContain('->no()V');
  expect(await follow(page, 'no')).toContain('->yes()V');
});

test('the context menu, the mouse on the graph, a loop, a switch and a try', async ({ launch }) => {
  const { page } = await launch({ from: FLOW_APK });
  const editor = await shapes(page);
  const menu = async (name: string) => {
    const word = await reveal(editor, editor.getByText(name, { exact: true }));
    await word.click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Show flow graph/ }).click();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
  };

  await menu('sum');
  await expect(block(page, /, Loop/)).toBeVisible();
  await expect(pane(page).getByText('Loop', { exact: true }).last()).toBeVisible();
  await screen(page, '52-flow-loop');

  // A box is as wide as its code: no line that fits has an ellipsis (`const/4 v0, 0x0` did).
  await pane(page).getByRole('radio', { name: 'Smali' }).press('Space');
  await expect(block(page, /const\/4 v\d, 0x0/).first()).toBeVisible();
  const cut = await graph(page).evaluate((el) =>
    [...el.querySelectorAll('[data-box] > span')].flatMap((line) => {
      const all = document.createRange();
      all.selectNodeContents(line);
      const over = all.getBoundingClientRect().width - line.getBoundingClientRect().width;
      return over > 0 ? [`${line.textContent}: ${String(over)}`] : [];
    }),
  );
  expect(cut).toEqual([]);
  await pane(page).getByRole('radio', { name: 'Java' }).press('Space');
  await expect(block(page, /return i;/)).toBeVisible();

  // A drag pans and opens nothing; Ctrl+wheel zooms the graph, not the window.
  const first = blocks(page).first();
  const at = await first.boundingBox();
  if (!at) throw new Error('No block');
  const from = await view(page);
  await page.mouse.move(at.x + 20, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(pane(page)).toBeVisible();
  const dragged = await view(page);
  expect(dragged).not.toBe(from);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(() => view(page)).not.toBe(dragged);
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1);

  // Zoomed in, not all is in sight: the minimap moves the view.
  for (let i = 0; i < 4; i++) await pane(page).getByRole('button', { name: 'Zoom the graph in' }).click();
  const map = graph(page).locator('div[aria-hidden=true]').filter({ has: page.locator('svg') });
  await expect(map).toBeVisible();
  const zoomed = await view(page);
  await map.click({ position: { x: 5, y: 5 } });
  await expect.poll(() => view(page)).not.toBe(zoomed);
  await pane(page).getByRole('button', { name: 'Fit the graph' }).click();

  // A click on a block goes to its line.
  await block(page, /return /).first().click();
  await expect(activeLine(editor)).toContainText('return ');

  await menu('pick');
  await expect(block(page, /Case 1/)).toBeVisible();
  await expect(block(page, /Case 3/)).toBeVisible();
  await expect(block(page, /Default/)).toBeVisible();
  await screen(page, '53-flow-switch');

  await page.getByRole('tab', { name: 'Shapes' }).click();
  await menu('parse');
  await expect(block(page, /Catch NumberFormatException/)).toBeVisible();
  await expect(pane(page).getByText('Exception', { exact: true })).toBeVisible();
  await screen(page, '54-flow-try');
  await expect(tabs(page)).toHaveCount(4);
});

test('a method with no code, and off outside a method', async ({ launch }) => {
  const { page } = await launch({ from: FLOW_APK });
  const editor = await shapes(page);
  const go = page.getByRole('menubar').getByRole('menuitem', { name: 'Go', exact: true });
  const show = page.getByRole('menu', { name: 'Go' }).getByRole('menuitem', { name: /^Show flow graph/ });

  await caretOn(editor, 'int count;');
  await editor.press('Space');
  await go.click();
  await expect(show).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(tabs(page)).toHaveCount(1);

  await caretOn(editor, 'later();');
  await go.click();
  await show.click();
  await expect(tab(page, 'later')).toHaveAttribute('aria-selected', 'true');
  await expect(pane(page).getByText('This method has no code to draw.')).toBeVisible();
  await expect(pane(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(graph(page)).toHaveCount(0);
});
