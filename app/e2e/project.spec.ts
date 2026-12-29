import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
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
  filterField,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  tree,
  treeRow,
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
  // Its class is not in this APK: the tab says so (S3-03).
  await expect(tabs(page)).toHaveText(['Greeter']);
  await expect(page.getByRole('alert')).toContainText('This class is not in this APK.');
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

test('a saved project that is out of reach is waited for, not replaced', async ({ launch }) => {
  const first = await launch();
  await projectOpen(first.page);
  await keep(first.page, 'Greeter');
  const drive = join(first.home, 'drive');
  mkdirSync(drive);
  await saveTo(first, join(drive, 'demo.forja.json'));
  await first.app.close();
  const [file] = readdirSync(profile(first.home));
  const link = join(profile(first.home), file ?? '');
  const before = readFileSync(link, 'utf8');
  expect(before).toContain('forja-link');
  const away = join(first.home, 'away');
  renameSync(drive, away);

  const second = await launch({ home: first.home });
  const { page } = second;
  await projectOpen(page);
  const notice = page.getByRole('status').filter({ hasText: 'demo.forja.json, is not where it was' });
  await expect(notice.filter({ hasText: 'Nothing you do is saved' })).toBeVisible();
  const unsaved = page.getByRole('status').filter({ hasText: 'Not saved: Its project' });
  await expect(unsaved).toBeVisible();
  await screen(page, '191-1-out-of-reach');
  await keep(page, 'Report');
  // Longer than it waits to save.
  await page.waitForTimeout(3000);
  expect(readFileSync(link, 'utf8')).toBe(before);

  // Closing that notice does not hide the next one: here, a "Save as" the profile cannot note.
  await page.getByRole('button', { name: 'Dismiss' }).first().click();
  await expect(notice.filter({ hasText: 'Nothing you do is saved' })).toHaveCount(0);
  chmodSync(profile(first.home), 0o500);
  try {
    await saveTo(second, join(first.home, 'other.forja.json'));
    await expect(page.getByText('Forja could not note it')).toBeVisible();
    await expect(unsaved).toHaveCount(0);
  } finally {
    chmodSync(profile(first.home), 0o700);
  }
  await second.app.close();
  expect(readFileSync(link, 'utf8')).toBe(before);

  const third = await launch({ home: first.home });
  await projectOpen(third.page);
  await keep(third.page, 'LongList');
  renameSync(away, drive);
  await third.page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(third.page.getByRole('banner')).toContainText('demo.forja.json');
  await expect(tabs(third.page)).toHaveText(['Greeter', 'LongList']);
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

/** The number of the first line in sight of the code on screen. */
const firstLine = (page: Page, label: string) =>
  code(page, label).evaluate((content) => {
    const scroller = content.closest('.cm-scroller');
    if (!scroller) throw new Error('No scroller');
    const top = scroller.getBoundingClientRect().top;
    const numbers = [...scroller.querySelectorAll('.cm-lineNumbers .cm-gutterElement')];
    const first = numbers.find(
      (n) => n.getBoundingClientRect().height > 0 && n.getBoundingClientRect().bottom > top + 1,
    );
    return Number(first?.textContent);
  });

test('the tree, the filter and the lines in sight come back too', async ({ launch }) => {
  const first = await launch();
  const { page } = first;
  await projectOpen(page);
  await treeRow(page, 'pkg:com.forja').press('ArrowRight');
  await treeRow(page, 'pkg:com.forja.demo').press('ArrowRight');
  await treeRow(page, id('MainActivity')).press('ArrowRight');
  await treeRow(page, id('Greeter')).press('Enter');
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await treeRow(page, id('LongList')).press('Enter');
  const long = code(page, 'LongList.java');
  await expect(long).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  // Up from the end until the caret is at the top of the view, which centring it would not give.
  await long.press('Control+End');
  for (let i = 0; i < 45; i++) await long.press('ArrowUp');
  const line = await caretLine(page).innerText();
  const top = await firstLine(page, 'LongList.java');
  expect(top).toBeGreaterThan(1);
  await treeRow(page, id('LongList')).press('/');
  await filterField(page).fill('LongList');
  await expect(treeRow(page, id('LongList')).locator('mark')).toBeVisible();
  await filterField(page).press('ArrowDown');
  await expect(treeRow(page, id('LongList'))).toBeFocused();
  await first.app.close();

  const [file] = readdirSync(profile(first.home));
  const path = join(profile(first.home), file ?? '');
  expect(valid(readProject(path)), JSON.stringify(valid.errors)).toBe(true);

  const again = await launch({ home: first.home });
  await projectOpen(again.page);
  await expect(tabs(again.page)).toHaveText(['Greeter', 'LongList']);
  await expect(code(again.page, 'LongList.java')).toBeFocused();
  await expect(caretLine(again.page)).toHaveText(line);
  await expect.poll(() => firstLine(again.page, 'LongList.java')).toBe(top);
  await expect(filterField(again.page)).toHaveValue('LongList');
  const picked = treeRow(again.page, id('LongList'));
  await expect(picked).toHaveAttribute('aria-selected', 'true');
  await screen(again.page, 's3-03-session');
  // Out of the filter, the tree is as it was.
  await filterField(again.page).press('Escape');
  await expect(picked).toBeFocused();
  await expect(picked).toBeInViewport();
  await expect(treeRow(again.page, id('MainActivity'))).toHaveAttribute('aria-expanded', 'true');
  await expect(tree(again.page).getByRole('row', { name: /onStart/ })).toBeAttached();
  await again.app.close();

  // Without the filter, the expanded nodes and the selection come back by themselves.
  const third = await launch({ home: first.home });
  await projectOpen(third.page);
  await expect(treeRow(third.page, id('LongList'))).toHaveAttribute('aria-selected', 'true');
  await expect(treeRow(third.page, id('LongList'))).toBeInViewport();
  await expect(treeRow(third.page, id('MainActivity'))).toHaveAttribute('aria-expanded', 'true');
});

test('"Reload it" takes the tree of the file in place of the one on screen', async ({ launch }) => {
  const { app, page, home } = await launch();
  await projectOpen(page);
  await treeRow(page, 'pkg:com.forja').press('ArrowRight');
  await treeRow(page, 'pkg:com.forja.demo').press('ArrowRight');
  await expect(treeRow(page, id('LongList'))).toBeAttached();
  const saved = () => {
    const dir = profile(home);
    return (existsSync(dir) ? readdirSync(dir) : []).map((f) => join(dir, f))[0] ?? '';
  };
  await expect
    .poll(() => (saved() ? readFileSync(saved(), 'utf8') : ''), { timeout: 15_000 })
    .toContain('pkg:com.forja.demo');

  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
  });
  const file = JSON.parse(readFileSync(saved(), 'utf8')) as { ui: object };
  writeFileSync(
    saved(),
    JSON.stringify({ ...file, ui: { ...file.ui, tree: { expanded: ['pkg:com.forja'] } } }),
  );
  // A change of the work on screen, so Forja saves and finds the file changed.
  await filterField(page).fill('LongList');
  await expect(filterField(page)).toHaveValue('', { timeout: 15_000 });
  await expect(treeRow(page, 'pkg:com.forja')).toHaveAttribute('aria-expanded', 'true');
  await expect(treeRow(page, 'pkg:com.forja.demo')).toHaveAttribute('aria-expanded', 'false');
});

test('a tab of a class the APK does not have says so, and closes', async ({ launch }) => {
  const first = await launch();
  await projectOpen(first.page);
  await keep(first.page, 'Greeter');
  await first.app.close();
  const [file] = readdirSync(profile(first.home));
  const path = join(profile(first.home), file ?? '');
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll(id('Greeter'), id('Gone')));

  const again = await launch({ home: first.home });
  await projectOpen(again.page);
  await expect(again.page.getByText('This class is not in this APK.')).toBeVisible();
  const close = again.page.getByRole('region', { name: 'Code' }).getByRole('button', {
    name: 'Close',
    exact: true,
  });
  await expect(close).toBeFocused();
  await close.press('Enter');
  await expect(tabs(again.page)).toHaveCount(0);
});

test('Esc from the code reaches the class after opening the APK again', async ({ launch }) => {
  const { app, page, apk } = await launch();
  await projectOpen(page);
  // Down from the filter selects the class, as a person does; Esc shows it in the whole tree.
  const row = treeRow(page, id('Greeter'));
  await filterField(page).fill('Greeter');
  await expect(row.locator('mark').first()).toBeVisible();
  await filterField(page).press('ArrowDown');
  await expect(row).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(code(page, 'Greeter.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await filterField(page).press('Escape');
  await expect(row).toBeFocused();

  // The tree of now goes: the one after it is drawn anew, folded, and opened again (S3-03).
  await tree(page).evaluate((el) => {
    el.setAttribute('data-before', '');
  });
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await expect(page.locator('[data-before]')).toHaveCount(0);
  await projectOpen(page);
  const editor = code(page, 'Greeter.java');
  await editor.getByText('Greeter', { exact: true }).first().click();
  await expect(editor).toBeFocused();
  await editor.press('Escape');
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(row).toBeInViewport();
});

test('Esc from the code opens the tree down to a class it does not show', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await filterField(page).fill('');
  const row = treeRow(page, id('Greeter'));
  await expect(tree(page).getByRole('row').first()).toBeVisible();
  await expect(row).toHaveCount(0);
  const editor = code(page, 'Greeter.java');
  await editor.click();
  await editor.press('Escape');
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute('aria-selected', 'true');
});

test('the scripts of a project go with it, and those that are not there are told', async ({
  launch,
}) => {
  const forja = await launch();
  await projectOpen(forja.page);
  const first = join(forja.home, 'login-app.forja.json');
  await saveTo(forja, first);
  await forja.app.close();

  // As if it came from someone else: one script less, and one that leads out of the project.
  const entry = (file: string) => ({
    id: file,
    file,
    enabled: true,
    createdAt: '2026-12-29T10:00:00.000Z',
  });
  const scripts = ['login.js', 'pin.js', 'keys.js'].map(entry);
  const project = { ...readProject(first), formatVersion: 2, frida: { scripts } };
  expect(valid(project)).toBe(true);
  const written = `${JSON.stringify(project)}\n`;
  writeFileSync(first, written);
  const folder = join(forja.home, 'login-app.forja', 'scripts');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'login.js'), 'send(1);\n');
  symlinkSync('/etc/hostname', join(folder, 'keys.js'));

  const { app, page } = await launch({ home: forja.home, file: first });
  await projectOpen(page);
  const notice = page.getByText(/^1 script is not in the folder login-app\.forja/);
  await expect(notice).toContainText('pin.js');
  await expect(notice).toContainText('keys.js (it is a link)');
  await screen(page, 's5-04-missing');
  expect(readFileSync(first, 'utf8')).toBe(written);

  const second = join(forja.home, 'copy.forja.json');
  await answerSaveDialog(app, second);
  await page.getByRole('menuitem', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Save project as…' }).click();
  await expect.poll(() => existsSync(second)).toBe(true);
  expect(valid(readProject(second))).toBe(true);
  // Only what is a script of the project, and never what a link leads to.
  expect(readdirSync(join(forja.home, 'copy.forja', 'scripts'))).toEqual(['login.js']);
  expect(readFileSync(first, 'utf8')).toBe(written);
  await screen(page, 's5-04-saved-as');
});
