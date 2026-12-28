// The calls around a method (S2-19), opened by hand box by box, and the graphs as images: with the
// keyboard and the mouse.
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CALLS_APK,
  code,
  expect,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
} from './helpers';

const VAULT = 'Lcom/forja/calls/Vault;';
const pane = (page: Page) => page.getByRole('region', { name: 'Call graph' });
const graph = (page: Page) =>
  pane(page).getByRole('group', { name: 'The function and who calls whom around it' });
const boxes = (page: Page) => graph(page).locator('[data-box]');
const selected = (page: Page) => graph(page).locator('[data-box][aria-current=true]');
/** Its file is there a moment before the export ends, and until then another one is not taken. */
const exportedTo = async (region: Locator, path: string) => {
  await expect.poll(() => existsSync(path)).toBe(true);
  await expect(region.getByRole('status').filter({ hasText: 'Exported.' })).toBeVisible();
};
/** The box of a function, by the start of its spoken name. */
const fn = (page: Page, start: string) =>
  graph(page).locator(`[data-box][aria-label^="${start}, "]`);
const status = (page: Page) => pane(page).getByRole('status').filter({ hasText: 'function' });
const details = (page: Page) =>
  pane(page).getByRole('complementary', { name: 'Details of the selected box' });
const view = (page: Page) =>
  graph(page).evaluate((el) => (el.firstElementChild as HTMLElement).style.transform);

/** Puts the caret at the end of the line with `text`, scrolling the code until it is drawn. */
async function caretOn(editor: Locator, text: string | RegExp): Promise<void> {
  const line = editor.locator('.cm-line', { hasText: text }).first();
  await editor.press('Control+Home');
  await expect
    .poll(async () => {
      if ((await line.count()) > 0) return true;
      await editor.press('PageDown');
      return false;
    })
    .toBe(true);
  await line.click();
  await editor.press('End');
}

async function vault(page: Page): Promise<Locator> {
  await projectOpen(page);
  await openFromFilter(page, 'Vault', VAULT);
  const editor = code(page, 'Vault.java');
  await expect(editor).toBeFocused();
  return editor;
}

test('where there is no method to start at, it says why', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  // A class just opened: the caret on its first line.
  const count = await tabs(page).count();
  await editor.press('Control+Shift+G');
  const note = page.getByRole('status').filter({ hasText: 'call graph' });
  await expect(note).toHaveText(
    'Put the caret in a method, or on its name, to show its call graph.',
  );
  await expect(tabs(page)).toHaveCount(count);
  await screen(page, '70-ego-no-method');
  // Moving the caret takes it away.
  await editor.press('ArrowDown');
  await expect(note).toHaveCount(0);
  // A call to outside the APK is about that function, not the method around it.
  await caretOn(editor, '.equals(');
  await editor.getByText('equals', { exact: true }).first().click();
  await editor.press('Control+Shift+G');
  await expect(note).toHaveText(
    'The call graph starts at a method of the APK, and equals is not one.',
  );
  await expect(tabs(page)).toHaveCount(count);
});

test('Ctrl+Z in the graph undoes the graph, never a note behind it', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  const notes = page.getByRole('region', { name: 'Code' }).locator('.cm-note');
  await caretOn(editor, 'count(3);');
  await editor.press(';');
  await page.getByRole('dialog', { name: /^Note on / }).getByRole('textbox').fill('stays');
  await page.keyboard.press('Enter');
  await expect(notes).toHaveCount(1);
  await editor.press('Control+Shift+G');
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press(']');
  await expect(boxes(page)).toHaveCount(5);
  await page.keyboard.press('Control+z');
  await expect(boxes(page)).toHaveCount(1);
  // Nothing left to undo in it.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+w');
  await expect(notes).toHaveCount(1);
  await code(page, 'Vault.java').press('Control+z');
  await expect(notes).toHaveCount(0);
});

test('opened box by box, taken away and brought back, all with the keyboard', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+G');
  await expect(page.getByRole('tab', { name: 'Calls of open' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(boxes(page)).toHaveCount(1);
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\), in com\.forja\.calls\.Vault/);
  // Nothing opens by itself; each side says how many there are.
  const callees = graph(page).getByRole('button', { name: /^Show the \d+ that it calls$/ });
  await expect(callees).toBeVisible();
  await screen(page, '71-ego-start');
  const start = await selected(page).boundingBox();

  await page.keyboard.press('Tab');
  const side = graph(page).locator('[data-side]:focus');
  await expect(side).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Shift+Tab');
  await expect(selected(page)).toBeFocused();

  await page.keyboard.press(']');
  await expect(boxes(page)).toHaveCount(5);
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\)/);
  // The box opened stays where it was.
  const opened = await selected(page).boundingBox();
  expect(opened?.x).toBeCloseTo(start?.x ?? 0, 0);
  expect(opened?.y).toBeCloseTo(start?.y ?? 0, 0);
  await expect(graph(page).locator('[data-side="0"][data-way=callees]')).toHaveCount(0);
  await page.keyboard.press('[');
  await expect(boxes(page)).not.toHaveCount(5);
  await page.keyboard.press('0');
  const all = await boxes(page).count();
  await screen(page, '72-ego-opened');
  // No name is cut: each box has room for it.
  const cut = await boxes(page).evaluateAll((all) =>
    all
      .flatMap((box) => [...box.querySelectorAll(':scope > span')])
      .filter((span) => span.scrollWidth > span.clientWidth)
      .map((span) => span.textContent),
  );
  expect(cut).toEqual([]);

  // The start stays; another box goes alone, and comes back.
  await page.keyboard.press('Delete');
  await expect(boxes(page)).toHaveCount(all);
  await page.keyboard.press('ArrowRight');
  await expect(selected(page)).not.toHaveAccessibleName(/^open\(String\)/);
  const gone = (await selected(page).getAttribute('aria-label')) ?? '';
  await page.keyboard.press('Delete');
  await expect(boxes(page)).toHaveCount(all - 1);
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(boxes(page)).toHaveCount(all);
  await expect(selected(page)).toHaveAccessibleName(gone);
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press('Control+Shift+Z');
  await expect(boxes(page)).toHaveCount(all - 1);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(boxes(page)).toHaveCount(1);
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press('Control+Shift+Z');
  await expect(boxes(page)).toHaveCount(5);

  // Undone with the focus on a box that stays: it follows the selection back to the box opened.
  await page.keyboard.press('Home');
  await page.keyboard.press('[');
  await expect(boxes(page)).not.toHaveCount(5);
  await page.keyboard.press('ArrowRight');
  await expect(selected(page)).not.toHaveAccessibleName(/^open\(String\)/);
  await page.keyboard.press('Control+z');
  await expect(boxes(page)).toHaveCount(5);
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\)/);
  await expect(selected(page)).toBeFocused();

  // Enter goes to the code; Back, to the graph as it was.
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  const name = (await selected(page).getAttribute('aria-label')) ?? '';
  const at = await view(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: /\.java$/ })).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(selected(page)).toBeFocused();
  await expect(selected(page)).toHaveAccessibleName(name);
  expect(await view(page)).toBe(at);

  // Space shows the flow graph.
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(page.getByRole('tab', { name: 'Flow of open' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Control+w');

  // Asked again from the code: the same tab, with its start selected.
  await openFromFilter(page, 'Vault', VAULT);
  await caretOn(editor, 'count(3);');
  const count = await tabs(page).count();
  await editor.press('Control+Shift+G');
  await expect(tabs(page)).toHaveCount(count);
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\)/);
  await expect(selected(page)).toBeFocused();
  await expect(boxes(page)).toHaveCount(5);
  // Zoomed in on another box, the start out of sight: asked again, it comes into sight.
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 8; i++) await page.keyboard.press('+');
  const first = fn(page, 'open(String)');
  await expect(async () => {
    await page.keyboard.press('Shift+ArrowRight');
    await expect(first).not.toBeInViewport({ timeout: 500 });
  }).toPass();
  await openFromFilter(page, 'Vault', VAULT);
  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+G');
  await expect(selected(page)).toHaveAccessibleName(/^open\(String\)/);
  await expect(first).toBeInViewport();
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator(`aside [role=row][data-key="${VAULT}"]`)).toBeFocused();
});

test('with the mouse: the menus, the buttons of the boxes and of the details', async ({
  launch,
}) => {
  const { page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  await caretOn(editor, 'count(3);');
  await editor.getByText('check', { exact: true }).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Show call graph/ }).click();
  // The method named, not the one around it.
  await expect(page.getByRole('tab', { name: 'Calls of check' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.keyboard.press('Control+w');

  await caretOn(editor, 'count(3);');
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Go', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Show call graph/ }).click();
  await expect(boxes(page)).toHaveCount(1);
  await graph(page)
    .getByRole('button', { name: /^Show the \d+ that it calls$/ })
    .click();
  await expect(boxes(page)).toHaveCount(5);
  await expect(status(page)).toHaveText('5 functions.');

  // A second level, from a box that was just opened.
  await fn(page, 'log(String)').focus();
  await graph(page)
    .getByRole('button', { name: /^Show (the )?\d+ .*(it calls)$/ })
    .first()
    .click();
  await expect(boxes(page)).not.toHaveCount(5);
  const all = await boxes(page).count();
  await pane(page).getByRole('button', { name: 'Fit the graph' }).click();
  await screen(page, '73-ego-mouse');

  await fn(page, 'check(String)').click();
  await expect(activeLine(code(page, 'Vault.java'))).toContainText('check(String');
  await page.keyboard.press('Alt+ArrowLeft');
  await details(page).getByRole('button', { name: 'Remove from the graph' }).click();
  await expect(boxes(page)).toHaveCount(all - 1);
  await pane(page).getByRole('button', { name: 'Undo' }).click();
  await expect(boxes(page)).toHaveCount(all);
  await pane(page).getByRole('button', { name: 'Redo' }).click();
  await expect(boxes(page)).toHaveCount(all - 1);

  // A call of the details goes to its line.
  await pane(page).getByRole('button', { name: 'Undo' }).click();
  await fn(page, 'check(String)').focus();
  await details(page)
    .getByRole('button', { name: /Vault\.open/ })
    .click();
  await expect(activeLine(code(page, 'Vault.java'))).toContainText('check(');
  await page.keyboard.press('Alt+ArrowLeft');

  // A double click shows the flow graph, and not the code on the way.
  await fn(page, 'count(int)').dblclick();
  const flow = page.getByRole('tab', { name: 'Flow of count' });
  await expect(flow).toHaveAttribute('aria-selected', 'true');
  // Longer than a click waits for the second one.
  await page.waitForTimeout(600);
  await expect(flow).toHaveAttribute('aria-selected', 'true');
});

const activeLine = (editor: Locator) => editor.locator('.cm-activeLine');

test('what the graph cannot draw, it says', async ({ launch }) => {
  const { page } = await launch({ from: CALLS_APK });
  await projectOpen(page);
  const open = async (name: string, method: string) => {
    await openFromFilter(page, name, `Lcom/forja/calls/${name};`);
    const editor = code(page, `${name}.java`);
    await expect(editor).toBeFocused();
    await caretOn(editor, method);
    await editor.press('Control+Shift+G');
    await expect(selected(page)).toBeFocused();
  };

  // A call to Command.run may run this one, of 13: that is not that nobody calls it.
  await open('Command7', 'void run()');
  await expect(details(page)).toContainText('one of many that a call may run');
  await expect(details(page)).toContainText('No call names it, but calls through its interface');
  await expect(details(page)).not.toContainText('No function of the APK calls it.');
  await screen(page, '76-ego-shared');

  // The class of a lambda is not in the tree: its function opens where jadx writes it.
  await open('Hidden', 'void target()');
  await page.keyboard.press('[');
  await expect(boxes(page)).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  await expect(selected(page)).toHaveAccessibleName(/^close\(\)/);
  await page.keyboard.press('Enter');
  const hidden = code(page, 'Hidden.java');
  await expect(hidden).toBeFocused();
  await expect(activeLine(hidden)).toContainText('public final void close()');

  // 240 calls of one function: 200 at first, and the focus goes on to the new ones.
  await open('Busy', 'void hub()');
  await page.keyboard.press('[');
  await expect(boxes(page)).toHaveCount(13);
  const rows = details(page).getByRole('listitem');
  await expect(rows).toHaveCount(200);
  await details(page).getByRole('button', { name: 'Show 40 more' }).press('Enter');
  await expect(rows).toHaveCount(240);
  await expect(rows.nth(200).getByRole('button')).toBeFocused();
  // And it is seen to have it.
  await expect(rows.nth(200).getByRole('button')).toHaveCSS('outline-style', 'solid');
  await screen(page, '77-ego-many');
});

async function answerSaveDialog(app: ElectronApplication, path: string | null): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    const seen = globalThis as unknown as { proposed: (string | undefined)[] };
    seen.proposed = [];
    dialog.showSaveDialog = ((_: unknown, options: { defaultPath?: string }) => {
      seen.proposed.push(options.defaultPath);
      return Promise.resolve({ canceled: chosen === null, filePath: chosen ?? '' });
    }) as typeof dialog.showSaveDialog;
  }, path);
}

/** The size of a PNG and how many colours a sample of its pixels has, as Chromium reads it. */
async function pngOf(app: ElectronApplication, path: string) {
  return app.evaluate(({ nativeImage }, file) => {
    const image = nativeImage.createFromPath(file);
    const { width, height } = image.getSize();
    const pixels = image.toBitmap();
    const colours = new Set<number>();
    for (let i = 0; i + 4 <= pixels.length; i += 4 * 7) colours.add(pixels.readUInt32LE(i));
    return { width, height, colours: colours.size };
  }, path);
}

/** The SVG in a window with nothing of the app: what it shows and what it asks for. */
async function openAlone(app: ElectronApplication, path: string) {
  const opened = app.waitForEvent('window');
  await app.evaluate(async ({ BrowserWindow, session }, file) => {
    const seen = globalThis as unknown as { asked: string[] };
    seen.asked = [];
    const own = session.fromPartition(`exported-${String(Date.now())}`);
    own.webRequest.onBeforeRequest((details, answer) => {
      seen.asked.push(details.url);
      answer({});
    });
    const win = new BrowserWindow({ show: false, webPreferences: { session: own, sandbox: true } });
    win.setContentSize(1280, 800);
    await win.loadFile(file);
  }, path);
  const doc = await opened;
  const problems: string[] = [];
  doc.on('console', (message) => problems.push(message.text()));
  return {
    doc,
    problems,
    asked: () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked),
  };
}

test('brought back after its tab was closed, a graph goes on counting', async ({ launch }) => {
  const { app, page } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  // An engine that has not counted yet, for as long as `slow` says.
  await app.evaluate(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => Promise<{ graph: string } | null>;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const real = handlers.get('calls:around');
    if (!real) throw new Error('no handler');
    const seen = globalThis as unknown as { slow: boolean };
    seen.slow = true;
    handlers.set('calls:around', async (...args) => {
      const answer = await real(...args);
      if (!answer || !seen.slow) return answer;
      await new Promise((resolve) => setTimeout(resolve, 100));
      const graph = JSON.parse(answer.graph) as { nodes: object[] };
      const nodes = graph.nodes.map((n) => ({ ...n, callers: -1, callees: -1 }));
      return { graph: JSON.stringify({ ...graph, nodes }) };
    });
  });
  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+G');
  await expect(selected(page)).toBeFocused();
  await expect(graph(page)).toContainText('…');
  await page.keyboard.press('Control+w');
  await expect(pane(page)).toBeHidden();
  // Whatever was on its way has ended.
  await page.waitForTimeout(300);
  await app.evaluate(() => {
    (globalThis as unknown as { slow: boolean }).slow = false;
  });
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(selected(page)).toBeVisible();
  await expect(graph(page)).not.toContainText('…');
});

test('exported as PNG and SVG: the call graph, the calls of a class and a flow graph', async ({
  launch,
}, info) => {
  const { app, page, home } = await launch({ from: CALLS_APK });
  const editor = await vault(page);
  const item = page.getByRole('menuitem', { name: /^Export the image/ });
  const file = page.getByRole('menuitem', { name: 'File', exact: true });
  await file.click();
  await expect(item).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+G');
  await expect(selected(page)).toBeFocused();
  await page.keyboard.press(']');
  await expect(boxes(page)).toHaveCount(5);
  const said = status(page);

  // Cancelled: nothing is written, nothing is said.
  await answerSaveDialog(app, null);
  await page.keyboard.press('Control+e');
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { proposed: string[] }).proposed))
    .toEqual(['calls-of-open.png']);
  await expect(said).toHaveText('5 functions.');

  // It cannot be written there.
  await answerSaveDialog(app, join(home, 'nowhere', 'a.png'));
  await page.keyboard.press('Control+e');
  await expect(pane(page).getByRole('alert')).toContainText('The image could not be exported');

  const png = join(home, 'ego.png');
  await answerSaveDialog(app, png);
  await page.keyboard.press('Control+e');
  await expect(said).toHaveText('5 functions. Exported.');
  await expect(selected(page)).toBeFocused();
  const size = await pngOf(app, png);
  expect(size.width).toBeGreaterThan(600);
  expect(size.colours).toBeGreaterThan(20);
  await info.attach('ego.png', { path: png });

  // Without an extension it is a PNG; from the menu bar.
  await answerSaveDialog(app, join(home, 'menu'));
  await file.click();
  await item.click();
  await exportedTo(pane(page), join(home, 'menu.png'));

  const svg = join(home, 'ego.svg');
  await answerSaveDialog(app, svg);
  await pane(page).getByRole('button', { name: 'Export the image' }).click();
  await exportedTo(pane(page), svg);
  const text = readFileSync(svg, 'utf8');
  expect(text).not.toContain(home);
  expect(text).not.toMatch(/<script|<image|href=|url\(|<foreignObject/);
  const alone = await openAlone(app, svg);
  await expect(alone.doc.locator('text', { hasText: 'open(String)' })).toBeVisible();
  await screen(alone.doc, '74-ego-svg');
  expect(alone.problems).toEqual([]);
  expect(await alone.asked()).toEqual([expect.stringMatching(/^file:.*ego\.svg$/)]);
  await alone.doc.close();

  // The calls of the class, and a flow graph.
  await page.getByRole('tab', { name: /^Vault(, preview)?$/ }).click();
  await caretOn(editor, 'count(3);');
  await editor.press('Control+Shift+K');
  await expect(page.getByRole('tab', { name: 'Calls in Vault' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByRole('region', { name: 'Calls graph' }).locator('[data-box][aria-current=true]'),
  ).toBeFocused();
  for (const name of ['class.png', 'class.svg']) {
    await answerSaveDialog(app, join(home, name));
    await page.keyboard.press('Control+e');
    await exportedTo(page.getByRole('region', { name: 'Calls graph' }), join(home, name));
  }
  await page.getByRole('tab', { name: /^Vault(, preview)?$/ }).click();
  await caretOn(editor, 'count(3);');
  await editor.press('Space');
  await expect(page.getByRole('region', { name: 'Flow graph' }).locator('[data-box]')).not.toHaveCount(
    0,
  );
  for (const name of ['flow.png', 'flow.svg']) {
    await answerSaveDialog(app, join(home, name));
    await page.keyboard.press('Control+e');
    await exportedTo(page.getByRole('region', { name: 'Flow graph' }), join(home, name));
  }
  for (const name of ['ego', 'class', 'flow']) {
    expect((await pngOf(app, join(home, `${name}.png`))).colours).toBeGreaterThan(20);
    copy(join(home, `${name}.png`), `export-${name}.png`);
  }
  // A name that reads as markup is text in the SVG.
  const drawnClass = readFileSync(join(home, 'class.svg'), 'utf8');
  expect(drawnClass).toContain('&lt;clinit&gt;');
  expect(drawnClass).not.toContain('<clinit>');
  for (const name of ['class', 'flow']) {
    const other = await openAlone(app, join(home, `${name}.svg`));
    if (name === 'class') {
      await expect(other.doc.getByText('<clinit>', { exact: true })).toBeVisible();
      await expect(other.doc.locator('clinit')).toHaveCount(0);
    }
    await screen(other.doc, `75-${name}-svg`);
    expect(other.problems).toEqual([]);
    await other.doc.close();
  }
});

/** A file for the review, beside the screenshots. */
function copy(from: string, name: string): void {
  mkdirSync(join(__dirname, 'out', 'screens'), { recursive: true });
  copyFileSync(from, join(__dirname, 'out', 'screens', name));
}
