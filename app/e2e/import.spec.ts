// A project of jadx-gui (RF-45): its names and comments go into the open project from the File
// menu, after a question that says what does not.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
  type Forja,
} from './helpers';

const IMPORT = 0;
const COPY = 1;
const CANCEL = 2;

interface Asked {
  readonly message: string;
  readonly detail: string;
  readonly buttons: readonly string[];
}

/** Answers the next message boxes with these buttons, and keeps what each one said. */
async function answerMessages(app: ElectronApplication, answers: readonly number[]): Promise<void> {
  await app.evaluate(({ dialog }, given) => {
    const asked: unknown[] = [];
    const left = [...given];
    Object.assign(globalThis, { asked });
    dialog.showMessageBox = ((_window: unknown, options: unknown) => {
      asked.push(options);
      return Promise.resolve({ response: left.shift() ?? 0, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  }, answers);
}
const askedOf = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { asked: Asked[] }).asked);

const demo = (name: string) => `com.forja.demo.${name}`;
const greet = {
  refType: 'METHOD',
  declClass: demo('Greeter'),
  shortId: 'greet(Ljava/lang/String;)Ljava/lang/String;',
};

/** What jadx-gui 1.5.6 would have written after some work on the fixture APK. */
function jadxProject({ home }: Forja): string {
  const path = join(home, 'demo.jadx');
  const field = { refType: 'FIELD', declClass: demo('Greeter'), shortId: 'count:I' };
  const gone = { refType: 'CLASS', declClass: demo('Gone'), shortId: '' };
  writeFileSync(
    path,
    JSON.stringify({
      projectVersion: 2,
      files: ['../elsewhere/forja-fixtures.apk'],
      treeExpansionsV2: [],
      codeData: {
        comments: [
          { nodeRef: greet, comment: 'says hello', style: 'LINE' },
          { nodeRef: greet, codeRef: { attachType: 'INSN', index: 8 }, comment: 'glued here', style: 'LINE' },
        ],
        renames: [
          { nodeRef: field, newName: 'greetings' },
          // Its parameter, by its register: jadx numbers it so.
          { nodeRef: greet, codeRef: { attachType: 'VAR', index: 2 << 16 }, newName: 'who' },
          { nodeRef: gone, newName: 'Lost' },
        ],
      },
      openTabs: [],
    }),
  );
  return path;
}

async function importFromMenu(page: Page): Promise<void> {
  await page.keyboard.press('F10');
  await page.keyboard.press('ArrowDown');
  await page.getByRole('menuitem', { name: 'Import from jadx-gui…' }).click();
}

test('names and comments of jadx-gui go in, and what does not is said', async ({ launch }) => {
  const forja = await launch();
  const { app, page } = forja;
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('count');
  await answerOpenDialog(app, jadxProject(forja));

  // The list, and then no: nothing changes.
  await answerMessages(app, [COPY, CANCEL]);
  await importFromMenu(page);
  await expect.poll(async () => (await askedOf(app)).length).toBe(2);
  const [asked] = await askedOf(app);
  expect(asked).toMatchObject({
    message: 'Import 2 names and 2 notes?',
    detail: [
      '1 will not be imported:',
      `${id('Gone')} as Lost: not in this APK`,
      'The APK is opened again. Ctrl+Z cannot undo this.',
    ].join('\n'),
    buttons: ['Import', 'Copy the list', 'Cancel'],
  });
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(
    `${id('Gone')} as Lost: not in this APK\n`,
  );
  await expect(editor).toContainText('count');
  await expect(editor).not.toContainText('greetings');

  await answerMessages(app, [IMPORT]);
  await importFromMenu(page);
  await expect(code(page, 'Greeter.java')).toContainText('greetings', { timeout: 60_000 });
  await expect(code(page, 'Greeter.java')).toContainText('greet(String who)');
  await expect(page.getByText('Imported 2 names and 2 notes.')).toBeVisible();
  const line = (text: string) =>
    codeRegion(page)
      .locator('.cm-line')
      .filter({ has: page.locator('.cm-note', { hasText: text }) });
  await expect(line('says hello')).toContainText('greet(String who)');
  await expect(line('glued here')).toContainText('concat(who)');
  await screen(page, '39-imported');

  // Again: all of it is there.
  await answerMessages(app, [1]);
  await importFromMenu(page);
  await expect.poll(async () => (await askedOf(app)).length).toBe(1);
  expect((await askedOf(app))[0]).toMatchObject({
    message: 'There is nothing to import',
    buttons: ['Copy the list', 'Close'],
  });
  expect((await askedOf(app))[0]?.detail).toContain('4 are already in your project.');

  await page.keyboard.press('F10');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Import from jadx-gui…' })).toBeVisible();
  await screen(page, '39-menu');
});

test('what jadx-gui 1.5.7 saved goes in whole', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toContainText('count');
  // Saved by jadx-gui itself, on the fixture APK; only its cacheDir is changed.
  await answerOpenDialog(app, join(__dirname, 'fixtures', 'jadx-gui-1.5.7.jadx'));
  await answerMessages(app, [IMPORT]);
  await importFromMenu(page);
  await expect.poll(async () => (await askedOf(app)).length).toBe(1);
  expect((await askedOf(app))[0]).toMatchObject({
    message: 'Import 3 names and 2 notes?',
    detail: 'The APK is opened again. Ctrl+Z cannot undo this.',
  });
  const editor = code(page, 'Welcomer.java');
  await expect(editor).toContainText('class Welcomer', { timeout: 60_000 });
  await expect(editor).toContainText('int greetings');
  await expect(editor).toContainText('greet(String who)');
  const line = (text: string) =>
    codeRegion(page)
      .locator('.cm-line')
      .filter({ has: page.locator('.cm-note', { hasText: text }) });
  await expect(line('the brand')).toContainText('String brand()');
  await expect(line('glued here')).toContainText('concat(who)');
  await screen(page, '39-real');
});

test('opening one says how to import it', async ({ launch }) => {
  const forja = await launch();
  const { app, page } = forja;
  await projectOpen(page);
  await answerOpenDialog(app, jadxProject(forja));
  await page.keyboard.press('Control+o');
  await expect(
    page.getByText(
      'demo.jadx is a jadx-gui project. Open its APK first, then use File > Import from jadx-gui….',
    ),
  ).toBeVisible();
  // The project stays.
  await expect(page.getByRole('treegrid', { name: /^Classes/ })).toBeVisible();
});
