/** The scripts of the project (S5-05): made, edited, renamed and deleted in the Frida tab. */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { answerSaveDialog, caretIn, code, expect, id, openFromFilter, projectOpen, screen, tabs, test } from './helpers';
import { projectJson, scriptsOf, writeProject } from './project-zip';
import { fakes, openFrida, PIXEL, region, SERVER, violations } from './phones';

const rows = (page: Page) => region(page).getByRole('listbox', { name: 'Scripts of the project' }).getByRole('option');
const row = (page: Page, file: string) => rows(page).filter({ hasText: file });
const editor = (page: Page, file: string) => region(page).getByRole('textbox', { name: `Script ${file}` });
const button = (page: Page, name: string) => region(page).getByRole('button', { name, exact: true });
const saved = (page: Page) => region(page).getByText('Saved with the project');
const nameField = (page: Page) => region(page).getByRole('textbox', { name: 'Name of the script' });

/** Saves the project; gives where its scripts are while it is open, for other programs. */
async function saveAs(app: ElectronApplication, page: Page, path: string): Promise<string> {
  const open = join(dirname(path), '.config/Forja/projects/open');
  await answerSaveDialog(app, path);
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save project as…' }).click();
  await expect.poll(() => existsSync(path)).toBe(true);
  const [folder = ''] = readdirSync(open);
  return join(open, folder, 'scripts');
}
const read = (folder: string, file: string) => readFileSync(join(folder, file), 'utf8');

test('makes a script, edits it, renames it, deletes it and puts it back', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, ...SERVER }]);
  const { app, page, home } = await launch({ env: phone.env });
  await projectOpen(page);
  const folder = await saveAs(app, page, join(home, 'login.forja'));
  await openFrida(page);
  await expect(region(page).getByText(/^None yet/)).toBeVisible();
  await expect(region(page).getByRole('heading', { name: 'frida-server ready' })).toBeVisible();
  await screen(page, 's5-05-empty');

  // Its name first, then its code.
  await button(page, 'New script').click();
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('accept-any-pin');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveText(['accept-any-pin.js']);
  await expect(row(page, 'accept-any-pin.js')).toBeFocused();
  await page.keyboard.press('Enter');
  const text = editor(page, 'accept-any-pin.js');
  await expect(text).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Java.perform(function () {\nconst PinCheck = Java.use("com.forja.login.PinCheck");');
  await expect(saved(page)).toBeVisible();
  // The line after "{" is indented by itself.
  await expect.poll(() => read(folder, 'accept-any-pin.js')).toContain('{\n  const PinCheck');
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(folder, 'accept-any-pin.js')).not.toContain('login.PinCheck');
  await page.keyboard.press('Control+Shift+Z');
  await expect.poll(() => read(folder, 'accept-any-pin.js')).toContain('login.PinCheck');

  // Out of the editor with Esc, to its row, and to the tree.
  await page.keyboard.press('Escape');
  await expect(row(page, 'accept-any-pin.js')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(region(page).locator(':focus')).toHaveCount(0);
  await row(page, 'accept-any-pin.js').click();
  await page.keyboard.press('F2');
  await expect(nameField(page)).toBeFocused();
  await page.keyboard.type('a/b');
  await page.keyboard.press('Enter');
  await expect(region(page).getByText(/^Not a name for a script/)).toBeVisible();
  await screen(page, 's5-05-wrong-name');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('pin');
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveText(['pin.js']);
  expect(readdirSync(folder)).toEqual(['pin.js']);

  // A name left by going to the editor: the keys stay there.
  await button(page, 'Rename').click();
  await page.keyboard.type('login');
  await editor(page, 'pin.js').click();
  await expect(rows(page)).toHaveText(['login.js']);
  await expect(editor(page, 'login.js')).toBeFocused();
  await row(page, 'login.js').click();
  await page.keyboard.press('F2');
  await page.keyboard.type('pin');
  await page.keyboard.press('Enter');
  await expect(row(page, 'pin.js')).toBeFocused();

  await region(page).getByRole('switch', { name: 'Load when attached' }).press('Space');
  await expect(row(page, 'pin.js')).toContainText('Off');

  const before = read(folder, 'pin.js');
  await row(page, 'pin.js').click();
  await page.keyboard.press('Delete');
  await expect(rows(page)).toHaveCount(0);
  await expect(region(page).getByText('pin.js deleted.')).toBeVisible();
  expect(readdirSync(folder)).toEqual([]);
  await screen(page, 's5-05-deleted');
  await button(page, 'Undo').click();
  await expect(row(page, 'pin.js')).toContainText('Off');
  expect(read(folder, 'pin.js')).toBe(before);

  // For another program, from its own folder.
  await app.evaluate(({ shell }) => {
    shell.showItemInFolder = (path) => {
      (globalThis as unknown as { shown: string }).shown = path;
    };
  });
  await button(page, 'Show the file, to edit it in another program').click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { shown?: string }).shown))
    .toBe(join(folder, 'pin.js'));

  // All of it in one file, with nothing beside it.
  await app.close();
  expect(scriptsOf(join(home, 'login.forja'))).toEqual({ 'pin.js': before });
  expect(readdirSync(home).filter((name) => name.includes('login'))).toEqual(['login.forja']);
});

test('adds the hook of a method to a new script, and to one that is there', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, ...SERVER }]);
  const { app, page, home } = await launch({ env: phone.env });
  await projectOpen(page);
  const folder = await saveAs(app, page, join(home, 'login.forja'));
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const java = code(page, 'Greeter.java');
  await expect(java).toBeFocused();
  await java.getByText('greet', { exact: true }).click({ button: 'right' });
  await screen(page, 's5-05-menu');
  await page.getByRole('menuitem', { name: 'Add Frida hook to script…' }).click();
  // The first one: there is nothing to choose.
  await expect(rows(page)).toHaveText(['Greeter-greet.js']);
  await expect(editor(page, 'Greeter-greet.js')).toBeFocused();
  await expect(editor(page, 'Greeter-greet.js')).toContainText('Java.use("com.forja.demo.Greeter")');
  const one = read(folder, 'Greeter-greet.js');
  await expect(region(page).getByText('frida-server ready')).toBeVisible();
  await screen(page, 's5-05-hook');

  await tabs(page).filter({ hasText: 'Greeter' }).click();
  await caretIn(java, 'greet');
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('add frida hook');
  await page.keyboard.press('Enter');
  const ask = page.getByRole('dialog', { name: 'Add the hook of greet to' });
  await expect(ask.getByRole('option')).toHaveText(['New script', 'Greeter-greet.js']);
  await expect(ask.getByRole('option', { name: 'New script' })).toBeFocused();
  await screen(page, 's5-05-choose');
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(java).toBeFocused();
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('add frida hook');
  await page.keyboard.press('Enter');
  await expect(ask.getByRole('option', { name: 'New script' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(editor(page, 'Greeter-greet.js')).toBeFocused();
  await expect.poll(() => read(folder, 'Greeter-greet.js')).toBe(`${one.trimEnd()}\n\n${one}`);
  // As if typed.
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(folder, 'Greeter-greet.js')).toBe(one);
  await app.close();

  // Also in one that has not been on screen since the project was opened.
  const again = await launch({ home, file: join(home, 'login.forja'), env: phone.env });
  await projectOpen(again.page);
  const code2 = code(again.page, 'Greeter.java');
  await caretIn(code2, 'greet');
  await again.page.keyboard.press('Control+Shift+P');
  await again.page.keyboard.type('add frida hook');
  await again.page.keyboard.press('Enter');
  await again.page.getByRole('option', { name: 'Greeter-greet.js' }).click();
  await expect(editor(again.page, 'Greeter-greet.js')).toBeFocused();
  await expect.poll(() => read(folder, 'Greeter-greet.js')).toBe(`${one.trimEnd()}\n\n${one}`);
  await again.page.keyboard.press('Control+z');
  await expect.poll(() => read(folder, 'Greeter-greet.js')).toBe(one);
});

test('a script changed outside is read again, asks if both changed, and has to be read', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, ...SERVER }]);
  const first = await launch({ env: phone.env });
  await projectOpen(first.page);
  const project = join(first.home, 'login.forja');
  const folder = await saveAs(first.app, first.page, project);
  await openFrida(first.page);
  await button(first.page, 'New script').click();
  await expect(nameField(first.page)).toBeFocused();
  await first.page.keyboard.type('mine');
  await first.page.keyboard.press('Enter');
  await expect(rows(first.page)).toHaveText(['mine.js']);
  await first.app.close();

  // Someone else gives the project back with one more script.
  const friend = 'Java.perform(function () {\n  send(Java.androidVersion);\n});\n';
  const given = JSON.parse(projectJson(project)) as { frida: { scripts: object[] } };
  given.frida.scripts.push({ id: 'friend', file: 'from-a-friend.js', enabled: true, createdAt: '2026-12-29T10:00:00.000Z' });
  writeProject(project, JSON.stringify(given), { ...scriptsOf(project), 'from-a-friend.js': friend });

  const { app, page } = await launch({ home: first.home, file: project, env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await expect(rows(page)).toHaveText(['mine.js', 'from-a-friend.jsReview first']);
  await row(page, 'from-a-friend.js').click();
  await expect(region(page).getByText('Read this script before you run it')).toBeVisible();
  await screen(page, 's5-05-review');
  expect(await violations(page)).toEqual([]);
  await button(page, 'I have read it').click();
  await expect(row(page, 'from-a-friend.js')).toHaveText('from-a-friend.js');

  // Another program, with Forja beside it: it shows by itself, and is to be read again.
  writeFileSync(join(folder, 'from-a-friend.js'), `${friend}// more\n`);
  await expect(editor(page, 'from-a-friend.js')).toContainText('// more');
  await expect(row(page, 'from-a-friend.js')).toContainText('Review first');
  await expect.poll(() => scriptsOf(project)['from-a-friend.js']).toBe(`${friend}// more\n`);

  await row(page, 'mine.js').click();
  await page.keyboard.press('Enter');
  await expect(editor(page, 'mine.js')).toBeFocused();
  await page.keyboard.press('Control+Home');
  // Both at once: typed, and written outside before it is saved.
  await page.keyboard.type('// typed here\n');
  writeFileSync(join(folder, 'mine.js'), '// written outside\n');
  await expect(row(page, 'mine.js')).toContainText('Changed twice');
  await expect(editor(page, 'mine.js')).toContainText('// typed here');
  expect(read(folder, 'mine.js')).toBe('// written outside\n');
  await screen(page, 's5-05-conflict');
  expect(await violations(page)).toEqual([]);

  // Closing now would lose what is typed: it is asked about.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = ((_: unknown, options: { detail: string }) => {
      (globalThis as unknown as { asked: string }).asked = options.detail;
      return Promise.resolve({ response: 1, checkboxChecked: false });
    }) as unknown as typeof dialog.showMessageBox;
  });
  await page.keyboard.press('Control+q');
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { asked?: string }).asked))
    .toBe('mine.js has changes that are not saved: another program changed it.');

  await button(page, 'Keep mine').click();
  await expect(row(page, 'mine.js')).toHaveText('mine.js');
  expect(read(folder, 'mine.js')).toMatch(/^\/\/ typed here\n/);

  rmSync(join(folder, 'mine.js'));
  await expect(row(page, 'mine.js')).toContainText('Missing');
  await expect(region(page).getByText('The file of this script is not there.')).toBeVisible();
  await screen(page, 's5-05-missing');
});
