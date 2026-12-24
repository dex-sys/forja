// The calls of a class (S2-18): from the code to the graph and back, with the keyboard and the
// mouse.
import type { Locator, Page } from '@playwright/test';
import {
  CALLS_APK,
  code,
  expect,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
} from './helpers';

const VAULT = 'Lcom/forja/calls/Vault;';
const pane = (page: Page) => page.getByRole('region', { name: 'Calls graph' });
const graph = (page: Page) =>
  pane(page).getByRole('group', { name: 'The functions of the class and who calls whom' });
const boxes = (page: Page) => graph(page).locator('[data-box]');
const selected = (page: Page) => graph(page).locator('[aria-current=true]');
/** The box of a function of the class. */
const fn = (page: Page, signature: string) =>
  graph(page).getByRole('button', {
    name: new RegExp(`^${signature.replace(/[()]/g, '\\$&')}, in com\\.forja\\.calls\\.Vault,`),
  });
/** The box that stands for another class. */
const other = (page: Page, name: string) =>
  graph(page).getByRole('button', { name: new RegExp(`^Class ${name},`) });
const tab = (page: Page, name: string) => page.getByRole('tab', { name: `Calls in ${name}` });
const details = (page: Page) =>
  pane(page).getByRole('complementary', { name: 'Details of the selected box' });
const activeLine = (editor: Locator) => editor.locator('.cm-activeLine');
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

async function caretOn(editor: Locator, text: string | RegExp): Promise<void> {
  const line = await reveal(editor, editor.locator('.cm-line', { hasText: text }));
  await line.click();
  await editor.press('End');
}

async function vault(page: Page): Promise<Locator> {
  await projectOpen(page);
  await openFromFilter(page, 'Vault', VAULT);
  const editor = code(page, 'Vault.java');
  await expect(editor).toBeFocused();
  return editor;
}

/** Selects, and brings into sight, the first box Find finds for `text`. */
async function find(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Control+f');
  const input = pane(page).getByRole('textbox');
  await input.fill(text);
  await input.press('Escape');
}

test('a class just opened, with the caret on its first line', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  await editor.press('Control+Shift+K');
  await expect(tab(page, 'Vault')).toHaveAttribute('aria-selected', 'true');
  await expect(selected(page)).toBeFocused();
});

test('from a function to the calls of its class and back, all with the keyboard', async ({
  launch,
}) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+K');

  await expect(tab(page, 'Vault')).toHaveAttribute('aria-selected', 'true');
  await expect(pane(page).locator('p', { hasText: 'Calls in' }).first()).toHaveText(
    'Calls in Vault',
  );
  // The function of the caret.
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\), in com\.forja\.calls\.Vault/);
  // Only what is in sight is drawn: all of it from here on.
  await page.keyboard.press('0');
  await expect(other(page, 'com.forja.calls.Crypto')).toHaveAttribute('aria-expanded', 'false');
  await expect(graph(page).getByText('No calls to show')).toBeVisible();
  await screen(page, '60-calls');

  // The keys move along the lines.
  await page.keyboard.press('Home');
  const first = await selected(page).getAttribute('aria-label');
  await page.keyboard.press('ArrowRight');
  await expect(selected(page)).not.toHaveAccessibleName(first ?? '');
  await expect(selected(page)).toBeFocused();

  // E unfolds a class in its place, and folds it from one of its functions.
  await find(page, 'calls.Crypto');
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/^Class com\.forja\.calls\.Crypto,/);
  const before = await selected(page).boundingBox();
  const folded = await boxes(page).count();
  await page.keyboard.press('e');
  await expect(other(page, 'com.forja.calls.Crypto')).toHaveAttribute('aria-expanded', 'true');
  await expect(selected(page)).toBeFocused();
  const after = await selected(page).boundingBox();
  expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
  expect(after?.y).toBeCloseTo(before?.y ?? 0, 0);
  await expect(boxes(page)).toHaveCount(folded + 2);
  await expect(details(page)).toContainText('encrypt · Vault.open');
  await screen(page, '61-calls-unfolded');
  await page.keyboard.press('ArrowDown');
  await expect(selected(page)).toHaveAccessibleName(/in com\.forja\.calls\.Crypto/);
  await page.keyboard.press('e');
  await expect(selected(page)).toHaveAccessibleName(/^Class com\.forja\.calls\.Crypto,/);
  await expect(selected(page)).toBeFocused();
  await expect(boxes(page)).toHaveCount(folded);

  // A toggle hides, and says how many.
  const libraries = pane(page).getByRole('button', { name: 'Library functions' });
  await libraries.press('Space');
  await expect(pane(page).getByRole('status').filter({ hasText: 'functions.' })).toContainText(
    'hidden.',
  );
  await expect(other(page, 'java.lang.String')).toHaveCount(0);
  await libraries.press('Space');
  await expect(other(page, 'java.lang.String')).toHaveCount(1);

  // Enter goes to the declaration; Back, to the graph as it was.
  await find(page, '.check');
  await expect(selected(page)).toHaveAccessibleName(/^check\(String\)/);
  await expect(selected(page)).toBeFocused();
  const at = await view(page);
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await expect(activeLine(editor)).toContainText('check(String');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/^check\(String\)/);
  expect(await view(page)).toBe(at);

  // Space shows its flow graph.
  await page.keyboard.press('Space');
  await expect(page.getByRole('tab', { name: 'Flow of check' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('region', { name: 'Flow graph' }).locator('[data-box]')).not.toHaveCount(
    0,
  );
  await page.keyboard.press('Control+w');

  // Asked again from the code, in another function: the same tab, with that box brought into sight.
  await tab(page, 'Vault').click();
  await selected(page).focus();
  await find(page, '.open');
  for (let i = 0; i < 8; i++) await page.keyboard.press('+');
  await expect(fn(page, 'send()')).not.toBeInViewport();
  await page.getByRole('tab', { name: /^Vault(, preview)?$/ }).click();
  await caretOn(editor, /\.send\(\);/);
  const count = await tabs(page).count();
  await editor.press('Control+Shift+K');
  await expect(tabs(page)).toHaveCount(count);
  await expect(selected(page)).toHaveAccessibleName(/^send\(\)/);
  await expect(fn(page, 'send()')).toBeInViewport();
  await expect(selected(page)).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.locator(`aside [role=row][data-key="${VAULT}"]`)).toBeFocused();
});

test('what the graph cannot draw, it says', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  await projectOpen(page);
  const open = async (name: string) => {
    await openFromFilter(page, name, `Lcom/forja/calls/${name};`);
    await expect(code(page, `${name}.java`)).toBeFocused();
    await page.keyboard.press('Control+Shift+K');
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(selected(page)).toBeFocused();
  };

  // A call to Command.run may run this one, of 13: that is not that nobody calls it.
  await open('Command7');
  await find(page, '.run');
  await expect(details(page)).toContainText('one of many that a call may run');
  await expect(details(page)).toContainText('No call names it, but calls through its interface');
  await expect(details(page)).not.toContainText('No function of the APK calls it.');
  await screen(page, '62-calls-shared');

  // The class of a lambda is not in the tree: its function opens where jadx writes it.
  await open('Hidden');
  const lambda = graph(page).getByRole('button', { name: /Lambda0, 1 function calls it/ });
  await lambda.press('e');
  await expect(selected(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(selected(page)).toHaveAccessibleName(/^close\(\)/);
  await page.keyboard.press('Enter');
  const hidden = code(page, 'Hidden.java');
  await expect(hidden).toBeFocused();
  await expect(activeLine(hidden)).toContainText('public final void close()');

  // 240 calls of one function: 200 at first, and the focus goes on to the new ones.
  await open('Busy');
  await find(page, '.hub');
  await expect(details(page).getByRole('listitem')).toHaveCount(200);
  await details(page).getByRole('button', { name: 'Show 40 more' }).press('Enter');
  await expect(details(page).getByRole('listitem')).toHaveCount(240);
  await expect(details(page).getByRole('listitem').nth(200).getByRole('button')).toBeFocused();
  await expect(details(page).getByRole('button', { name: /^Show \d+ more/ })).toHaveCount(0);
});

test('the context menu and the mouse: unfold, click, double click and the details', async ({
  launch,
}) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  await caretOn(editor, 'count(3);');
  // Asked on the name of another class, it is that class's, from its start.
  const named = await reveal(editor, editor.getByText('Crypto', { exact: true }));
  await named.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Show calls in the class/ }).click();
  await expect(tab(page, 'Crypto')).toHaveAttribute('aria-selected', 'true');
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press('Control+w');

  await caretOn(editor, 'count(3);');
  const go = page.getByRole('menubar').getByRole('menuitem', { name: 'Go', exact: true });
  await go.click();
  await page.getByRole('menuitem', { name: /^Show calls in the class/ }).click();
  await expect(tab(page, 'Vault')).toHaveAttribute('aria-selected', 'true');
  await expect(selected(page)).toBeFocused();

  // A click on a folded class unfolds it.
  await page.keyboard.press('0');
  await other(page, 'com.forja.calls.Client').click();
  await expect(other(page, 'com.forja.calls.Client')).toHaveAttribute('aria-expanded', 'true');
  await graph(page)
    .getByRole('button', { name: /^run\(Vault\), in com\.forja\.calls\.Client/ })
    .click();
  const client = code(page, 'Client.java');
  await expect(activeLine(client)).toContainText('run(');
  await page.keyboard.press('Alt+ArrowLeft');

  // A call of the details goes to its line.
  await fn(page, 'check(String)').focus();
  await details(page)
    .getByRole('button', { name: /Vault\.open/ })
    .click();
  await expect(activeLine(editor)).toContainText('check(');
  await expect(activeLine(editor)).not.toContainText('boolean');
  await page.keyboard.press('Alt+ArrowLeft');

  // A double click shows the flow graph, and not the code on the way.
  await fn(page, 'count(int)').dblclick();
  await expect(page.getByRole('tab', { name: 'Flow of count' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // Longer than a click waits for the second one.
  await page.waitForTimeout(600);
  await expect(page.getByRole('tab', { name: 'Flow of count' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tab(page, 'Vault')).toHaveAttribute('aria-selected', 'true');

  // A drag pans and opens nothing.
  const at = await boxes(page).first().boundingBox();
  if (!at) throw new Error('No box');
  const from = await view(page);
  await page.mouse.move(at.x + 20, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 4 });
  await page.mouse.up();
  expect(await view(page)).not.toBe(from);
  await page.waitForTimeout(400);
  await expect(tab(page, 'Vault')).toHaveAttribute('aria-selected', 'true');
  await pane(page).getByRole('button', { name: 'Fit the graph' }).click();
  await screen(page, '62-calls-mouse');
});
