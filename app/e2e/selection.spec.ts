// The selection is painted under the text: what matters is what reaches the screen (S2-22).
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { code, expect, id, openFromFilter, projectOpen, screen, test } from './helpers';

/** The colour on screen at a point, as `#RRGGBB`. */
async function pixel(app: ElectronApplication, page: Page, x: number, y: number) {
  const shot = await page.screenshot({
    clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 },
    animations: 'disabled',
  });
  return app.evaluate(({ nativeImage }, png) => {
    const [b = 0, g = 0, r = 0] = nativeImage
      .createFromBuffer(Buffer.from(png, 'base64'))
      .toBitmap();
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }, shot.toString('base64'));
}

const token = (page: Page, name: string) =>
  page.evaluate(
    (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim().toUpperCase(),
    name,
  );

async function box(of: Locator) {
  const found = await of.boundingBox();
  if (!found) throw new Error('Not on screen');
  return found;
}

test('a selection inside one line is seen, by mouse, keys and double click', async ({
  launch,
}) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'LongList', id('LongList'));
  const editor = code(page, 'LongList.java');
  await expect(editor).toBeFocused();
  const [selection, activeLine] = await Promise.all(
    ['--syntax-selection', '--syntax-active-line'].map((name) => token(page, name)),
  );
  const word = editor.getByText('"item 01"', { exact: true }).first();
  const { x, y, width, height } = await box(word);
  const middle = y + height / 2;
  const glyph = width / '"item 01"'.length;
  // Just above the letters, inside their box, which is all a selection covers: the background.
  const behind = () => pixel(app, page, x + glyph * 2, y + 1);
  const drop = async () => {
    await page.mouse.click(x + 1, middle);
    // With a selection gone, the caret's line is marked again.
    await expect.poll(behind).toBe(activeLine);
    // Apart from the next click, or the two are a double click.
    await page.waitForTimeout(600);
  };

  await drop();
  await page.mouse.move(x + 1, middle);
  await page.mouse.down();
  await page.mouse.move(x + width - 1, middle, { steps: 5 });
  await page.mouse.up();
  await expect.poll(behind, 'selected with the mouse').toBe(selection);
  await screen(page, '24-selection-mouse');

  await drop();
  for (let i = 0; i < 6; i++) await editor.press('Shift+ArrowRight');
  await expect.poll(behind, 'selected with Shift and the arrows').toBe(selection);
  await screen(page, '25-selection-keys');

  await drop();
  await page.mouse.dblclick(x + glyph * 2, middle);
  await expect.poll(behind, 'selected with a double click').toBe(selection);
  await screen(page, '26-selection-double-click');
});

/** The fonts the engine really drew a node with, which `font-family` alone does not tell. */
async function fontsOf(page: Page, selector: string) {
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument');
  const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
  await session.detach();
  // The bundled file, not one of the same name installed on this machine.
  return fonts.map((f) => `${f.familyName}${f.isCustomFont ? '' : ' (system)'}`);
}

test('the tree is set in the bundled DejaVu Sans Mono, the code in JetBrains Mono', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  const row = `aside [role=row][data-key="${id('MainActivity')}"] .ident`;
  await expect.poll(() => fontsOf(page, row)).toEqual(['DejaVu Sans Mono']);
  const crumb = 'section[aria-label="Code"] nav ol';
  await expect(page.locator(crumb)).toHaveCSS('font-family', /^"JetBrains Mono"/);
  await screen(page, '27-tree-font');
});
