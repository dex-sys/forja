import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv from 'ajv';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretLine,
  code,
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

interface Saved {
  readonly inputs: readonly [{ readonly path: string; readonly sha256: string }];
  readonly ui: {
    readonly tabs: readonly { readonly name: string; readonly view: string; readonly line?: number }[];
    readonly active: number;
  };
}

const valid = new Ajv().compile(
  JSON.parse(
    readFileSync(resolve(__dirname, '../../docs/forja-project.schema.json'), 'utf8'),
  ) as object,
);
const readProject = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Saved;
const profile = (home: string) => join(home, '.config', 'Forja', 'projects');

/** Makes the next "Save" dialogs answer `path`. */
async function answerSaveDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: chosen });
  }, path);
}

/** Answers every message box with the button `response`, and keeps what each one said. */
async function answerMessages(app: ElectronApplication, response: number): Promise<void> {
  await app.evaluate(({ dialog }, answer) => {
    const asked: string[] = [];
    Object.assign(globalThis, { asked });
    dialog.showMessageBox = ((_window: unknown, options: { message: string }) => {
      asked.push(options.message);
      return Promise.resolve({ response: answer, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  }, response);
}
const askedOf = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);

/** Opens a class from the tree and keeps its tab. */
async function keep(page: Page, name: string): Promise<void> {
  await openFromFilter(page, name, id(name));
  await expect(code(page, `${name}.java`)).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
}

/** Three tabs: two kept, one of them in smali, and a preview one with the caret moved. */
async function work(page: Page): Promise<void> {
  await projectOpen(page);
  await keep(page, 'Greeter');
  await keep(page, 'LongList');
  await page.keyboard.press('Control+Shift+s');
  await expect(code(page, 'LongList.smali')).toBeVisible();
  for (let i = 0; i < 40; i++) await code(page, 'LongList.smali').press('ArrowDown');
  await openFromFilter(page, 'Report', id('Report'));
  const report = code(page, 'Report.java');
  await expect(report).toBeFocused();
  for (let i = 0; i < 4; i++) await report.press('ArrowDown');
  await report.press('End');
}

/** What `work` left, as it must come back. */
async function isBack(page: Page, line: string): Promise<void> {
  await projectOpen(page);
  await expect(tabs(page)).toHaveText(['Greeter', 'LongList', 'Report']);
  await expect(tabs(page).nth(2)).toHaveAccessibleName('Report, preview');
  await expect(tabs(page).nth(2)).toHaveAttribute('aria-selected', 'true');
  await expect(code(page, 'Report.java')).toBeVisible();
  await expect(caretLine(page)).toHaveText(line);
  await tabs(page).nth(1).click();
  await expect(code(page, 'LongList.smali')).toBeVisible();
  await expect(caretLine(page)).not.toHaveText('1');
  await tabs(page).nth(2).click();
  await expect(code(page, 'Report.java')).toBeVisible();
  await expect(caretLine(page)).toHaveText(line);
}

/** Ctrl+S, answered with `path`, until the file is there. */
async function saveTo(forja: Forja, path: string): Promise<void> {
  await answerSaveDialog(forja.app, path);
  await forja.page.keyboard.press('Control+s');
  await expect.poll(() => existsSync(path)).toBe(true);
}

test('what is done in an APK is there when it opens again', async ({ launch }) => {
  const first = await launch();
  await work(first.page);
  const line = await caretLine(first.page).innerText();
  expect(line).not.toBe('1');
  // At once: what the window has not sent yet is asked for on the way out.
  await first.app.close();
  const [file] = readdirSync(profile(first.home));
  const path = join(profile(first.home), file ?? '');
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(valid(readProject(path))).toBe(true);

  const again = await launch({ home: first.home });
  await isBack(again.page, line);
  await screen(again.page, '28-1-restored');
});

test('saved where the user says, it opens with its APK from the command line', async ({
  launch,
}) => {
  const first = await launch();
  await work(first.page);
  const line = await caretLine(first.page).innerText();
  const folder = join(first.home, 'mis análisis 🔍');
  mkdirSync(folder);
  const path = join(folder, 'demo.forja.json');
  await saveTo(first, path);
  await expect(first.page.getByRole('banner')).toContainText('demo.forja.json');
  const written = readProject(path);
  expect(valid(written), JSON.stringify(valid.errors)).toBe(true);
  expect(written.inputs[0].path).toBe('../forja-fixtures.apk');
  expect(written.ui.tabs.map((t) => [t.name, t.view])).toEqual([
    ['Greeter', 'java'],
    ['LongList', 'smali'],
    ['Report', 'java'],
  ]);

  // A change is saved by itself; the profile only points here.
  await tabs(first.page).nth(0).click();
  await expect.poll(() => readProject(path).ui.active).toBe(0);
  await tabs(first.page).nth(2).click();
  await expect.poll(() => readProject(path).ui.active).toBe(2);
  const [link] = readdirSync(profile(first.home));
  expect(readFileSync(join(profile(first.home), link ?? ''), 'utf8')).toContain('forja-link');
  await screen(first.page, '28-2-saved-as');
  await first.app.close();

  const other = await launch({ file: path });
  await isBack(other.page, line);
  await expect(other.page.getByRole('banner')).toContainText('demo.forja.json');
});

test('a changed APK is warned about before it is used', async ({ launch }) => {
  const first = await launch();
  await projectOpen(first.page);
  await keep(first.page, 'Greeter');
  const path = join(first.home, 'demo.forja.json');
  await saveTo(first, path);
  await first.app.close();
  copyFileSync(TRACE_APK, first.apk);
  const bytes = readFileSync(path);

  const { app, page } = await launch({ open: false });
  await answerOpenDialog(app, path);
  await answerMessages(app, 1);
  await page.keyboard.press('Control+o');
  await expect
    .poll(() => askedOf(app))
    .toEqual(['The APK has changed since this project was saved']);
  await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
  await expect(page.getByRole('banner')).not.toContainText('forja-fixtures.apk');
  expect(readFileSync(path)).toEqual(bytes);

  await answerMessages(app, 0);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(page.getByRole('banner')).toContainText('demo.forja.json');
  // Its class is not in this APK: the tab says so as the code pane does.
  await expect(tabs(page)).toHaveText(['Greeter']);
  await expect(page.getByRole('alert')).toContainText('Greeter');
  await screen(page, '28-3-apk-changed');
});

test('a damaged project and a newer one are refused and left as they are', async ({ launch }) => {
  const { app, page, home } = await launch({ open: false });
  const cases = [
    ['cut.forja.json', '{"format": "forja-project",', 'This project is damaged: it is not complete JSON.'],
    [
      'new.forja.json',
      '{"format": "forja-project", "formatVersion": 2}',
      'This project was made by a newer Forja (format 2); this one reads format 1.',
    ],
    ['other.forja.json', '{"name": "x"}', 'This is not a Forja project.'],
  ] as const;
  for (const [name, content, message] of cases) {
    const path = join(home, name);
    writeFileSync(path, content);
    await answerOpenDialog(app, path);
    await page.keyboard.press('Control+o');
    const notice = page.getByRole('alert');
    await expect(notice).toContainText(`Forja could not open ${name}`);
    await expect(notice).toContainText(message);
    if (name === 'new.forja.json') await screen(page, '28-4-newer');
    expect(readFileSync(path, 'utf8')).toBe(content);
  }
});

test('a write that fails is said, and can be tried again', async ({ launch }) => {
  const forja = await launch();
  const { page, home } = forja;
  await projectOpen(page);
  await keep(page, 'Greeter');
  const folder = join(home, 'read only');
  mkdirSync(folder);
  const path = join(folder, 'demo.forja.json');
  await saveTo(forja, path);
  chmodSync(folder, 0o500);
  try {
    await keep(page, 'Report');
    const status = page.getByRole('status').filter({ hasText: 'Not saved' });
    await expect(status).toHaveText('Not saved: You cannot write in that folder.');
    await screen(page, '28-5-not-saved');
    expect(readProject(path).ui.tabs.map((t) => t.name)).toEqual(['Greeter']);
    chmodSync(folder, 0o700);
    await page.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(status).toHaveCount(0);
    expect(readProject(path).ui.tabs.map((t) => t.name)).toEqual(['Greeter', 'Report']);
  } finally {
    chmodSync(folder, 0o700);
  }
});

test('names that look like markup are text in the header', async ({ launch }, info) => {
  const odd = info.outputPath('<img src=x onerror=alert(1)> ñ.apk');
  mkdirSync(info.outputDir, { recursive: true });
  const first = await launch({ open: false });
  copyFileSync(first.apk, odd);
  await first.app.close();

  const forja = await launch({ from: odd });
  await projectOpen(forja.page);
  await saveTo(forja, join(forja.home, '<b>mío.forja.json'));
  const banner = forja.page.getByRole('banner');
  await expect(banner).toContainText('<img src=x onerror=alert(1)> ñ.apk');
  await expect(banner).toContainText('<b>mío.forja.json');
  await expect(banner.locator('img, b')).toHaveCount(0);
  await screen(forja.page, '28-6-markup-names');
});
