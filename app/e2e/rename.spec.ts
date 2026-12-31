// Renaming symbols (S3-01): from the code and the tree with the keyboard, seen everywhere, undone,
// kept with the project, and refused where the name cannot change.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  axeSource,
  CALLS_APK,
  caretIn,
  code,
  codeRegion,
  engineOf,
  expect,
  filterField,
  id,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  TRACE_APK,
  treeRow,
  type Forja,
} from './helpers';
import { projectJson, writeProject } from './project-zip';

const box = (page: Page) => page.getByRole('dialog', { name: /^New name for / });
const field = (page: Page) => box(page).getByRole('textbox');
const usages = (page: Page) => page.getByRole('region', { name: 'Usages' });
const COUNT = `${id('Greeter')}->count:I`;

async function greeter(page: Page) {
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  return editor;
}

/** Types a name in the open box and enters it. */
async function enter(page: Page, name: string) {
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
}

/** The renames of the project kept in the profile, once the app that wrote it is gone. */
async function savedRenames({ app, home }: Forja): Promise<unknown> {
  const userData = await app.evaluate(({ app }) => app.getPath('userData'));
  expect(userData.startsWith(home)).toBe(true);
  await app.close();
  const dir = join(userData, 'projects');
  const [file = ''] = readdirSync(dir).filter((f) => f.endsWith('.forja.json'));
  return (JSON.parse(readFileSync(join(dir, file), 'utf8')) as { renames: unknown }).renames;
}

const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.readText());

test('a field renamed with N: in its code, in another tab, undone and redone', async ({
  launch,
}, info) => {
  const forja = await launch();
  const { page } = forja;
  await projectOpen(page);
  await openFromFilter(page, 'Report', id('Report'));
  await expect(code(page, 'Report.java')).toContainText('.count');
  await page.keyboard.press('Control+Shift+Enter');
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  await caretIn(editor, 'count');
  await editor.press('n');
  await expect(box(page)).toHaveAccessibleName('New name for count');
  await expect(box(page)).not.toContainText('Original name');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('count');
  await screen(page, '27-rename-box');
  await page.evaluate(() => {
    const long: number[] = [];
    Object.assign(window, { long });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push(Math.round(e.duration));
    }).observe({ type: 'longtask' });
  });
  await enter(page, 'tally');
  await expect(box(page)).toBeHidden();
  await expect(editor).toContainText('this.tally++');
  // jadx says in a comment what it was called.
  await expect(editor).not.toContainText('this.count');
  await expect(editor).toBeFocused();
  // The caret went with its line: jadx's comment above pushed it down.
  await expect(codeRegion(page).locator('.cm-activeLine')).toHaveText(/int tally;/);
  await expect(page.getByRole('contentinfo')).toContainText('Renamed count to tally.');
  const long = await page.evaluate(() => (window as unknown as { long: number[] }).long);
  console.log('long tasks (ms) of a rename:', JSON.stringify(long));
  await info.attach('long-tasks', { body: JSON.stringify(long), contentType: 'application/json' });
  expect(Math.max(0, ...long)).toBeLessThan(200);
  await screen(page, '27-renamed');
  // The caret is on the same symbol.
  await editor.press('F2');
  await expect(field(page)).toHaveValue('tally');
  await expect(box(page)).toContainText('Original name: count');
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  await page.keyboard.press('Control+PageUp');
  await expect(code(page, 'Report.java')).toContainText('.tally');
  await page.keyboard.press('Control+PageDown');
  await expect(editor).toContainText('tally');

  await page.keyboard.press('Control+z');
  await expect(editor).toContainText('count++');
  await expect(page.getByRole('contentinfo')).toContainText('Renamed tally to count.');
  await page.keyboard.press('Control+Shift+Z');
  await expect(editor).toContainText('tally++');
  expect(await savedRenames(forja)).toEqual([{ node: COUNT, name: 'tally' }]);
});

test('a class renamed in the tree: row, title, search and crumbs, and there again', async ({
  launch,
}) => {
  const first = await launch();
  const { page } = first;
  await greeter(page);
  await filterField(page).fill('');
  await treeRow(page, 'pkg:com.forja').press('ArrowRight');
  await treeRow(page, 'pkg:com.forja.demo').press('ArrowRight');
  await treeRow(page, id('Greeter')).focus();
  const row = treeRow(page, id('Greeter'));
  await expect(row).toBeFocused();

  await page.keyboard.press('F2');
  await expect(box(page)).toHaveAccessibleName('New name for Greeter');
  await enter(page, 'Session');
  await expect(box(page)).toBeHidden();
  await expect(row).toContainText('Session');
  await expect(row).toBeFocused();
  await expect(tabs(page)).toHaveText(['Session']);
  await expect(codeRegion(page).getByRole('navigation', { name: 'Location' })).toContainText(
    'Session',
  );
  const renamed = code(page, 'Session.java');
  await expect(renamed).toContainText('class Session');

  await page.keyboard.press('Control+z');
  await expect(row).toContainText('Greeter');
  await expect(tabs(page)).toHaveText(['Greeter']);
  await page.keyboard.press('Control+Shift+Z');
  await expect(tabs(page)).toHaveText(['Session']);
  await expect(renamed).toContainText('class Session');

  // Found by the new name and by the one in the APK.
  const goTo = page.getByRole('dialog', { name: 'Go to class or symbol' });
  for (const query of ['Session', 'Greeter']) {
    await page.keyboard.press('Control+n');
    await page.keyboard.type(query);
    await expect(goTo.getByRole('option').first()).toContainText('Session');
    await page.keyboard.press('Escape');
    await expect(goTo).toBeHidden();
  }
  // Smali and the Frida hook keep the names of the APK.
  await renamed.focus();
  await caretIn(renamed, 'greet');
  await renamed.press('Control+Shift+H');
  await expect.poll(() => clipboard(first.app)).toContain('com.forja.demo.Greeter');
  await page.keyboard.press('Control+Shift+s');
  const smali = code(page, 'Greeter.smali');
  await expect(smali).toContainText('Lcom/forja/demo/Greeter;');
  await expect(smali).not.toContainText('Lcom/forja/demo/Session');
  await smali.press('n');
  await expect(codeRegion(page)).toContainText('Rename it in the Java view.');
  await expect(box(page)).toBeHidden();
  await page.keyboard.press('Control+Shift+s');
  await expect(renamed).toBeVisible();
  await first.app.close();

  const again = await launch({ home: first.home });
  await projectOpen(again.page);
  await expect(tabs(again.page)).toHaveText(['Session']);
  await expect(code(again.page, 'Session.java')).toContainText('class Session');
});

test('refused, a word of Java, and Esc: nothing is written', async ({ launch }) => {
  const forja = await launch({ from: TRACE_APK });
  const { page } = forja;
  await projectOpen(page);
  await openFromFilter(page, 'Click', 'Lcom/forja/trace/Click;');
  const editor = code(page, 'Click.java');
  await caretIn(editor, 'run');
  await editor.press('n');
  await enter(page, 'go');
  await expect(box(page).getByRole('status')).toHaveText(
    'It overrides a method of java.lang.Runnable, outside the APK: its name cannot change.',
  );
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('go');
  await screen(page, '27-rename-refused');

  await page.keyboard.press('Control+a');
  await page.keyboard.type('class');
  await expect(box(page).getByRole('status')).toHaveText('class is a word of Java.');
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeVisible();

  await page.evaluate(axeSource());
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(context: Element, options: object): Promise<{ violations: { id: string }[] }> };
    };
    const found = await axe.run(document.querySelector('[role=dialog]') ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      preload: false,
    });
    return found.violations.map((v) => v.id);
  });
  expect(violations).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(editor).toContainText('void run()');
  expect(await savedRenames(forja)).toEqual([]);
});

test('the focus stays where the user puts it while the engine renames', async ({ launch }) => {
  const { page } = await launch();
  const editor = await greeter(page);
  await caretIn(editor, 'count');
  await editor.press('n');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('tally');
  // In one go, so that the focus moves before the answer can come.
  await field(page).evaluate((input) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    document.querySelector<HTMLElement>('aside input')?.focus();
  });
  await expect(box(page)).toBeHidden();
  await expect(editor).toContainText('tally');
  await expect(filterField(page)).toBeFocused();
});

test('Esc closes the box while the engine renames, also from its button (#195)', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await caretIn(editor, 'count');
  await editor.press('n');
  await enter(page, 'tally');
  await expect(editor).toContainText('tally');
  await caretIn(editor, 'tally');
  await editor.press('n');
  await expect(field(page)).toBeFocused();
  // An engine that does not answer, as one busy with a class.
  const engine = await engineOf(app);
  process.kill(engine, 'SIGSTOP');
  try {
    await box(page).getByRole('button', { name: 'Use the original name' }).click();
    await expect(box(page).getByRole('status')).toHaveText('Renaming…');
    await page.keyboard.press('Escape');
    await expect(box(page)).toBeHidden();
    await expect(editor).toBeFocused();
  } finally {
    process.kill(engine, 'SIGCONT');
  }
});

test('an undo that waits says so and can be cancelled (#210)', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await caretIn(editor, 'count');
  await editor.press('n');
  await enter(page, 'tally');
  await expect(editor).toContainText('tally');
  const waiting = page.getByRole('status').filter({ hasText: 'Undoing the rename of tally' });
  const engine = await engineOf(app);
  process.kill(engine, 'SIGSTOP');
  try {
    await editor.press('Control+z');
    await expect(waiting).toBeVisible();
    await screen(page, 's7-04-undo-waits');
    await page.getByRole('button', { name: 'Cancel', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(waiting.getByRole('button')).toHaveText('Cancelling…');
  } finally {
    process.kill(engine, 'SIGCONT');
  }
  await expect(waiting).toBeHidden();
  await expect(editor).toBeFocused();
});

test('usages on screen are searched again, and the focus stays in the code', async ({ launch }) => {
  const { page } = await launch();
  const editor = await greeter(page);
  await caretIn(editor, 'count');
  await editor.press('Shift+F12');
  await expect(usages(page)).toContainText('usages in');
  await expect(usages(page)).toContainText('count');
  await caretIn(editor, 'count');
  await editor.press('n');
  await enter(page, 'tally');
  await expect(box(page)).toBeHidden();
  await expect(usages(page)).toContainText('tally');
  await expect(usages(page)).not.toContainText('count');
  await expect(usages(page)).toContainText('usages in');
  await page.waitForTimeout(300);
  await expect(editor).toBeFocused();
});

test('the engine dies with the box open: the text stays, and the names come back', async ({
  launch,
}) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await caretIn(editor, 'greet');
  await editor.press('n');
  await enter(page, 'welcome');
  await expect(editor).toContainText('welcome(');
  await caretIn(editor, 'count');
  await editor.press('n');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('tally');
  process.kill(await engineOf(app), 'SIGKILL');
  const restart = page.getByRole('button', { name: 'Restart engine' });
  await expect(restart).toBeVisible();
  await field(page).press('Enter');
  await expect(box(page).getByRole('status')).toContainText('The engine is stopped.');
  await expect(field(page)).toHaveValue('tally');
  // A press with something typed: the box stays.
  await restart.click();
  await expect(page.getByText('The engine is back.')).toBeAttached({ timeout: 60_000 });
  await field(page).press('Enter');
  await expect(box(page)).toBeHidden();
  await expect(editor).toContainText('tally');
  await expect(editor).toContainText('welcome(');
});

test('a hostile project file: names are text at most, and every entry is kept', async ({
  launch,
}) => {
  const forja = await launch({ open: false });
  const { app, page, apk, home } = forja;
  const renames = [
    { node: id('Greeter'), name: '<img src=x onerror=alert(1)>' },
    { node: id('Report'), name: 'a\u202eb' },
    { node: 'Lno/Such;', name: 'Gone' },
    { node: COUNT, name: 'tally' },
  ];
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
      renames,
      notes: [],
      bookmarks: [],
      ui: {
        tabs: [{ node: id('Greeter'), kind: 'class', name: 'Greeter', view: 'java', fixed: true }],
        active: 0,
      },
    }),
  );
  await answerOpenDialog(app, path);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('tally');
  await expect(page.getByText('3 names were not applied; they are kept in the project.')).toBeVisible();
  await expect(page.locator('img')).toHaveCount(0);
  // Something to save: the entries are written back with it.
  await caretIn(editor, 'greet');
  await editor.press('n');
  await enter(page, 'welcome');
  await expect(editor).toContainText('welcome(');
  await app.close();
  const kept = (JSON.parse(projectJson(path)) as { renames: unknown[] }).renames;
  expect(kept).toHaveLength(5);
  for (const entry of renames) expect(kept).toContainEqual(entry);
});

test('the views already open take the new names as they are (#163)', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  const VAULT = 'Lcom/forja/calls/Vault;';
  await projectOpen(page);

  // A search made before.
  await page.keyboard.press('Control+Shift+F');
  const search = page.getByRole('region', { name: 'Search the APK' });
  const query = search.getByRole('textbox', { name: 'Search for' });
  await query.fill('Vault');
  await query.press('Enter');
  await expect(search.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  const oldNames = search.getByText('Names have changed since this search');
  await expect(oldNames).toBeHidden();

  // The calls of a class: one unfolded, its box selected, zoomed.
  await openFromFilter(page, 'Vault', VAULT);
  const editor = code(page, 'Vault.java');
  await expect(editor).toBeFocused();
  await editor.press('Control+Shift+K');
  const tab = (name: string) => page.getByRole('tab', { name: `Calls in ${name}` });
  const pane = page.getByRole('region', { name: 'Calls graph' });
  const graph = pane.getByRole('group', { name: 'The functions of the class and who calls whom' });
  const selected = graph.locator('[aria-current=true]');
  await expect(tab('Vault')).toHaveAttribute('aria-selected', 'true');
  await expect(selected).toBeFocused();
  await page.keyboard.press('0');
  const crypto = graph.getByRole('button', { name: /^Class com\.forja\.calls\.Crypto,/ });
  // A click unfolds it.
  await crypto.click();
  await expect(crypto).toBeFocused();
  await expect(crypto).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  const view = () =>
    graph.evaluate((el) => (el.firstElementChild as HTMLElement).style.transform);
  const scale = async () => /scale\([^)]*\)/.exec(await view())?.[0];
  const zoom = await scale();
  expect(zoom).toBeDefined();
  const place = await crypto.boundingBox();
  const same = async () => {
    await expect(crypto).toHaveAttribute('aria-expanded', 'true');
    await expect(crypto).toHaveAttribute('aria-current', 'true');
    expect(await scale()).toBe(zoom);
    const now = await crypto.boundingBox();
    expect(now?.x).toBeCloseTo(place?.x ?? 0, 0);
    expect(now?.y).toBeCloseTo(place?.y ?? 0, 0);
  };
  const functionsOf = (name: string) =>
    graph.locator(`[data-box][aria-label*=", in com.forja.calls.${name},"]`);
  await expect(functionsOf('Vault')).not.toHaveCount(0);

  // Without the filter: with it, a class that is no longer called "Vault" leaves the tree.
  await filterField(page).fill('');
  await treeRow(page, 'pkg:com.forja.calls').press('ArrowRight');
  const row = treeRow(page, VAULT);
  await row.focus();
  await page.keyboard.press('F2');
  await enter(page, 'Safe');
  await expect(tab('Safe')).toHaveAttribute('aria-selected', 'true');
  await expect(functionsOf('Safe')).not.toHaveCount(0);
  await expect(functionsOf('Vault')).toHaveCount(0);
  await expect(row).toBeFocused();
  await same();
  await screen(page, '163-calls-renamed');

  // Undone, a rename like any other, and not the text that was in the filter.
  await page.keyboard.press('Control+z');
  await expect(filterField(page)).toHaveValue('');
  await expect(tab('Vault')).toHaveAttribute('aria-selected', 'true');
  await expect(functionsOf('Vault')).not.toHaveCount(0);
  await expect(functionsOf('Safe')).toHaveCount(0);
  await same();

  // The search says that it is old, and is made again with its own text.
  await page.keyboard.press('Control+Shift+F');
  await expect(oldNames).toBeVisible();
  await screen(page, '163-search-old');
  await query.fill('something else');
  await page.evaluate(axeSource());
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(context: Element, options: object): Promise<{ violations: { id: string }[] }> };
    };
    const at = document.querySelector('[aria-label="Search the APK"]') ?? document.body;
    const found = await axe.run(at, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      preload: false,
    });
    return found.violations.map((v) => v.id);
  });
  expect(violations).toEqual([]);
  await search.getByRole('button', { name: 'Search again' }).click();
  await expect(oldNames).toBeHidden();
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('something else');
  await expect(
    search.getByRole('treegrid', { name: 'Search results' }).getByRole('row', { name: /^Names \d/ }),
  ).toBeVisible();
});

test('a trace drawn before says that its names are old, and takes the new ones (#163)', async ({
  launch,
}) => {
  const { page } = await launch({ from: TRACE_APK });
  const DIRECT = 'Lcom/forja/trace/Direct;';
  await projectOpen(page);
  await openFromFilter(page, 'Direct', DIRECT);
  const editor = code(page, 'Direct.java');
  await caretIn(editor, 'str2', 1);
  await editor.press('Control+Shift+t');
  const pane = page.getByRole('region', { name: 'Trace of a value' });
  const box = (name: string) => pane.getByRole('button', { name: new RegExp(`^${name}, in `) });
  await expect(box('middle')).toBeVisible();
  const notice = pane.getByText('Names have changed since this trace.');
  await expect(notice).toBeHidden();

  await treeRow(page, DIRECT).focus();
  await page.keyboard.press('F2');
  await enter(page, 'Straight');
  await expect(notice).toBeVisible();
  await expect(box('middle')).toHaveAccessibleName(/in com\.forja\.trace\.Direct/);
  await screen(page, '163-trace-old');
  await pane.getByRole('button', { name: 'Show the new names' }).click();
  await expect(notice).toBeHidden();
  await expect(box('middle')).toHaveAccessibleName(/in com\.forja\.trace\.Straight/);
  // The button went away: the focus is in the graph.
  await expect(pane.locator(':focus')).toHaveCount(1);
  await screen(page, '163-trace-new');
});

test('the trace of a field is called as the field is now, also after closing it (#163)', async ({
  launch,
}) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await caretIn(editor, 'count');
  await editor.press('Control+Shift+t');
  const tab = (name: string) => page.getByRole('tab', { name: `Trace of ${name}`, exact: true });
  await expect(tab('count')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+PageUp');
  await expect(editor).toBeFocused();
  await caretIn(editor, 'count');
  await editor.press('n');
  await enter(page, 'tally');
  await expect(tab('tally')).toBeVisible();
  await expect(tab('count')).toBeHidden();
  // Closed and back from the history: with the new name too.
  await page.keyboard.press('Control+PageDown');
  await expect(tab('tally')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+w');
  await expect(tab('tally')).toBeHidden();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(tab('tally')).toBeVisible();
});
