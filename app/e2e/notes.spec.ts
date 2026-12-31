// Notes on the code (S3-05): written with ";" or the mouse, drawn on their line in Java and smali,
// listed in their panel, and there when Forja opens again.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretIn,
  caretLine,
  code,
  codeRegion,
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
import { projectJson, writeProject } from './project-zip';

const box = (page: Page) => page.getByRole('dialog', { name: /^Note on / });
const field = (page: Page) => box(page).getByRole('textbox');
const drawn = (page: Page) => codeRegion(page).locator('.cm-note');
/** The line of code that shows a note with `text`. */
const lineOf = (page: Page, text: string) =>
  codeRegion(page)
    .locator('.cm-line')
    .filter({ has: page.locator('.cm-note', { hasText: text }) });
const panel = (page: Page) => page.getByRole('region', { name: 'Notes', exact: true });
const row = (page: Page, text: string) => panel(page).getByRole('row').filter({ hasText: text });

async function greeter(page: Page) {
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  return editor;
}

/** A project of the fixture APK with these notes, opened in a fresh app. */
async function withNotes(
  forja: Forja,
  className: string,
  notes: readonly object[],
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
      notes,
      bookmarks: [],
      ui: {
        tabs: [
          { node: id(className), kind: 'class', name: className, view: 'java', fixed: true },
        ],
        active: 0,
      },
    }),
  );
  await answerOpenDialog(app, path);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(code(page, `${className}.java`)).toBeVisible();
}

const note = (noteId: string, node: string, text: string, offset?: number) => ({
  id: noteId,
  node,
  ...(offset !== undefined && { offset }),
  text,
  createdAt: '2026-12-24T10:00:00Z',
  updatedAt: '2026-12-24T10:00:00Z',
});

test('with the keyboard: written, edited, undone, in smali, and there again', async ({ launch }) => {
  const first = await launch();
  const { page } = first;
  const editor = await greeter(page);

  await caretIn(editor, 'concat');
  const line = await caretLine(page).innerText();
  await editor.press(';');
  await expect(box(page)).toHaveAccessibleName('Note on Greeter.greet');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('checks the name');
  await screen(page, '31-1-box');
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeHidden();
  await expect(drawn(page)).toHaveText('checks the name');
  await expect(lineOf(page, 'checks the name')).toContainText('concat');
  // Its line is as tall as the others: the code under it does not move.
  const heights = await editor
    .locator('.cm-line')
    .evaluateAll((lines) => lines.map((l) => l.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  await expect(editor).toBeFocused();
  await expect(caretLine(page)).toHaveText(line);

  // As a Spanish keyboard types it: with Shift. The line has a note: it is that one.
  await page.keyboard.down('Shift');
  await page.keyboard.press(';');
  await page.keyboard.up('Shift');
  await expect(field(page)).toHaveValue('checks the name');
  await page.keyboard.type(' twice');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('and logs it');
  await page.keyboard.press('Enter');
  await expect(drawn(page)).toHaveText('checks the name twice…');
  await expect(drawn(page)).toHaveAttribute('title', 'checks the name twice\nand logs it');

  // Typed at once, before the box may be there: it is the box's, not the code's.
  await editor.press(';');
  await page.keyboard.type(' zzz');
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(drawn(page)).toHaveText('checks the name twice…');

  await editor.press(';');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(box(page).getByRole('button', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(drawn(page)).toHaveCount(0);
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(drawn(page)).toHaveText('checks the name twice…');
  await page.keyboard.press('Control+Shift+Z');
  await expect(drawn(page)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(drawn(page)).toHaveCount(1);
  await screen(page, '31-2-java');

  // Keys that come before the engine has said what the line is on: sent in one go, so they do.
  await caretIn(editor, 'count');
  await editor.evaluate((el) => {
    for (const key of [';', 'h', 'i']) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true }));
    }
  });
  await expect(field(page)).toHaveValue('hi');
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
  await expect(drawn(page)).toHaveCount(1);
  await caretIn(editor, 'concat');

  await page.keyboard.press('Control+Shift+s');
  const smali = code(page, 'Greeter.smali');
  await expect(smali).toBeVisible();
  // The statement's own instruction: what it returns was computed above.
  await expect(lineOf(page, 'checks the name')).toContainText('return-object');
  // A line of smali Java does not write: its note is on the statement it is part of.
  await caretIn(smali, 'iget');
  await smali.press(';');
  await page.keyboard.type('reads it first');
  await page.keyboard.press('Enter');
  await expect(lineOf(page, 'reads it first')).toContainText('iget');
  await screen(page, '31-3-smali');
  await page.keyboard.press('Control+Shift+s');
  await expect(drawn(page)).toHaveCount(2);
  const nearest = codeRegion(page).locator('.cm-note-nearest');
  await expect(nearest).toHaveText('reads it first');
  await expect(lineOf(page, 'reads it first')).toContainText('count++');
  await expect(nearest).toHaveAttribute('title', /^This view does not write that line\./);
  await screen(page, '31-4-nearest');

  // Saved and quit at once: nothing to wait for. On a line with a note drawn there, it is that one.
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await expect(field(page)).toHaveValue('reads it first');
  await page.keyboard.type('. Last words');
  await page.keyboard.press('Enter');
  await first.app.close();

  const again = await launch({ home: first.home });
  await projectOpen(again.page);
  await expect(code(again.page, 'Greeter.java')).toBeVisible();
  await expect(drawn(again.page)).toHaveCount(2);
  await expect(codeRegion(again.page)).toContainText('Last words');

  // The panel.
  await again.page.keyboard.press('Control+Shift+N');
  await expect(panel(again.page).getByRole('status')).toHaveText('2 notes.');
  await expect(row(again.page, 'greet(String)')).toHaveCount(2);
  await expect(panel(again.page).locator('[role=row][data-key]').first()).toBeFocused();
  await screen(again.page, '31-5-panel');
  // By address: the one on the iget, which only smali writes, then the one on the return.
  await again.page.keyboard.press('ArrowDown');
  await again.page.keyboard.press('F2');
  await expect(field(again.page)).toBeFocused();
  await again.page.keyboard.type(' (seen)');
  await screen(again.page, '31-6-panel-edit');
  await again.page.keyboard.press('Enter');
  await expect(box(again.page)).toBeHidden();
  await expect(row(again.page, '(seen)')).toBeFocused();
  await again.page.keyboard.press('ArrowDown');
  await again.page.keyboard.press('Enter');
  await expect(code(again.page, 'Greeter.java')).toBeFocused();
  await expect(caretLine(again.page)).toHaveText(line);
  // Not exact in Java: the jump is to smali.
  await row(again.page, '(seen)').focus();
  await again.page.keyboard.press('Enter');
  await expect(code(again.page, 'Greeter.smali')).toBeFocused();
  await expect(codeRegion(again.page).locator('.cm-line.cm-activeLine')).toContainText('iget');
  await again.page.keyboard.press('Control+Shift+s');
  await expect(code(again.page, 'Greeter.java')).toBeVisible();

  await row(again.page, '(seen)').focus();
  await again.page.keyboard.press('Delete');
  await expect(panel(again.page).getByRole('status')).toHaveText('1 note.');
  await again.page.keyboard.press('Control+z');
  await expect(panel(again.page).getByRole('status')).toHaveText('2 notes.');
  await row(again.page, '(seen)').focus();
  await again.page.keyboard.press('Escape');
  await expect(code(again.page, 'Greeter.java')).toBeFocused();
  await again.page.keyboard.press('Control+Shift+N');
  await expect(panel(again.page)).toBeHidden();
});

test('with the mouse: the context menu, the note, the menus and the panel', async ({ launch }) => {
  const { page } = await launch();
  const editor = await greeter(page);
  const statement = editor.getByText('concat', { exact: true });

  await statement.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add a note…' }).click();
  await expect(field(page)).toBeFocused();
  await field(page).fill('from the menu');
  await box(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawn(page)).toHaveText('from the menu');
  await expect(editor).toBeFocused();

  await drawn(page).click();
  await expect(field(page)).toHaveValue('from the menu');
  await expect(box(page).getByRole('button', { name: 'Delete' })).toBeVisible();
  // Nothing new in it: a click elsewhere closes it.
  await page.getByRole('banner').click();
  await expect(box(page)).toBeHidden();

  // With something new, a stray click loses nothing, and the code takes none of it.
  await statement.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Edit the note…' }).click();
  await field(page).fill('not saved yet');
  await editor.getByText('brand', { exact: true }).click();
  await expect(field(page)).toBeFocused();
  await page.getByRole('banner').click();
  await expect(field(page)).toHaveValue('not saved yet');
  await box(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawn(page)).toHaveText('not saved yet');

  const menu = async (name: string, item: string) => {
    await page.getByRole('menubar').getByRole('menuitem', { name }).click();
    await page.getByRole('menu', { name }).getByRole('menuitem', { name: item }).click();
  };
  await editor.getByText('brand', { exact: true }).click();
  await menu('Edit', 'Add a note…');
  await field(page).fill('looks like a bank');
  await box(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawn(page)).toHaveCount(2);
  await menu('Edit', 'Undo the last note change');
  await expect(drawn(page)).toHaveCount(1);
  await menu('Edit', 'Redo the note change');
  await expect(drawn(page)).toHaveCount(2);

  await menu('View', 'Notes panel');
  await expect(panel(page).getByRole('status')).toHaveText('2 notes.');
  await editor.getByText('class', { exact: true }).click();
  await row(page, 'bank').click();
  await row(page, 'bank').dblclick();
  await expect(editor).toBeFocused();
  await expect(lineOf(page, 'bank')).toHaveClass(/cm-activeLine/);
  await row(page, 'bank').getByRole('button', { name: 'Edit the note on Greeter.brand' }).click();
  await field(page).fill('edited in the panel');
  await box(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawn(page).filter({ hasText: 'edited in the panel' })).toBeVisible();
  await row(page, 'edited').getByRole('button', { name: 'Delete the note on Greeter.brand' }).click();
  await expect(drawn(page)).toHaveCount(1);
  await panel(page).getByRole('textbox', { name: 'Filter notes' }).fill('nothing like it');
  await expect(panel(page)).toContainText('No note matches');
  await panel(page).getByRole('button', { name: 'Close notes panel' }).click();
  await expect(panel(page)).toBeHidden();

  // One panel at a time: the usages take its place.
  await menu('View', 'Notes panel');
  await caretIn(editor, 'greet');
  await editor.press('Shift+F12');
  await expect(page.getByRole('region', { name: 'Usages' })).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('a note from a project file is painted as text, whatever it holds', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  const greet = `${id('Greeter').slice(0, -1)};->greet(Ljava/lang/String;)Ljava/lang/String;`;
  await withNotes(forja, 'Greeter', [
    note('a', greet, '<img src=x onerror=alert(1)>'),
    note('b', `${id('Greeter')}->brand()Ljava/lang/String;`, 'safe\u202Eexe.txt\u200B end'),
    note('c', `${id('Gone')}->m()V`, 'of another version'),
    { id: 'n1' },
  ]);
  await expect(drawn(page)).toHaveCount(2);
  await expect(codeRegion(page)).toContainText('<img src=x onerror=alert(1)>');
  await expect(codeRegion(page)).toContainText('safeU+202Eexe.txtU+200B end');
  await expect(page.locator('img[src=x]')).toHaveCount(0);
  await screen(page, '31-7-hostile');

  await page.keyboard.press('Control+Shift+N');
  await expect(panel(page)).toContainText('<img src=x onerror=alert(1)>');
  await expect(panel(page)).toContainText('safeU+202Eexe.txtU+200B end');
  await expect(panel(page)).toContainText('Not in this APK');
  await expect(panel(page).getByRole('status')).toHaveText(
    '3 notes. 1 entry of the file is not a note; it is kept as it is.',
  );
  await screen(page, '31-8-hostile-panel');
});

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

/** `channel` fails the first `times` it is asked with `text` among what it is asked. */
async function failing(
  app: ElectronApplication,
  channel: string,
  text: string,
  times: number,
): Promise<void> {
  await app.evaluate(
    ({ ipcMain }, { name, wanted, count }) => {
      const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
      const real = handlers.get(name);
      if (!real) throw new Error(`No handler for ${name}`);
      let left = count;
      handlers.set(name, (event, ...args) => {
        if (left <= 0 || !JSON.stringify(args).includes(wanted)) return real(event, ...args);
        left--;
        return Promise.reject(new Error('Injected failure'));
      });
    },
    { name: channel, wanted: text, count: times },
  );
}

test('what is being written is kept when Forja closes or reads the project again', async ({
  launch,
}) => {
  const first = await launch();
  const editor = await greeter(first.page);
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await expect(field(first.page)).toBeFocused();
  await first.page.keyboard.type('half written');
  await first.app.close();

  const again = await launch({ home: first.home, open: false });
  const { app, page } = again;
  const greet = `${id('Greeter').slice(0, -1)};->greet(Ljava/lang/String;)Ljava/lang/String;`;
  await answerOpenDialog(app, again.apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(drawn(page)).toHaveText('half written');

  // A project file changed by something else, with a box open: "Reload it".
  await withNotes(again, 'Greeter', [note('a', greet, 'from the file')]);
  await expect(drawn(page)).toHaveText('from the file');
  await app.evaluate(({ dialog }) => {
    const answer = new Promise<void>((done) => {
      Object.assign(globalThis, { letGo: done, asked: 0 });
    });
    dialog.showMessageBox = async () => {
      (globalThis as unknown as { asked: number }).asked++;
      await answer;
      return { response: 0, checkboxChecked: false };
    };
  });
  const path = join(again.home, 'given.forja');
  const file = JSON.parse(projectJson(path)) as { notes: object[] };
  file.notes.push(note('b', `${id('Greeter')}->brand()Ljava/lang/String;`, 'by a colleague'));
  writeProject(path, JSON.stringify(file));
  const code2 = code(page, 'Greeter.java');
  await caretIn(code2, 'count', 1);
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { asked: number }).asked), {
      timeout: 15_000,
    })
    .toBe(1);
  await code2.press(';');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('mine too');
  await letGo(app);
  await expect(lineOf(page, 'by a colleague')).toHaveCount(1);
  if (await box(page).isVisible()) await field(page).press('Enter');
  await expect(lineOf(page, 'mine too')).toContainText('count++');
  await expect(drawn(page)).toHaveCount(3);
  await expect.poll(() => projectJson(path), { timeout: 15_000 }).toContain('mine too');
});

test('an open box keeps its text and lets the keys of the app work', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  const of = (name: string) => `${id('Greeter')}->${name}`;
  await withNotes(forja, 'Greeter', [
    note('a', of('greet(Ljava/lang/String;)Ljava/lang/String;'), 'the first'),
    note('b', of('brand()Ljava/lang/String;'), 'the second'),
  ]);
  await expect(drawn(page)).toHaveCount(2);

  // Another note of the panel, with this one changed: this one is saved.
  await page.keyboard.press('Control+Shift+N');
  await expect(row(page, 'the first')).toBeVisible();
  await row(page, 'the first').focus();
  await page.keyboard.press('F2');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(', changed');
  await row(page, 'the second').getByRole('button', { name: /^Edit the note on/ }).click();
  await expect(field(page)).toHaveValue('the second');
  await expect(row(page, 'the first, changed')).toBeVisible();
  // Deleted from its row with its box open: it does not come back.
  await page.keyboard.type(' too');
  await row(page, 'the second').getByRole('button', { name: /^Delete the note on/ }).click();
  await expect(box(page)).toBeHidden();
  await expect(panel(page).getByRole('status')).toHaveText('1 note.');

  // The box is not a dialog over the app: its shortcuts go on, and the text waits.
  const editor = code(page, 'Greeter.java');
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('waiting');
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByRole('textbox', { name: 'Search for' })).toBeFocused();
  await page.keyboard.press('Control+Tab');
  await expect(editor).toBeVisible();
  await expect(field(page)).toHaveValue('waiting');
  await field(page).press('Enter');
  await expect(lineOf(page, 'waiting')).toContainText('count++');
});

test('a note that is slow to find does not take the user back to it', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withNotes(forja, 'Greeter', [
    note('a', `${id('LongList')}->step05()Ljava/lang/String;`, 'far away'),
  ]);
  await page.keyboard.press('Control+Shift+N');
  await expect(row(page, 'far away')).toBeVisible();
  await hold(app, 'notes:places');
  await row(page, 'far away').focus();
  await page.keyboard.press('Enter');
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await letGo(app);
  await page.waitForTimeout(1_000);
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(code(page, 'Greeter.java')).toBeVisible();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(code(page, 'MainActivity.java')).toBeVisible();
});

test('the panel does not take the focus from a row the user is on already', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  await withNotes(forja, 'Greeter', [note('a', id('Greeter'), 'the first')]);
  // Frames that take their time, as in a busy window.
  await page.evaluate(() => {
    const real = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) =>
      real(() => window.setTimeout(() => { f(performance.now()); }, 200));
  });
  await page.keyboard.press('Control+Shift+N');
  const mine = row(page, 'the first');
  await mine.focus();
  await page.waitForTimeout(800);
  await expect(mine).toBeFocused();
});

test('what the engine cannot answer about a note is said, and loses none', async ({ launch }) => {
  const forja = await launch({ open: false });
  const { app, page } = forja;
  const greet = `${id('Greeter')}->greet(Ljava/lang/String;)Ljava/lang/String;`;
  await failing(app, 'notes:describe', 'greet', 1);
  // Its iget, which Java does not write.
  await withNotes(forja, 'Greeter', [note('a', greet, 'reads it first', 0)]);
  await expect(drawn(page)).toHaveCount(1);
  await page.keyboard.press('Control+Shift+N');
  await expect(panel(page).getByRole('alert')).toContainText('could not be read');
  await panel(page).getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, 'reads it first')).toBeVisible();

  // No smali: the Java statement it is part of is still somewhere to go.
  await failing(app, 'notes:places', 'smali', 1);
  await row(page, 'reads it first').focus();
  await page.keyboard.press('Enter');
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await expect(caretLine(page)).toHaveText('12');

  // What the line is on fails: the note goes on the class, and the box says so.
  const editor = code(page, 'Greeter.java');
  await failing(app, 'notes:anchor', 'Greeter', 1);
  await caretIn(editor, 'concat');
  await editor.press(';');
  await page.keyboard.type('not lost');
  await expect(box(page)).toHaveAccessibleName('Note on Greeter');
  await expect(field(page)).toHaveValue('not lost');
  await page.keyboard.press('Escape');
});

test('keys typed elsewhere while a box is on its way are not the note’s', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  await hold(app, 'notes:anchor');
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await page.keyboard.press('Control+f');
  const find = page.getByRole('textbox', { name: 'Find' });
  await expect(find).toBeFocused();
  await page.keyboard.type('Hello');
  await expect(find).toHaveValue('Hello');
  await letGo(app);
  await page.waitForTimeout(500);
  await expect(box(page)).toBeHidden();
  await expect(find).toBeFocused();
  await page.keyboard.press('Escape');

  // Typed for the note, and then another class before the box could come: it is a note there.
  await hold(app, 'notes:anchor');
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await page.keyboard.type('typed in time');
  await tabs(page).filter({ hasText: 'MainActivity' }).click();
  await expect(code(page, 'MainActivity.java')).toBeVisible();
  await letGo(app);
  await tabs(page).filter({ hasText: 'Greeter' }).click();
  await expect(lineOf(page, 'typed in time')).toContainText('count++');
});

test('a note typed and entered before its box can open is kept', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await hold(app, 'notes:anchor');
  await caretIn(editor, 'concat');
  await editor.press(';');
  await page.keyboard.type('at once');
  await page.keyboard.press('Enter');
  // Entered: these keys are the code's again, not the note's.
  await page.keyboard.press('ArrowUp');
  await letGo(app);
  await expect(lineOf(page, 'at once')).toContainText('concat');
  await expect(codeRegion(page).locator('.cm-note')).toHaveText('at once');
  await expect(box(page)).toBeHidden();
  await expect(editor).toBeFocused();
});

test('one project’s notes are never another’s, and a full one says so', async ({ launch }) => {
  test.slow();
  const forja = await launch({ open: false });
  const { app, page } = forja;
  await withNotes(
    forja,
    'Greeter',
    Array.from({ length: 10_000 }, (_, i) =>
      note(String(i), `${id('LongList')}->step05()Ljava/lang/String;`, `number ${String(i)}`),
    ),
  );
  const editor = code(page, 'Greeter.java');
  await caretIn(editor, 'count', 1);
  await editor.press(';');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('one too many');
  await page.keyboard.press('Enter');
  await expect(box(page).getByRole('alert')).toContainText('10,000 notes');
  await expect(field(page)).toHaveValue('one too many');
  await screen(page, '31-9-full');
  await page.keyboard.press('Escape');

  // The next project's own work never comes: its notes are not these.
  await app.evaluate(({ ipcMain }) => {
    (ipcMain as unknown as Handlers)._invokeHandlers.set('project:work', () =>
      Promise.resolve(null),
    );
  });
  await answerOpenDialog(app, TRACE_APK);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('banner')).toContainText('forja-trace.apk');
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+N');
  await page.waitForTimeout(500);
  await expect(panel(page)).toBeHidden();
});

test('a class with 1,000 notes stays quick', async ({ launch }, info) => {
  const forja = await launch({ open: false });
  const { page } = forja;
  const step = (i: number) =>
    `${id('LongList')}->step${String((i % 60) + 1).padStart(2, '0')}()Ljava/lang/String;`;
  await withNotes(
    forja,
    'LongList',
    Array.from({ length: 1000 }, (_, i) =>
      note(String(i), step(i), `note number ${String(i)}`, i % 2 === 0 ? 0 : undefined),
    ),
  );
  await expect(drawn(page).first()).toBeVisible();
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

  const editor = code(page, 'LongList.java');
  // Each is measured before anything is asked of the page: a query of this test over 1,000
  // notes is a long task of its own.
  const quiet = () => page.waitForTimeout(700);
  await editor.press('Control+End');
  await editor.press('Control+Home');
  for (let i = 0; i < 6; i++) await editor.press('PageDown');
  await quiet();
  measured.scrolling = await longTasks();
  await editor.press('Control+Home');
  // One whose notes are on its declaration: this edits the first of them.
  await caretIn(editor, 'step02');
  await quiet();
  await longTasks();
  await page.keyboard.press(';');
  await quiet();
  measured.asking = await longTasks();
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(' more');
  await quiet();
  await longTasks();
  await page.keyboard.press('Enter');
  await quiet();
  measured.saving = await longTasks();
  await expect(box(page)).toBeHidden();
  await page.keyboard.press('Control+Shift+N');
  await quiet();
  measured.panel = await longTasks();
  await expect(panel(page).getByRole('status')).toHaveText(/1,?000 notes\./);
  await info.attach('long-tasks', { body: JSON.stringify(measured), contentType: 'application/json' });
  console.log('long tasks (ms) with 1,000 notes:', JSON.stringify(measured));
  // The budget is 50 ms; the machine is shared, so only what is far from it fails here.
  expect(Math.max(0, ...Object.values(measured).flat())).toBeLessThan(200);
});
