// Tracing a value (S3-16): from the code to the graph and back, with the keyboard and the mouse.
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  caretIn,
  code,
  codeRegion,
  expect,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  TRACE_APK,
  treeRow,
} from './helpers';

const id = (name: string) => `Lcom/forja/trace/${name};`;
const pane = (page: Page) => page.getByRole('region', { name: 'Trace of a value' });
const graph = (page: Page) =>
  pane(page).getByRole('group', { name: 'Where the value comes from and goes to' });
const box = (page: Page, name: string) =>
  graph(page).getByRole('button', { name: new RegExp(`^${name}, in `) });
const details = (page: Page) =>
  pane(page).getByRole('complementary', { name: 'Details of the selected function' });

/** The functions drawn, in any order. */
async function drawn(page: Page): Promise<string[]> {
  const names = await graph(page).locator('[data-box]').evaluateAll((all) =>
    all.map((el) => el.getAttribute('aria-label')?.split(', in ')[0] ?? ''),
  );
  return names.sort();
}

/** The controls of the toolbar that lie on the next one, or past its end. */
const overlaps = (page: Page) =>
  pane(page)
    .locator('p', { hasText: 'Trace of' })
    .evaluate((title) => {
      const bar = title.parentElement;
      if (!bar) return ['no toolbar'];
      const end = bar.getBoundingClientRect().right;
      const parts = [...bar.children].map((el) => [el, el.getBoundingClientRect()] as const);
      return parts.flatMap(([el, box], i) => {
        const next = parts[i + 1]?.[1].left ?? end;
        const spills = el.scrollWidth > el.clientWidth && el !== title;
        return box.right > next + 0.5 || spills ? [el.textContent] : [];
      });
    });

/** How many functions there are, in the foot. */
const summaryOf = (page: Page) => pane(page).getByRole('status').filter({ hasText: 'function' });

/** Where the graph is: the pan and the zoom. */
const view = (page: Page) =>
  graph(page).evaluate((el) => (el.firstElementChild as HTMLElement).style.transform);

/** What the lines say, in any order. */
const labels = async (page: Page) =>
  (
    await graph(page)
      .locator('button[aria-hidden=true]')
      .evaluateAll((all) => all.map((el) => el.getAttribute('title') ?? ''))
  ).sort();

test('a parameter, its graph and back, all with the keyboard', async ({ launch }) => {
  const { page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Direct', id('Direct'));
  const editor = code(page, 'Direct.java');
  // middle(str2, 7)
  await caretIn(editor, 'str2', 1);
  await editor.press('Control+Shift+t');

  const tab = tabs(page).and(page.getByRole('tab', { name: 'Trace of str2' }));
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(tabs(page)).toHaveCount(2);
  await expect(box(page, 'start')).toBeFocused();
  // count(), nothing() and unrelated() are called on the way, and never get the value.
  expect(await drawn(page)).toEqual(['end', 'first', 'last', 'middle', 'start']);
  expect(await labels(page)).toEqual([
    'argument 1',
    'argument 2',
    '→ argument 1, ← returned',
    '→ argument 1, ← returned',
  ]);
  await expect(summaryOf(page)).toHaveText('5 functions.');
  await screen(page, '40-trace');

  await page.keyboard.press('ArrowLeft');
  await expect(box(page, 'first')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(box(page, 'start')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(box(page, 'end')).toBeFocused();
  await expect(details(page)).toContainText('end');
  await page.keyboard.press('+');
  const before = await view(page);

  // Enter goes to the line where the value comes in; Back, to the graph as it was.
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await expect(editor.locator('.cm-activeLine')).toContainText('public static String end(String str)');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(box(page, 'end')).toBeFocused();
  expect(await view(page)).toBe(before);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');

  // One way at a time.
  await pane(page).getByRole('radio', { name: 'Comes from' }).press('Space');
  await expect.poll(() => drawn(page)).toEqual(['first', 'start']);
  await pane(page).getByRole('radio', { name: 'Goes to' }).press('Space');
  await expect.poll(() => drawn(page)).toEqual(['end', 'last', 'middle', 'start']);
  await screen(page, '41-trace-goes-to');

  // Esc to the tree, F6 back, and the tab closes as any other.
  await page.keyboard.press('Escape');
  await expect(treeRow(page, id('Direct'))).toBeFocused();
  await tab.click();
  await page.keyboard.press('Control+w');
  await expect(tab).toHaveCount(0);
  await expect(editor).toBeVisible();
});

test('the context menu, the mouse on the graph, and a library', async ({ launch }) => {
  const { page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Outside', id('Outside'));
  const editor = code(page, 'Outside.java');
  // get(0) is Java's: the code has no link there.
  await editor.getByText('get', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Trace this value/ }).click();
  await expect(page.getByRole('tab', { name: 'Trace of get' })).toHaveAttribute('aria-selected', 'true');
  await expect(box(page, 'show')).toBeVisible();
  expect(await drawn(page)).toEqual(expect.arrayContaining(['List.get', 'show', 'sink']));
  await expect(box(page, 'List.get')).toContainText('Library');
  await screen(page, '42-trace-library');

  // The wheel pans and a drag too, opening nothing; Ctrl+wheel zooms the graph, not the window.
  const at = await box(page, 'show').boundingBox();
  if (!at) throw new Error('No box');
  const from = await view(page);
  await page.mouse.move(at.x + 20, at.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(pane(page)).toBeVisible();
  const dragged = await view(page);
  expect(dragged).not.toBe(from);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect.poll(() => view(page)).not.toBe(dragged);
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1);
  await pane(page).getByRole('button', { name: 'Fit the graph' }).click();
  await expect.poll(() => view(page)).not.toBe(dragged);

  // A click on nothing leaves the graph with its keys.
  const fitted = await view(page);
  await graph(page).click({ position: { x: 4, y: 4 } });
  await expect(box(page, 'show')).toBeFocused();
  await page.keyboard.press('+');
  await expect.poll(() => view(page)).not.toBe(fitted);
  await page.keyboard.press('0');

  // A click on a box, and one on a way of the side panel, go to the code.
  await box(page, 'show').click();
  await expect(editor.locator('.cm-activeLine')).toContainText('sink(this.list.get(0));');
  await codeRegion(page).getByRole('button', { name: 'Back' }).click();
  await box(page, 'sink').focus();
  await details(page).getByRole('button', { name: /^Outside\.show/ }).first().click();
  await expect(editor.locator('.cm-activeLine')).toContainText('sink(this.list.get(0));');
});

test('from the menu bar; off where there is no value, and in smali', async ({ launch }) => {
  const { page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Dispatch', id('Dispatch'));
  const editor = code(page, 'Dispatch.java');
  const go = page.getByRole('menubar').getByRole('menuitem', { name: 'Go', exact: true });
  const trace = page.getByRole('menu', { name: 'Go' }).getByRole('menuitem', { name: /^Trace this value/ });

  await caretIn(editor, 'class');
  await go.click();
  await expect(trace).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  // port.send(str): whoever implements Port may get it.
  await caretIn(editor, 'str', 5);
  await go.click();
  await trace.click();
  await expect(box(page, 'byPort')).toBeVisible();
  // One class implements Port: it can only be that one.
  expect(await drawn(page)).toEqual(['byPort', 'send']);
  expect(await labels(page)).toEqual(['argument 1']);
  await page.keyboard.press('Control+w');

  // Shape.draw() has two: the value may go to either, and the lines say so in words.
  await caretIn(editor, 'str', 3);
  await go.click();
  await trace.click();
  await expect(box(page, 'byParent')).toBeVisible();
  // byParent to each, Round.draw to the one it overrides, and what they return, to sink().
  expect(await labels(page)).toEqual([
    'argument 1, possible',
    '↑ argument 1, possible, ↓ returned, possible',
    '→ argument 1, possible, ← returned, possible',
    '→ argument 1, possible, ← returned, possible',
  ]);
  await screen(page, '43-trace-possible');
  await pane(page).getByRole('button', { name: 'Possible paths' }).press('Space');
  await expect.poll(() => drawn(page)).toEqual(['byParent']);
  await expect(pane(page)).toContainText('The filters hide every other function.');

  await page.keyboard.press('Control+w');
  await expect(editor).toBeVisible();
  await editor.press('Control+Shift+s');
  const smali = code(page, 'Dispatch.smali');
  await expect(smali).toBeFocused();
  await go.click();
  await expect(trace).toHaveAttribute('aria-disabled', 'true');
});

test('possible paths and library functions off and on, with the keyboard', async ({ launch }) => {
  const { app, page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Callback', id('Callback'));
  const editor = code(page, 'Callback.java');
  // Its declaration: attach(Button button)
  await caretIn(editor, 'button');
  await editor.press('Control+Shift+t');
  await expect(box(page, 'attach')).toBeFocused();
  const all = ['Button.setOnClickListener', 'attach', 'onClick', 'sink'];
  await expect.poll(() => drawn(page)).toEqual(all);
  await screen(page, '44-trace-callback');

  const filters = pane(page).getByRole('group', { name: 'Show' });
  const possible = filters.getByRole('button', { name: 'Possible paths' });
  const libraries = filters.getByRole('button', { name: 'Library functions' });
  const status = summaryOf(page);
  // Back from the graph: the zoom buttons, then the toggles.
  for (let i = 0; i < 10; i++) {
    if (await libraries.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press('Shift+Tab');
  }
  await expect(libraries).toBeFocused();

  // The library is the only way to onClick: it stays.
  await page.keyboard.press('Space');
  await expect(libraries).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => drawn(page)).toEqual(all);
  await expect(status).toHaveText('4 functions.');

  await page.keyboard.press('Shift+Tab');
  await expect(possible).toBeFocused();
  await page.keyboard.press('Space');
  await expect.poll(() => drawn(page)).toEqual(['attach']);
  await expect(status.filter({ hasText: 'hidden' })).toHaveText('1 function. 3 hidden.');
  await expect(pane(page)).toContainText('The filters hide every other function.');
  // The details do not say that there is no way on: it is hidden.
  await expect(details(page)).toContainText('The filters hide 1 way here.');
  await expect(details(page)).not.toContainText('No way on was found.');

  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect.poll(() => drawn(page)).toEqual(['Button.setOnClickListener', 'attach']);
  await expect(status).toHaveText('2 functions. 2 hidden.');
  await screen(page, '45-trace-filters');

  // The narrowest window: nothing in the toolbar lies on anything else.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(900, 600);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(900);
  await expect(possible).toBeVisible();
  await expect(libraries).toBeVisible();
  await screen(page, '46-trace-filters-narrow');
  expect(await overlaps(page)).toEqual([]);
});

/** Traces `Wide.all(String value)`: 163 functions, more than a graph holds at first. */
async function traceWide(page: Page): Promise<void> {
  await openFromFilter(page, 'Wide', id('Wide'));
  const editor = code(page, 'Wide.java');
  await caretIn(editor, 'value');
  await editor.press('Control+Shift+t');
}

test('the limit, one branch and then all, with the keyboard', async ({ launch }) => {
  const { page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await traceWide(page);
  await expect(box(page, 'all')).toBeFocused();
  await expect(summaryOf(page)).toHaveText('100 functions. The limit of 100 leaves out 63 more.');
  await expect(pane(page).getByRole('button', { name: 'Show 100 more' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const right = box(page, 'right');
  await expect(right).toBeFocused();
  await expect(details(page).getByRole('button', { name: 'Follow it' })).toBeVisible();
  await screen(page, '47-trace-limit');

  const before = await right.boundingBox();
  await page.keyboard.press('e');
  await expect(summaryOf(page)).toHaveText('125 functions. The limit of 125 leaves out 38 more.');
  await expect(right).toBeFocused();
  await expect(right).toHaveAttribute('aria-current', 'true');
  const after = await right.boundingBox();
  expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
  expect(after?.y).toBeCloseTo(before?.y ?? 0, 0);

  // Dragged while it grows: the graph stays under the pointer.
  const canvas = await graph(page).boundingBox();
  if (!canvas) throw new Error('No graph');
  const at = { x: canvas.x + 40, y: canvas.y + 40 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 10);
  await page.keyboard.press('Shift+E');
  await expect(summaryOf(page)).toHaveText('163 functions.');
  await expect(right).toBeFocused();
  const grown = await right.boundingBox();
  await page.mouse.move(at.x + 50, at.y + 15);
  await expect
    .poll(async () => ((await right.boundingBox())?.x ?? 0) - (grown?.x ?? 0))
    .toBeCloseTo(20, 0);
  expect(((await right.boundingBox())?.y ?? 0) - (grown?.y ?? 0)).toBeCloseTo(5, 0);
  await page.mouse.up();
  await expect(pane(page).getByRole('button', { name: /^(Show 100 more|Follow it)$/ })).toHaveCount(0);
  await screen(page, '48-trace-expanded');
});

test('find in the graph, the minimap and panning', async ({ launch }) => {
  const { page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  await traceWide(page);
  await expect(box(page, 'all')).toBeFocused();
  await expect(summaryOf(page)).toContainText('100 functions');

  await page.keyboard.press('Control+f');
  const bar = pane(page).getByRole('search', { name: 'Find in the graph' });
  const field = bar.getByRole('textbox', { name: 'Find' });
  await expect(field).toBeFocused();
  await page.keyboard.type('r1');
  const count = bar.getByRole('status');
  await expect(count).toHaveText(/^1 of \d+$/);
  const total = ((await count.textContent()) ?? '').split(' of ')[1] ?? '';
  await page.keyboard.press('Enter');
  await expect(count).toHaveText(`2 of ${total}`);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await expect(count).toHaveText(`${total} of ${total}`);
  await page.keyboard.press('F3');
  await expect(count).toHaveText(`1 of ${total}`);
  await expect(field).toBeFocused();
  await expect(box(page, 'r10')).toHaveAttribute('aria-current', 'true');
  await expect(box(page, 'r10')).toHaveAccessibleName(/, match$/);
  await expect(box(page, 'r10')).toBeInViewport();
  await screen(page, '49-trace-find');

  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(box(page, 'r10')).toBeFocused();
  // F3 with the bar closed opens it and steps; the focus goes on to the match.
  await page.keyboard.press('F3');
  await expect(count).toHaveText(`2 of ${total}`);
  await expect(box(page, 'r11')).toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('r1');
  // Esc from the graph closes the bar too, before it leaves.
  await box(page, 'r11').focus();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(box(page, 'r11')).toBeFocused();

  // The minimap moves the view and leaves the focus; Shift and an arrow pan it.
  const at = await view(page);
  const map = graph(page).locator('div[aria-hidden=true]:has(svg)');
  await map.click({ position: { x: 4, y: 4 } });
  await expect.poll(() => view(page)).not.toBe(at);
  await expect(box(page, 'r11')).toBeFocused();
  const x = () =>
    graph(page).evaluate(
      (el) => new DOMMatrix((el.firstElementChild as HTMLElement).style.transform).m41,
    );
  const from = await x();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(x).toBeCloseTo(from - 80, 0);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(x).toBeCloseTo(from, 0);

  // Edit > Find, from the menu bar.
  const menubar = page.getByRole('menubar');
  await menubar.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Find in the code/ }).click();
  await expect(field).toBeFocused();
  await menubar.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Find next/ }).click();
  await expect(count).toHaveText(`3 of ${total}`);
});

test('seen before it ends, stopped and continued', async ({ launch }) => {
  const { app, page } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  // The first answer with its first functions only, and the next one held until the test says.
  await app.evaluate(({ ipcMain }) => {
    type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
    interface Graph {
      nodes: unknown[];
      edges: { from: number; to: number }[];
    }
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const start = handlers.get('trace:start');
    const more = handlers.get('trace:more');
    if (!start || !more) throw new Error('No handlers');
    const held = new Promise<void>((resolve) => {
      (globalThis as { forjaGoOn?: () => void }).forjaGoOn = resolve;
    });
    handlers.set('trace:start', async (event, ...args) => {
      const answer = (await start(event, ...args)) as { graph: string };
      const whole = JSON.parse(answer.graph) as Graph;
      const first = {
        ...whole,
        nodes: whole.nodes.slice(0, 3),
        edges: whole.edges.filter((e) => e.from < 3 && e.to < 3),
      };
      return { ...answer, graph: JSON.stringify(first), done: false };
    });
    handlers.set('trace:more', async (event, ...args) => {
      await held;
      return more(event, ...args);
    });
  });
  await traceWide(page);
  await expect(box(page, 'all')).toBeFocused();
  expect(await drawn(page)).toEqual(['all', 'left', 'right']);
  await expect(pane(page)).toContainText('Tracing…');

  await pane(page).getByRole('button', { name: 'Stop' }).press('Enter');
  await expect(pane(page)).toContainText('Stopped: the graph is not complete.');
  await expect(box(page, 'all')).toBeFocused();
  expect(await drawn(page)).toEqual(['all', 'left', 'right']);
  await screen(page, '50-trace-stopped');

  await pane(page).getByRole('button', { name: 'Continue' }).press('Enter');
  await app.evaluate(() => {
    (globalThis as { forjaGoOn?: () => void }).forjaGoOn?.();
  });
  await expect(summaryOf(page)).toContainText('100 functions. The limit of 100');
  await expect(box(page, 'all')).toBeFocused();
});

/** Makes the "Save" dialogs answer `path`, or nothing; and keeps the name each one proposes. */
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

test('exported to one HTML file that asks nothing of the network', async ({ launch }, info) => {
  // Its name is HTML, as an APK may be called.
  const bad = '<img src=x onerror=alert(1)>.apk';
  copyFileSync(TRACE_APK, info.outputPath(bad));
  const { app, page, home } = await launch({ from: info.outputPath(bad) });
  await projectOpen(page);
  await openFromFilter(page, 'Direct', id('Direct'));
  const editor = code(page, 'Direct.java');
  await caretIn(editor, 'str2', 1);
  await editor.press('Control+Shift+t');
  await expect(box(page, 'start')).toBeFocused();
  const foot = pane(page).getByRole('status');

  // Cancelled: nothing is written, nothing is said.
  await answerSaveDialog(app, null);
  await page.keyboard.press('Control+e');
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { proposed: string[] }).proposed))
    .toEqual(['trace-str2.html']);
  await expect(foot.last()).toHaveText('');

  // It cannot be written there.
  await answerSaveDialog(app, join(home, 'nowhere', 'trace.html'));
  await page.keyboard.press('Control+e');
  await expect(pane(page).getByRole('alert')).toContainText('The graph was not exported.');

  const file = join(home, 'trace.html');
  await answerSaveDialog(app, file);
  await page.keyboard.press('Control+e');
  await expect(foot.last()).toHaveText('Exported.');
  await expect(pane(page).getByRole('alert')).toHaveCount(0);
  await expect(box(page, 'start')).toBeFocused();
  await screen(page, '51-trace-exported');

  const text = readFileSync(file, 'utf8');
  expect(text).toContain("default-src 'none'");
  expect(text).not.toContain('<img');
  // Nor where the APK was, nor any other place of the machine.
  expect(text).not.toContain(home);
  expect(text).not.toMatch(/https?:|file:/);

  // In a browser window with nothing of the app: what it asks for is what is written down.
  const opened = app.waitForEvent('window');
  await app.evaluate(async ({ BrowserWindow, session }, path) => {
    const seen = globalThis as unknown as { asked: string[] };
    seen.asked = [];
    const own = session.fromPartition('exported');
    own.webRequest.onBeforeRequest((details, answer) => {
      seen.asked.push(details.url);
      answer({});
    });
    const win = new BrowserWindow({ webPreferences: { session: own, sandbox: true } });
    win.setContentSize(1280, 800);
    await win.loadFile(path);
  }, file);
  const doc = await opened;
  const problems: string[] = [];
  doc.on('console', (message) => problems.push(message.text()));
  doc.on('dialog', (dialog) => {
    problems.push(dialog.message());
    void dialog.dismiss();
  });
  await expect(doc.getByRole('heading', { level: 1 })).toHaveText('Trace of str2, in Direct.start');
  await expect(doc.getByText(bad, { exact: true })).toBeVisible();
  await expect(doc.locator('img')).toHaveCount(0);
  const functions = await drawn(page);
  await expect(doc.locator('#functions tbody tr')).toHaveCount(functions.length);

  // Zoom and pan, with the keyboard and with the buttons.
  const seenOf = () => doc.locator('#graph > svg').getAttribute('viewBox');
  const before = await seenOf();
  await doc.getByRole('group', { name: 'Where the value comes from and goes to' }).focus();
  await doc.keyboard.press('+');
  const near = await seenOf();
  expect(near).not.toBe(before);
  await doc.keyboard.press('ArrowRight');
  expect(await seenOf()).not.toBe(near);
  await doc.getByRole('button', { name: 'Fit' }).click();
  expect(await seenOf()).toBe(before);
  await screen(doc, '52-trace-document');
  expect(problems).toEqual([]);
  expect(await app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked)).toEqual([
    expect.stringMatching(/^file:.*trace\.html$/),
  ]);
});

test('exported from the menu bar and with the button', async ({ launch }) => {
  const { app, page, home } = await launch({ from: TRACE_APK });
  await projectOpen(page);
  const item = page.getByRole('menuitem', { name: /^Export the trace/ });
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await expect(item).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await openFromFilter(page, 'Direct', id('Direct'));
  const editor = code(page, 'Direct.java');
  await caretIn(editor, 'str2', 1);
  await editor.press('Control+Shift+t');
  await expect(box(page, 'start')).toBeFocused();
  await answerSaveDialog(app, join(home, 'menu'));
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await item.click();
  // The extension is the app's.
  await expect.poll(() => existsSync(join(home, 'menu.html'))).toBe(true);
  // The file is there a moment before the export ends, and until then another one is not taken.
  await expect(pane(page).getByRole('status').filter({ hasText: 'Exported.' })).toBeVisible();
  await answerSaveDialog(app, join(home, 'button.html'));
  await pane(page).getByRole('button', { name: 'Export the graph as HTML…' }).click();
  await expect.poll(() => existsSync(join(home, 'button.html'))).toBe(true);
});
