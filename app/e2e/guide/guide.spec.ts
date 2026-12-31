// The steps of docs/guia.md, one by one, on the APK it uses: what the guide says is what happens,
// and its screenshots are of the app (S7-05). FORJA_GUIDE_APK is that file.
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { answerSaveDialog, caretIn, code, expect, projectOpen, test } from '../helpers';

const APK = process.env.FORJA_GUIDE_APK;
const OUT = resolve(__dirname, '../../../docs/img');

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(600); // the colours of the code come after it
  await page.screenshot({ path: join(OUT, `${name}.png`), animations: 'disabled' });
};

test('the walk of the guide', async ({ launch }) => {
  if (APK === undefined) throw new Error('FORJA_GUIDE_APK: the APK of docs/guia.md');
  mkdirSync(OUT, { recursive: true });
  const { app, page, home } = await launch({ from: APK });
  await projectOpen(page);

  // Search.
  await page.keyboard.press('Control+Shift+F');
  await page.keyboard.type('openConnection');
  await page.keyboard.press('Enter');
  const place = page.getByRole('row', { name: /openConnection\(\)/ });
  await expect(place.first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '4 matches in 1 class.' })).toBeVisible();
  await shot(page, 'buscar');
  await place.first().press('Enter');
  const editor = code(page, 'u81.java');
  await expect(editor.locator('.cm-activeLine')).toContainText('new URL(str).openConnection()');

  // Where the address comes from.
  await caretIn(editor, 'str', 1);
  await editor.press('Control+Shift+T');
  const trace = page.getByRole('region', { name: 'Trace of a value' });
  await expect(trace.getByRole('button', { name: 'Show 100 more' })).toBeVisible();
  await trace.getByRole('radio', { name: 'Comes from' }).press('Space');
  await trace.getByRole('button', { name: 'Possible paths' }).press('Space');
  // Back from there, one function at a time, as far as who makes the request.
  await trace.getByRole('button', { name: /^f, in / }).first().focus();
  for (const key of ['Home', 'ArrowLeft', 'ArrowDown', 'ArrowLeft']) await page.keyboard.press(key);
  await expect(trace.getByRole('complementary')).toContainText('defpackage.t81');
  await shot(page, 'rastreo');
  await page.keyboard.press('Enter');
  await expect(code(page, 't81.java')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(trace).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');

  // A name and a note.
  await expect(editor).toBeFocused();
  await caretIn(editor, 'f', 0);
  await editor.press('n');
  await page.keyboard.type('openUrl');
  await page.keyboard.press('Enter');
  await expect(editor).toContainText('openUrl');
  await editor.press(';');
  await page.keyboard.type('Every web address the app calls goes through here.');
  await shot(page, 'nota');
  await page.keyboard.press('Enter');

  // Who decides it: the usages of h.
  await page.keyboard.press('Control+f');
  await page.keyboard.type('void h(');
  await page.keyboard.press('Escape');
  await expect(editor.locator('.cm-activeLine')).toContainText('void h(');
  await caretIn(editor, 'h', 0);
  await editor.press('Shift+F12');
  const usages = page.getByRole('region', { name: 'Usages' });
  const use = usages.getByRole('row', { name: /u81\.h\(b6Var, o81VarB/ });
  await expect(use).toBeVisible();
  await use.press('Enter');
  const uses = code(page, 'dk.java');
  await expect(uses.locator('.cm-activeLine')).toContainText('u81.h(b6Var, o81VarB');
  await shot(page, 'principal');

  // What that setting is called.
  await caretIn(uses, 'H', 0);
  await uses.press('F12');
  const settings = code(page, 'k01.java');
  await expect(settings.locator('.cm-activeLine')).toContainText(' H');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('send_scan_url');
  await expect(settings).toContainText('"send_scan_url", this.H');
  await page.keyboard.press('Escape');

  // Saved.
  const project = join(home, 'binaryeye.forja.json');
  await answerSaveDialog(app, project);
  await page.keyboard.press('Control+s');
  await expect.poll(() => existsSync(project)).toBe(true);
});
