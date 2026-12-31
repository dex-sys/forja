// Bookmarks (S3-04): put with Ctrl+F11 or the mouse, a flag left of the line's number in Java and
// smali, gone through with Alt+PageDown and Alt+PageUp, listed beside the notes, and kept.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretIn,
  caretLine,
  code,
  codeRegion,
  engineOf,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  TRACE_APK,
  type Forja,
} from './helpers';
import { writeProject } from './project-zip';

const flags = (page: Page) => codeRegion(page).locator('.cm-bookmarks .cm-bookmark');
const panel = (page: Page) => page.getByRole('region', { name: 'Bookmarks', exact: true });
const rows = (page: Page) => panel(page).locator('[role=row][data-key^="mark:"]');
/** The first row of the list, a class's: where the focus goes. */
const firstRow = (of: Locator) => of.locator('[role=row][data-key]').first();
const row = (page: Page, text: string) => rows(page).filter({ hasText: text });
const nameBox = (page: Page) => page.getByRole('dialog', { name: /^Name of the bookmark on / });
/** What the status bar says of the bookmark gone to. */
const said = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** The number of the line each flag is on. */
async function flagged(page: Page): Promise<string[]> {
  const tops = await flags(page).evaluateAll((all) =>
    all.map((f) => f.parentElement?.getBoundingClientRect().top ?? -99),
  );
  const numbers = await codeRegion(page)
    .locator('.cm-lineNumbers .cm-gutterElement:visible')
    .evaluateAll((all) =>
      all.map((e) => ({ top: e.getBoundingClientRect().top, text: e.textContent })),
    );
  return numbers.filter((n) => tops.some((t) => Math.abs(t - n.top) < 2)).map((n) => n.text);
}

/** A press on the flags' column, beside the line with `text`. */
async function pressGutter(page: Page, text: string): Promise<void> {
  const line = await codeRegion(page).locator('.cm-line', { hasText: text }).first().boundingBox();
  const column = await codeRegion(page).locator('.cm-bookmarks').boundingBox();
  if (!line || !column) throw new Error('No line or no column');
  await page.mouse.click(column.x + column.width / 2, line.y + line.height / 2);
}

async function greeter(page: Page) {
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  return editor;
}

const bookmark = (markId: string, node: string, offset?: number, name?: string) => ({
  id: markId,
  node,
  ...(offset !== undefined && { offset }),
  ...(name !== undefined && { name }),
  createdAt: '2026-12-24T10:00:00Z',
});

/** A project of the fixture APK with these bookmarks, opened in a fresh app. */
async function withBookmarks(
  forja: Forja,
  className: string,
  bookmarks: readonly object[],
): Promise<void> {
  const { app, page, apk, home } = forja;
  const path = join(home, 'given.forja');
  writeProject(
    path,
    JSON.stringify({
      format: 'forja-project',
      formatVersion: 1,
      createdWith: { app: '', jadx: '', protocol: '' },
      inputs: [
        {
          path: apk,
          sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
          size: statSync(apk).size,
        },
      ],
      renames: [],
      notes: [],
      bookmarks,
      ui: {
        tabs: [{ node: id(className), kind: 'class', name: className, view: 'java', fixed: true }],
        active: 0,
      },
    }),
  );
  await answerOpenDialog(app, path);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(code(page, `${className}.java`)).toBeVisible();
}

interface Handlers {
  readonly _invokeHandlers: Map<string, (...args: unknown[]) => unknown>;
}

/** The answers of `channel` wait until `letGo`. */
async function hold(app: ElectronApplication, channel: string): Promise<void> {
  await app.evaluate(({ ipcMain }, name) => {
    const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
    const real = handlers.get(name);
    if (!real) throw new Error(`No handler for ${name}`);
    const gate = new Promise<void>((done) => {
      Object.assign(globalThis, { letGo: done });
    });
    handlers.set(name, async (...args) => {
      await gate;
      return real(...args);
    });
  }, channel);
}
const letGo = (app: ElectronApplication) =>
  app.evaluate(() => {
    (globalThis as unknown as { letGo: () => void }).letGo();
  });

/** Renames `count`, of Greeter: jadx says above it what it was called, and what is below moves down. */
async function renameCount(page: Page, key = 'n'): Promise<void> {
  await page.keyboard.press(key);
  await expect(page.getByRole('dialog', { name: /^New name for / }).getByRole('textbox')).toBeFocused();
  await page.keyboard.type('tally');
  await page.keyboard.press('Enter');
}

test('a bookmark left before its code came is found after a rename that moves it (#212)', async ({
  launch,
}) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withBookmarks(forja, 'Report', [
    bookmark('a', `${id('Greeter')}->greet(Ljava/lang/String;)Ljava/lang/String;`),
  ]);
  const report = code(page, 'Report.java');
  await caretIn(report, 'count');
  await hold(app, 'code:class');
  await page.keyboard.press('Alt+PageDown');
  await expect(tabs(page).filter({ hasText: 'Greeter' })).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowLeft');
  await letGo(app);
  await expect(report).toBeFocused();
  await renameCount(page);
  await expect(report).toContainText('.tally');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(code(page, 'Greeter.java')).toContainText('tally');
  const line = codeRegion(page).locator('.cm-activeLine');
  await expect(line).toContainText('public String greet(');
});

test('and when the engine stops before it says where its line is', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withBookmarks(forja, 'Report', [
    bookmark('a', `${id('Greeter')}->greet(Ljava/lang/String;)Ljava/lang/String;`),
  ]);
  const report = code(page, 'Report.java');
  await caretIn(report, 'count');
  await hold(app, 'code:class');
  await page.keyboard.press('Alt+PageDown');
  await expect(tabs(page).filter({ hasText: 'Greeter' })).toHaveCount(1);
  await page.keyboard.press('Alt+ArrowLeft');
  await letGo(app);
  await expect(report).toBeFocused();
  await renameCount(page);
  await expect(report).toContainText('.tally');
  await hold(app, 'notes:places');
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(500);
  process.kill(await engineOf(app), 'SIGKILL');
  const restart = page.getByRole('button', { name: 'Restart engine' });
  await expect(restart).toBeVisible();
  await letGo(app);
  await page.waitForTimeout(300);
  await restart.click();
  await expect(code(page, 'Greeter.java')).toContainText('tally');
  const line = codeRegion(page).locator('.cm-activeLine');
  await expect(line).toContainText('public String greet(');
});

test('and when its code failed, and is asked again after the rename', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withBookmarks(forja, 'Report', [
    bookmark('a', `${id('Greeter')}->greet(Ljava/lang/String;)Ljava/lang/String;`),
  ]);
  await caretIn(code(page, 'Report.java'), 'count');
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
    const real = handlers.get('code:class');
    handlers.set('code:class', () => {
      if (real) handlers.set('code:class', real);
      return Promise.reject(new Error('Injected failure'));
    });
  });
  await page.keyboard.press('Alt+PageDown');
  const again = codeRegion(page).getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  const tree = page.getByRole('treegrid', { name: 'Classes' });
  const greeterRow = tree.getByRole('row', { name: /^Greeter/ });
  await greeterRow.press('ArrowRight');
  await tree.getByRole('row', { name: /^count/ }).focus();
  await renameCount(page, 'F2');
  await expect(tree.getByRole('row', { name: /^tally/ })).toBeVisible();
  await again.click();
  await expect(code(page, 'Greeter.java')).toContainText('tally');
  const line = codeRegion(page).locator('.cm-activeLine');
  await expect(line).toContainText('public String greet(');
});

test('with the keyboard: put, gone through, named, deleted, undone and there again', async ({
  launch,
}) => {
  const first = await launch();
  const { page } = first;
  const editor = await greeter(page);

  await caretIn(editor, 'concat');
  const line = await caretLine(page).innerText();
  const greeting = await codeRegion(page).locator('.cm-line.cm-activeLine').innerText();
  await editor.press('Control+F11');
  await expect(flags(page)).toHaveCount(1);
  await expect(flags(page)).toHaveAttribute('title', 'Bookmark');
  expect(await flagged(page)).toEqual([line]);
  await expect(codeRegion(page).getByRole('status')).toHaveText(`Bookmark added on line ${line}.`);
  await expect(editor).toBeFocused();
  await editor.press('Control+F11');
  await expect(flags(page)).toHaveCount(0);
  await expect(codeRegion(page).getByRole('status')).toHaveText(
    `Bookmark taken off line ${line}.`,
  );
  // Twice before the engine has answered the first: on and off again.
  await editor.press('Control+F11');
  await editor.press('Control+F11');
  await page.waitForTimeout(500);
  await expect(flags(page)).toHaveCount(0);
  await editor.press('Control+F11');
  await expect(flags(page)).toHaveCount(1);

  // A note on the same line: the two marks side by side.
  await editor.press(';');
  await page.keyboard.type('and a note too');
  await page.keyboard.press('Enter');
  await expect(codeRegion(page).locator('.cm-note')).toHaveCount(1);
  await screen(page, 's3-04-bookmarks');

  await page.keyboard.press('Control+Shift+s');
  const smali = code(page, 'Greeter.smali');
  await expect(smali).toBeVisible();
  await expect(flags(page)).toHaveCount(1);
  expect(await flagged(page)).toHaveLength(1);
  await screen(page, 's3-04-bookmarks-smali');
  await page.keyboard.press('Control+Shift+s');

  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  const main = code(page, 'MainActivity.java');
  await expect(main).toBeFocused();
  await caretIn(main, 'onStart');
  const other = await caretLine(page).innerText();
  await main.press('Control+F11');
  await expect(flags(page)).toHaveCount(1);

  await page.keyboard.press('Alt+PageDown');
  await expect(said(page, 'Bookmark 1 of 2')).toBeVisible();
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await expect(caretLine(page)).toHaveText(line);
  await page.keyboard.press('Alt+PageDown');
  await expect(said(page, 'Bookmark 2 of 2')).toBeVisible();
  await expect(main).toBeFocused();
  await expect(caretLine(page)).toHaveText(other);
  await page.keyboard.press('Alt+PageDown');
  await expect(said(page, 'Bookmark 1 of 2')).toBeVisible();
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await page.keyboard.press('Alt+PageUp');
  await expect(said(page, 'Bookmark 2 of 2')).toBeVisible();
  await expect(main).toBeFocused();

  await page.keyboard.press('Control+Shift+B');
  await expect(panel(page).getByRole('status')).toHaveText('2 bookmarks.');
  await expect(firstRow(panel(page))).toBeFocused();
  // Both classes have been on screen: their lines.
  await expect(rows(page).nth(0)).toContainText(greeting.trim().split('and a note')[0] ?? '');
  await expect(rows(page).nth(1)).toContainText('onStart()');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F2');
  await expect(nameBox(page)).toHaveAccessibleName('Name of the bookmark on Greeter.greet');
  await page.keyboard.type('the greeting');
  await screen(page, 's3-04-bookmarks-name');
  await page.keyboard.press('Enter');
  await expect(nameBox(page)).toBeHidden();
  await expect(row(page, 'the greeting')).toBeFocused();
  await expect(flags(page)).toHaveCount(1);
  await screen(page, 's3-04-bookmarks-panel');

  await page.keyboard.press('Enter');
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await expect(caretLine(page)).toHaveText(line);
  await expect(flags(page)).toHaveAttribute('title', 'Bookmark: the greeting');
  // Gone to from the panel: the keys go on from there.
  await page.keyboard.press('Alt+PageDown');
  await expect(said(page, 'Bookmark 2 of 2')).toBeVisible();
  // Before the focus goes to the list: the code takes it a moment after it is said.
  await expect(main).toBeFocused();

  await row(page, 'the greeting').focus();
  await page.keyboard.press('Delete');
  await expect(panel(page).getByRole('status')).toHaveText('1 bookmark.');
  await expect(rows(page).first()).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(panel(page).getByRole('status')).toHaveText('2 bookmarks.');
  await expect(row(page, 'the greeting')).toHaveCount(1);
  // The step before: the name. Then forward again.
  await page.keyboard.press('Control+z');
  await expect(row(page, 'the greeting')).toHaveCount(0);
  await page.keyboard.press('Control+Shift+Z');
  await expect(row(page, 'the greeting')).toHaveCount(1);

  // The notes' side, by its keys and back.
  await page.keyboard.press('Control+Shift+N');
  const notes = page.getByRole('region', { name: 'Notes', exact: true });
  await expect(notes.getByRole('status')).toHaveText('1 note.');
  await expect(firstRow(notes)).toBeFocused();
  await page.keyboard.press('Control+Shift+B');
  await expect(firstRow(panel(page))).toBeFocused();
  await page.keyboard.press('Control+Shift+B');
  await expect(panel(page)).toBeHidden();
  await expect(codeRegion(page).locator('.cm-content')).toBeFocused();
  await first.app.close();

  const again = await launch({ home: first.home });
  await projectOpen(again.page);
  await expect(code(again.page, 'MainActivity.java')).toBeVisible();
  await expect(flags(again.page)).toHaveCount(1);
  // Before the panel has ever been open: it asks for what it needs.
  await code(again.page, 'MainActivity.java').focus();
  await again.page.keyboard.press('Alt+PageDown');
  await expect(said(again.page, 'Bookmark 1 of 2')).toBeVisible();
  await expect(code(again.page, 'Greeter.java')).toBeFocused();
  await expect(flags(again.page)).toHaveAttribute('title', 'Bookmark: the greeting');
});

test('with the mouse: the flags’ column, the menus and the panel', async ({ launch }) => {
  const { page } = await launch();
  const editor = await greeter(page);

  await pressGutter(page, 'concat');
  await expect(flags(page)).toHaveCount(1);
  await expect(editor).toBeFocused();
  await pressGutter(page, 'concat');
  await expect(flags(page)).toHaveCount(0);
  // Under the code there is no line to mark.
  const column = await codeRegion(page).locator('.cm-bookmarks').boundingBox();
  const last = await codeRegion(page).locator('.cm-line').last().boundingBox();
  if (!column || !last) throw new Error('No column or no line');
  await page.mouse.click(column.x + column.width / 2, last.y + last.height + 60);
  // Its closing brace goes with the statement before it, whose flag is not taken off there.
  await pressGutter(page, 'concat');
  await expect(flags(page)).toHaveCount(1);
  const marked = await flagged(page);
  const brace = String(Number(marked[0]) + 1);
  await expect(codeRegion(page).locator('.cm-line').nth(Number(brace) - 1)).toHaveText(/^ {4}\}$/);
  await editor.press('Control+Home');
  for (let n = 1; n < Number(brace); n++) await editor.press('ArrowDown');
  await editor.press('Control+F11');
  await expect(codeRegion(page)).toContainText('which already has a bookmark');
  expect(await flagged(page)).toEqual(marked);
  await pressGutter(page, 'concat');
  await expect(flags(page)).toHaveCount(0);

  const statement = editor.getByText('concat', { exact: true });
  await statement.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add bookmark' }).click();
  await expect(flags(page)).toHaveCount(1);
  await expect(editor).toBeFocused();
  await statement.click({ button: 'right' });
  await screen(page, 's3-04-bookmarks-menu');
  await page.getByRole('menuitem', { name: 'Remove bookmark' }).click();
  await expect(flags(page)).toHaveCount(0);
  await expect(editor).toBeFocused();

  const menu = async (name: string, item: string) => {
    await page.getByRole('menubar').getByRole('menuitem', { name }).click();
    await page.getByRole('menu', { name }).getByRole('menuitem', { name: item }).click();
  };
  await editor.getByText('brand', { exact: true }).click();
  await menu('Edit', 'Add bookmark');
  await expect(flags(page)).toHaveCount(1);
  await menu('Edit', 'Remove bookmark');
  await expect(flags(page)).toHaveCount(0);
  await menu('Edit', 'Undo the last bookmark change');
  await expect(flags(page)).toHaveCount(1);
  await menu('Edit', 'Redo the bookmark change');
  await expect(flags(page)).toHaveCount(0);
  await menu('Edit', 'Undo the last bookmark change');
  // The menu acts once it has gone: a press before that would be the one undone.
  await expect(flags(page)).toHaveCount(1);
  await pressGutter(page, 'concat');
  await expect(flags(page)).toHaveCount(2);

  await menu('Go', 'Next bookmark');
  await expect(said(page, 'Bookmark 1 of 2')).toBeVisible();
  await menu('Go', 'Previous bookmark');
  await expect(said(page, 'Bookmark 2 of 2')).toBeVisible();

  await menu('View', 'Bookmarks panel');
  await expect(panel(page).getByRole('status')).toHaveText('2 bookmarks.');
  // The other side by its button, which keeps the focus.
  await panel(page).getByRole('radio', { name: 'Notes' }).click();
  const notes = page.getByRole('region', { name: 'Notes', exact: true });
  await expect(notes).toContainText('No notes yet.');
  await expect(notes.getByRole('radio', { name: 'Notes' })).toBeFocused();
  await notes.getByRole('radio', { name: 'Bookmarks' }).click();
  await expect(panel(page).getByRole('radio', { name: 'Bookmarks' })).toBeFocused();

  // A name half written when the panel turns to the other side is not lost.
  const naming = () =>
    rows(page).getByRole('button', { name: 'Name the bookmark on Greeter.brand' }).click();
  await naming();
  await nameBox(page).getByRole('textbox').fill('half written');
  await page.keyboard.press('Control+Shift+N');
  await expect(nameBox(page)).toBeHidden();
  await page.keyboard.press('Control+Shift+B');
  await expect(row(page, 'half written')).toHaveCount(1);
  await row(page, 'half written')
    .getByRole('button', { name: 'Name the bookmark on Greeter.brand' })
    .click();
  await nameBox(page).getByRole('textbox').fill('the look-alike');
  await nameBox(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'the look-alike')).toHaveCount(1);
  await panel(page).getByRole('textbox', { name: 'Filter bookmarks' }).fill('look-al');
  await expect(rows(page)).toHaveCount(1);
  await panel(page).getByRole('textbox', { name: 'Filter bookmarks' }).fill('nothing like it');
  await expect(panel(page)).toContainText('No bookmark matches');
  await panel(page).getByRole('textbox', { name: 'Filter bookmarks' }).fill('');
  await row(page, 'the look-alike')
    .getByRole('button', { name: 'Delete the bookmark on Greeter.brand' })
    .click();
  await expect(flags(page)).toHaveCount(1);
  await panel(page).getByRole('button', { name: 'Close bookmarks panel' }).click();
  await expect(panel(page)).toBeHidden();
});

test('bookmarks of a project file: text as text, what Java does not write, what is gone', async ({
  launch,
}) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  const greet = `${id('Greeter')}->greet(Ljava/lang/String;)Ljava/lang/String;`;
  await withBookmarks(forja, 'Greeter', [
    // Its iget, which Java does not write.
    bookmark('a', greet, 0, '<img src=x onerror=alert(1)>'),
    bookmark('b', `${id('Greeter')}->brand()Ljava/lang/String;`, undefined, 'safe\u202Eexe.txt'),
    bookmark('c', `${id('Gone')}->m()V`),
    bookmark('d', `${id('LongList')}->step05()Ljava/lang/String;`),
    { id: 'b1' },
  ]);
  await expect(flags(page)).toHaveCount(2);
  const nearest = codeRegion(page).locator('.cm-bookmark-nearest');
  await expect(nearest).toHaveAttribute(
    'title',
    /^Bookmark: <img src=x onerror=alert\(1\)>\nThis view does not write that line\./,
  );
  await expect(codeRegion(page).locator('[title*="safeU+202Eexe.txt"]')).toHaveCount(1);
  await screen(page, 's3-04-bookmarks-nearest');
  // A press there marks the line itself, and leaves the one of the smali.
  await pressGutter(page, 'this.count++');
  await expect(nearest).toHaveCount(0);
  await expect(flags(page)).toHaveCount(2);
  await pressGutter(page, 'this.count++');
  await expect(nearest).toHaveCount(1);

  await page.keyboard.press('Control+Shift+B');
  await expect(panel(page)).toContainText('<img src=x onerror=alert(1)>');
  await expect(panel(page)).toContainText('safeU+202Eexe.txt');
  await expect(panel(page)).toContainText('Not in this APK');
  await expect(page.locator('img[src=x]')).toHaveCount(0);
  await expect(panel(page).getByRole('status')).toHaveText(
    '4 bookmarks. 1 entry of the file is not a bookmark; it is kept as it is.',
  );
  // Never on screen: its member alone, and it is not decompiled to fill the row.
  await expect(row(page, 'step05')).toHaveText('step05()');
  await screen(page, 's3-04-bookmarks-hostile');

  // What the APK does not have is not one of those gone through.
  await code(page, 'Greeter.java').focus();
  await page.keyboard.press('Alt+PageUp');
  await expect(said(page, 'Bookmark 3 of 3')).toBeVisible();
  await expect(code(page, 'LongList.java')).toBeFocused();
  // Now it has been on screen.
  await expect(row(page, 'step05')).toContainText('public static String step05()');
});

test('a late answer marks nothing in another project, and takes nobody anywhere', async ({
  launch,
}) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withBookmarks(forja, 'Greeter', [
    bookmark('a', `${id('LongList')}->step05()Ljava/lang/String;`),
  ]);
  const editor = code(page, 'Greeter.java');

  // Gone through, and another class opened before the names are known.
  await hold(app, 'notes:describe');
  await editor.focus();
  await page.keyboard.press('Alt+PageDown');
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await letGo(app);
  await page.waitForTimeout(1_000);
  await expect(code(page, 'MainActivity.java')).toBeFocused();

  await openFromFilter(page, 'Greeter', id('Greeter'));
  // What the line is on cannot be asked: it is said, and nothing is marked.
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
    const real = handlers.get('notes:anchor');
    if (!real) throw new Error('No handler');
    handlers.set('notes:anchor', () => {
      handlers.set('notes:anchor', real);
      return Promise.reject(new Error('Injected failure'));
    });
  });
  await caretIn(editor, 'count', 1);
  await editor.press('Control+F11');
  await expect(codeRegion(page)).toContainText('The bookmark could not be put');
  await expect(flags(page)).toHaveCount(0);

  await hold(app, 'notes:anchor');
  await caretIn(editor, 'count', 1);
  await editor.press('Control+F11');
  await answerOpenDialog(app, TRACE_APK);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('banner')).toContainText('forja-trace.apk');
  await projectOpen(page);
  await letGo(app);
  await page.waitForTimeout(1_000);
  await page.keyboard.press('Control+Shift+B');
  // With no class open the panel is there all the same.
  await expect(panel(page)).toContainText('No bookmarks yet.');
});

test('a full project says so, and still takes one off', async ({ launch }) => {
  test.slow();
  const forja = await launch({ open: false });
  const { page } = forja;
  await withBookmarks(
    forja,
    'Greeter',
    Array.from({ length: 10_000 }, (_, i) =>
      bookmark(String(i), `${id('LongList')}->step05()Ljava/lang/String;`, i),
    ),
  );
  const editor = code(page, 'Greeter.java');
  await caretIn(editor, 'count', 1);
  await editor.press('Control+F11');
  await expect(codeRegion(page).getByRole('status').filter({ hasText: '10,000' })).toContainText(
    'This project has 10,000 bookmarks',
  );
  await expect(flags(page)).toHaveCount(0);
  await screen(page, 's3-04-bookmarks-full');
});

test('a class with 1,000 bookmarks stays quick', async ({ launch }, info) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  const step = (i: number) =>
    `${id('LongList')}->step${String((i % 60) + 1).padStart(2, '0')}()Ljava/lang/String;`;
  await withBookmarks(
    forja,
    'LongList',
    // Real places and made-up addresses: 1,000 of them, many on one line.
    Array.from({ length: 1000 }, (_, i) =>
      bookmark(String(i), step(i), i < 60 ? undefined : i, `mark number ${String(i)}`),
    ),
  );
  await expect(flags(page).first()).toBeVisible();
  // The trace of the tests copies the page after each action, in the page: not the app's work.
  await forja.app.context().tracing.stop();
  await page.evaluate(() => {
    const long: number[] = [];
    Object.assign(window, { long });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push(Math.round(e.duration));
    }).observe({ type: 'longtask' });
  });
  const longTasks = () =>
    page.evaluate(() => (window as unknown as { long: number[] }).long.splice(0));
  const measured: Record<string, number[]> = {};
  const quiet = () => page.waitForTimeout(700);
  const measure = async (what: string, key: string) => {
    await quiet();
    await longTasks();
    await page.keyboard.press(key);
    await quiet();
    (measured[what] ??= []).push(...(await longTasks()));
  };

  const editor = code(page, 'LongList.java');
  await editor.press('Control+End');
  await editor.press('Control+Home');
  for (let i = 0; i < 6; i++) await measure('scrolling', 'PageDown');
  await editor.press('Control+Home');
  await caretIn(editor, 'step02');
  for (let i = 0; i < 4; i++) await measure('toggling', 'Control+F11');
  await measure('undoing', 'Control+z');
  await measure('next', 'Alt+PageDown');
  await measure('next', 'Alt+PageDown');
  await measure('previous', 'Alt+PageUp');
  await measure('panel', 'Control+Shift+B');
  await expect(panel(page).getByRole('status')).toHaveText(/(999|1,?000) bookmarks\./);
  // With the panel open and all its rows in, each change goes through them.
  await page.waitForTimeout(2_000);
  await caretIn(editor, 'step02');
  for (let i = 0; i < 4; i++) await measure('toggling with the panel', 'Control+F11');
  await measure('next with the panel', 'Alt+PageDown');
  await info.attach('long-tasks', { body: JSON.stringify(measured), contentType: 'application/json' });
  console.log('long tasks (ms) with 1,000 bookmarks:', JSON.stringify(measured));
  // The budget is 50 ms; the machine is shared, so only what is far from it fails here.
  expect(Math.max(0, ...Object.values(measured).flat())).toBeLessThan(200);
});
