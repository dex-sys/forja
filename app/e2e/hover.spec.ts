// What a symbol is (S2-13): when the pointer rests on its name, and with I at the caret.
import type { Locator, Page } from '@playwright/test';
import {
  axeSource,
  caretIn,
  code,
  codeRegion,
  engineOf,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
  treeRow,
} from './helpers';

const tip = (page: Page) => page.locator('.cm-symbol-tip');
const name = (editor: Locator, text: string, nth = 0) =>
  editor.getByText(text, { exact: true }).nth(nth);

async function open(page: Page, cls: string) {
  await projectOpen(page);
  await openFromFilter(page, cls, id(cls));
  const editor = code(page, `${cls}.java`);
  await expect(editor).toBeFocused();
  return editor;
}

test('the pointer resting on a name shows its signature, until Esc or it leaves', async ({
  launch,
}) => {
  const { page } = await launch();
  const editor = await open(page, 'MainActivity');
  await name(editor, 'greet').hover();
  await expect(tip(page)).toHaveText('public String Greeter.greet(String)');
  await expect(tip(page)).toHaveRole('tooltip');
  await screen(page, '30-symbol-tip');

  // The pointer goes into the tip, and it stays.
  const box = await tip(page).boundingBox();
  if (!box) throw new Error('The tip has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.waitForTimeout(700);
  await expect(tip(page)).toBeVisible();

  const violations = await page.evaluate(axeSource()).then(() =>
    page.evaluate(async () => {
      const { axe } = window as unknown as {
        axe: { run(context: Element, options: object): Promise<{ violations: { id: string }[] }> };
      };
      const found = await axe.run(document.querySelector('[aria-label=Code]') ?? document.body, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
        preload: false,
      });
      return found.violations.map((v) => v.id);
    }),
  );
  expect(violations).toEqual([]);

  // Away from both it goes.
  await page.mouse.move(5, 5, { steps: 5 });
  await expect(tip(page)).toHaveCount(0);

  // Esc, with the focus in the tree and the find bar open, closes only the tip.
  await editor.press('Control+f');
  const find = codeRegion(page)
    .getByRole('search', { name: 'Find in the code' })
    .getByRole('textbox', { name: 'Find' });
  await expect(find).toBeFocused();
  // From its own field too: the bar listens for Esc before the tip.
  await name(editor, 'greet').hover();
  await expect(tip(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip(page)).toHaveCount(0);
  await expect(find).toBeFocused();
  await page.mouse.move(5, 5);
  await treeRow(page, id('MainActivity')).focus();
  await name(editor, 'greet').hover();
  await expect(tip(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip(page)).toHaveCount(0);
  await expect(find).toBeVisible();
  await expect(treeRow(page, id('MainActivity'))).toBeFocused();
});

test('I shows it at the caret, and says when there is no symbol', async ({ launch }) => {
  const { page } = await launch();
  const editor = await open(page, 'Greeter');
  await page.mouse.move(5, 5);
  await caretIn(editor, 'greet');
  await page.mouse.move(5, 5);
  // CodeMirror empties what it announces at once: every text it had is kept.
  const announced = await page.locator('.cm-announced').evaluateHandle((el) => {
    const texts: string[] = [];
    new MutationObserver(() => texts.push(el.textContent.trim())).observe(el, { childList: true });
    return texts;
  });
  await editor.press('i');
  await expect(tip(page)).toHaveText('public String Greeter.greet(String)');
  await expect
    .poll(async () => (await announced.jsonValue()).filter(Boolean))
    .toEqual(['public String Greeter.greet(String)']);
  await editor.press('ArrowRight');
  await expect(tip(page)).toHaveCount(0);

  // Again closes it.
  await editor.press('i');
  await expect(tip(page)).toBeVisible();
  await editor.press('i');
  await expect(tip(page)).toHaveCount(0);

  // With the caret scrolled out of sight, the code goes back to it.
  await page.setViewportSize({ width: 1000, height: 260 });
  const scroller = editor.locator('xpath=ancestor::*[contains(@class,"cm-scroller")]');
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(name(editor, 'greet')).not.toBeInViewport();
  await editor.press('i');
  await expect(tip(page)).toBeInViewport();
  await editor.press('i');
  await page.setViewportSize({ width: 1280, height: 800 });

  // A parameter: the line that declares it.
  await caretIn(editor, 'str');
  await page.mouse.move(5, 5);
  await editor.press('i');
  await expect(tip(page)).toContainText('public String greet(String str) {');
  await expect(tip(page)).toContainText(/Declared on line \d+/);
  await screen(page, '31-symbol-tip-parameter');

  await editor.press('Control+Home');
  await expect(tip(page)).toHaveCount(0);
  await editor.press('i');
  await expect(tip(page)).toHaveText('No class, method, field or variable of the APK here');
  // Nothing was typed in the code.
  await expect(editor).not.toContainText('ipackage');
});

test('a renamed symbol says its name in the APK, and the engine gone is said', async ({
  launch,
}) => {
  const { app, page } = await launch();
  const editor = await open(page, 'Greeter');
  await caretIn(editor, 'count');
  await editor.press('n');
  await expect(page.getByRole('dialog', { name: /^New name for / })).toBeVisible();
  await page.keyboard.type('visits');
  await page.keyboard.press('Enter');
  await expect(name(editor, 'visits')).toBeVisible();
  await page.mouse.move(5, 5);
  await name(editor, 'visits').hover();
  await expect(tip(page).locator('div')).toHaveText([
    'public int Greeter.visits',
    'In the APK: com.forja.demo.Greeter.count',
  ]);
  await screen(page, '32-symbol-tip-renamed');

  await page.mouse.move(5, 5);
  await expect(tip(page)).toHaveCount(0);
  process.kill(await engineOf(app), 'SIGSTOP');
  try {
    // While it does not answer, the name as it is written.
    await name(editor, 'visits').hover();
    await expect(tip(page)).toHaveText('visits');
  } finally {
    process.kill(await engineOf(app), 'SIGCONT');
  }
  await expect(tip(page)).toContainText('public int Greeter.visits');
});

test('selecting across names shows nothing', async ({ launch }) => {
  const { page } = await launch();
  const editor = await open(page, 'Greeter');
  const from = await name(editor, 'greet').boundingBox();
  const to = await name(editor, 'str').boundingBox();
  if (!from || !to) throw new Error('The names are not drawn');
  await page.mouse.move(from.x + 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.waitForTimeout(700);
  // The button still down.
  await expect(tip(page)).toHaveCount(0);
  await page.mouse.up();
  // On what is selected neither.
  await page.mouse.move(from.x + 12, from.y + from.height / 2, { steps: 3 });
  await page.waitForTimeout(700);
  await expect(tip(page)).toHaveCount(0);
});
