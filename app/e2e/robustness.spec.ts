import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { getPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import {
  answerOpenDialog,
  caretIn,
  caretLine,
  code,
  codeRegion,
  engineOf,
  expect,
  filterField,
  id,
  openFromFilter,
  projectOpen,
  screen,
  STRINGS_APK,
  tabs,
  test,
  treeRow,
} from './helpers';

const banner = (page: Page) => page.locator('[data-area="banner"]');
const restartButton = (page: Page) => banner(page).getByRole('button', { name: 'Restart engine' });
const said = (page: Page) => page.getByRole('status').filter({ hasText: 'The engine is back.' });
const STOPPED = 'The engine is stopped. Restart it to go on.';

const kill = async (app: ElectronApplication) => {
  process.kill(await engineOf(app), 'SIGKILL');
};

/** As the system does when memory runs out; a crash of its own may first be dumped, for minutes. */
const killWindow = async (app: ElectronApplication) => {
  const pid = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId(),
  );
  if (!pid) throw new Error('The window has no process');
  process.kill(pid, 'SIGKILL');
};

/** From wherever the focus is, F6 round the areas to the banner, and Enter. */
async function restartByKeyboard(page: Page): Promise<void> {
  for (let i = 0; i < 8; i++) {
    if (await restartButton(page).evaluate((b) => b === document.activeElement)) break;
    await page.keyboard.press('F6');
  }
  await expect(restartButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
}

test('the engine killed: all stays on screen, and Restart brings it all back', async ({
  launch,
}) => {
  const { app, page } = await launch();
  await projectOpen(page);
  // A smali tab, a graph, a tree with two branches open and a filter.
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  await expect(code(page, 'MainActivity.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+S');
  await expect(code(page, 'MainActivity.smali')).toBeVisible();
  await page.keyboard.press('Control+Shift+Enter');
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await page.keyboard.press('Control+Shift+K');
  await expect(tabs(page)).toHaveCount(3);
  const box = page.locator('[data-area="main"] [data-box][tabindex="0"]');
  await expect(box).toBeFocused();
  await filterField(page).fill('');
  await treeRow(page, 'pkg:com.forja').press('ArrowRight');
  await treeRow(page, 'pkg:com.forja.demo').press('ArrowRight');
  await expect(treeRow(page, id('Greeter'))).toBeVisible();
  await treeRow(page, 'res:').press('ArrowRight');
  await expect(treeRow(page, 'res:AndroidManifest.xml')).toBeVisible();
  await filterField(page).fill('Act');
  await expect(treeRow(page, id('MainActivity')).locator('mark')).toBeVisible();

  // Back on the Java, with the caret on a line that has a note.
  await tabs(page).filter({ hasText: 'Greeter' }).first().click();
  await expect(editor).toBeVisible();
  await caretIn(editor, 'concat');
  const line = await caretLine(page).innerText();
  await editor.press(';');
  await page.keyboard.type('checks the name');
  await page.keyboard.press('Enter');
  await expect(codeRegion(page).locator('.cm-note')).toHaveText('checks the name');
  await expect(editor).toBeFocused();
  // The panel needs the engine to say what a note is on: it has answered before it is killed.
  const panel = page.getByRole('region', { name: 'Notes', exact: true });
  await page.keyboard.press('Control+Shift+N');
  await expect(panel.getByRole('row').filter({ hasText: 'checks the name' })).toBeVisible();
  await page.keyboard.press('Control+Shift+N');
  await expect(panel).toBeHidden();
  // A file that is refused, and its notice closed: it does not come back with the crash.
  await answerOpenDialog(app, __filename);
  await page.keyboard.press('Control+o');
  const refused = page.getByRole('alert').filter({ hasText: 'robustness.spec.ts' });
  await expect(refused).toBeVisible();
  await refused.getByRole('button').click();
  await expect(refused).toBeHidden();
  await caretIn(editor, 'concat');

  await kill(app);
  await expect(banner(page).getByRole('alert')).toContainText('It was terminated by SIGKILL.');
  await expect(banner(page)).toContainText('stays on screen');
  await screen(page, '23-engine-stopped');
  // The code, the tabs, the note and the tree are still there, and the focus did not move.
  await expect(editor).toBeFocused();
  await expect(tabs(page)).toHaveCount(3);
  await expect(codeRegion(page).locator('.cm-note')).toHaveText('checks the name');
  await expect(treeRow(page, id('MainActivity'))).toBeVisible();
  await editor.press('Control+a');
  expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0)).toBeGreaterThan(
    100,
  );
  await caretIn(editor, 'concat');
  // A new note needs the engine; the one there is does not.
  await editor.press('Control+Home');
  await editor.press(';');
  await expect(codeRegion(page).getByRole('status').filter({ hasText: STOPPED })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  await caretIn(editor, 'concat');
  await editor.press(';');
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('checks the name');
  await page.keyboard.type(', twice');
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await expect(refused).toBeHidden();
  // From the panel, the note's line is not known: it says so and does not go to the class.
  await page.keyboard.press('Control+Shift+N');
  await panel.getByRole('row').filter({ hasText: 'checks the name' }).press('Enter');
  await expect(page.getByRole('contentinfo')).toContainText(STOPPED);
  expect(await caretLine(page).innerText()).toBe(line);
  await page.keyboard.press('Control+Shift+N');
  await page.keyboard.press('Control+n');
  await page.keyboard.type('Main');
  await expect(page.getByRole('dialog')).toContainText(STOPPED);
  await expect(page.getByRole('dialog')).not.toContainText('Error invoking');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // A class not on screen: it says why, and waits.
  await treeRow(page, id('MainActivity')).click();
  await tabs(page).filter({ hasText: 'MainActivity' }).click();
  await expect(code(page, 'MainActivity.smali')).toBeVisible();
  await filterField(page).fill('');
  await treeRow(page, 'res:AndroidManifest.xml').click();
  await expect(codeRegion(page).getByRole('status').filter({ hasText: STOPPED })).toBeVisible();
  await expect(tabs(page)).toHaveCount(4);

  await restartByKeyboard(page);
  await expect(said(page)).toHaveCount(1);
  await expect(banner(page)).toBeHidden();
  // The tab that was waiting loads.
  await expect(code(page, 'AndroidManifest.xml')).toBeVisible();
  await expect(tabs(page)).toHaveCount(4);
  await expect(treeRow(page, id('Greeter'))).toBeVisible();
  await expect(treeRow(page, 'res:AndroidManifest.xml')).toBeVisible();
  await tabs(page).filter({ hasText: 'Greeter' }).first().click();
  await expect(codeRegion(page).locator('.cm-note')).toHaveText('checks the name, twice');
  expect(await caretLine(page).innerText()).toBe(line);
  await tabs(page).filter({ hasText: 'Calls in' }).click();
  await expect(box).toBeVisible();
});

test('killed again and again: it says so, restarts only when told, and can be cancelled', async ({
  launch,
}) => {
  const { app, page, apk } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();

  for (const times of [1, 2]) {
    await kill(app);
    await expect(restartButton(page)).toBeVisible();
    await expect(banner(page)).not.toContainText('in a few minutes');
    await restartByKeyboard(page);
    await expect(banner(page), `restart ${times}`).toBeHidden();
    // The focus is back where it was before the banner was used.
    await expect(editor).toBeFocused();
  }
  await kill(app);
  await expect(banner(page)).toContainText('It has stopped 3 times in a few minutes.');
  await screen(page, '23-2-engine-stopped-again');

  // Killed while it reopens: stopped again, with the project still there.
  await restartByKeyboard(page);
  await expect(banner(page)).toContainText('Reopening');
  await screen(page, '23-1-engine-reopening');
  await expect.poll(() => engineOf(app).catch(() => 0)).toBeGreaterThan(0);
  await kill(app);
  // As it starts: it says so, and the project is still there.
  await expect(banner(page)).toContainText('The engine exited while starting');
  await expect(banner(page)).toContainText('It has stopped 3 times in a few minutes.');
  await expect(editor).toBeVisible();

  // Cancel, with the button that has the focus.
  await restartByKeyboard(page);
  const cancel = banner(page).getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(banner(page)).toContainText('The engine is stopped');
  await expect(restartButton(page)).toBeFocused();
  await expect(editor).toBeVisible();

  // And with the engine stopped, another APK opens.
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await expect(banner(page)).toBeHidden();
  await projectOpen(page);
  await expect(page.getByRole('banner')).toContainText('15 classes');
});

test('the window killed: Forja offers to reload it, and the project is still there', async ({
  launch,
}) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(code(page, 'Greeter.java')).toBeFocused();
  const engine = await engineOf(app);
  // The work goes to the main process a moment after.
  await page.waitForTimeout(1500);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = ((_window: unknown, options: { message: string; buttons: string[] }) => {
      Object.assign(globalThis, { asked: options });
      return new Promise((resolve) => {
        Object.assign(globalThis, {
          answer: () => {
            resolve({ response: 0, checkboxChecked: false });
          },
        });
      });
    }) as typeof dialog.showMessageBox;
  });
  await killWindow(app);
  const asked = () => app.evaluate(() => (globalThis as { asked?: unknown }).asked ?? null);
  await expect.poll(asked).toMatchObject({
    message: 'The window stopped working',
    buttons: ['Reload', 'Quit'],
  });
  await app.evaluate(() => {
    (globalThis as unknown as { answer: () => void }).answer();
  });
  // Playwright does not follow a page whose process died: it is asked through the app.
  const shown = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.webContents
        .executeJavaScript(
          `[document.querySelector('[role=tab][aria-selected=true]')?.textContent,
            [...document.querySelectorAll('*')].some((e) =>
              e.shadowRoot?.querySelector('.cm-content')?.textContent.includes('Hello, '))]`,
        )
        .catch(() => null),
    );
  await expect.poll(shown, { timeout: 20_000 }).toEqual([expect.stringContaining('Greeter'), true]);
  expect(await engineOf(app)).toBe(engine);
});

test('the window killed, Quit and then Cancel: it is offered again (#200)', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await caretIn(code(page, 'Greeter.java'), 'concat');
  await page.keyboard.press(';');
  await page.keyboard.type('not saved');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await app.evaluate(({ app: main, dialog }) => {
    const asked: string[] = [];
    Object.assign(globalThis, { asked });
    // Quit, as long as it cannot be saved; then Reload.
    dialog.showMessageBox = ((_window: unknown, { message }: { message: string }) => {
      asked.push(message);
      const response = asked.length === 1 ? 1 : message.startsWith('The window') ? 0 : 1;
      return Promise.resolve({ response, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
    // Its folder is a file by now.
    const fs = process.getBuiltinModule('node:fs');
    const folder = `${main.getPath('userData')}/projects`;
    fs.rmSync(folder, { recursive: true, force: true });
    fs.writeFileSync(folder, '');
  });
  await killWindow(app);
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked), {
      timeout: 20_000,
    })
    .toEqual([
      'The window stopped working',
      'The project could not be saved',
      'The window stopped working',
    ]);
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.isCrashed()))
    .toBe(false);
  // "Quit anyway", for the test to end.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () => Promise.resolve({ response: 0, checkboxChecked: false });
  });
});

test('the same APK opened again after a crash: tables and search do not say it is stopped (#200)', async ({
  launch,
}) => {
  const { app, page, apk } = await launch({ from: STRINGS_APK });
  await projectOpen(page);
  await kill(app);
  await expect(restartButton(page)).toBeVisible();
  const table = page.getByRole('region', { name: 'Strings table' });
  await page.keyboard.press('Control+Shift+L');
  await expect(table).toContainText(STOPPED);
  await page.keyboard.press('Control+Shift+F');
  await page.keyboard.type('Hello');
  await page.keyboard.press('Enter');
  const search = page.getByRole('region', { name: 'Search the APK' });
  await expect(search).toContainText(STOPPED);

  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await expect(banner(page)).toBeHidden();
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByRole('textbox', { name: 'Search for' })).toHaveValue('Hello');
  await expect(search).not.toContainText(STOPPED);
  await page.keyboard.press('Control+Shift+L');
  await expect(table.getByRole('row').nth(1)).toBeVisible();
  await expect(table).not.toContainText(STOPPED);
});

test('nothing is left in the temporary folder, whether the engine is killed or Forja quits (#200)', async ({
  launch,
}) => {
  const temp = mkdtempSync(join(tmpdir(), 'forja-e2e-tmp-'));
  const left = () => readdirSync(temp).filter((name) => /^(?:jadx|forja)-/.test(name));
  try {
    const { app, page } = await launch({ env: { TMPDIR: temp } });
    await projectOpen(page);
    const [first] = left();
    expect(left()).toEqual([expect.stringMatching(/^forja-engine-/)]);
    // jadx's own are inside.
    expect(readdirSync(join(temp, first ?? '')).join()).toContain('jadx-');
    await kill(app);
    await expect(restartButton(page)).toBeVisible();
    await expect.poll(left).toEqual([]);
    await restartByKeyboard(page);
    await expect(banner(page)).toBeHidden();
    expect(left()).toHaveLength(1);
    await app.close();
    expect(left()).toEqual([]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('the engine yields the CPU to the window, in every one of its threads', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  const engine = await engineOf(app);
  const nice = readdirSync(`/proc/${engine}/task`).map((thread) => {
    const stat = readFileSync(`/proc/${engine}/task/${thread}/stat`, 'utf8');
    // Field 19, counted from after the name, which may hold spaces.
    return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[16]);
  });
  expect(nice.length).toBeGreaterThan(10);
  // Tests run at a lower priority still keep theirs.
  expect([...new Set(nice)]).toEqual([Math.max(10, getPriority())]);
});

/** Keeps the name of every animation that runs for longer than a blink, frame by frame. */
const watchAnimations = (page: Page) =>
  page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const look = () => {
      for (const animation of document.getAnimations()) {
        const duration = Number(animation.effect?.getComputedTiming().duration ?? 0);
        if (animation.playState === 'running' && duration > 10) {
          const target = (animation.effect as KeyframeEffect).target;
          seen.add(`${target?.tagName ?? '?'}.${target?.className.toString() ?? ''}`);
        }
      }
      requestAnimationFrame(look);
    };
    look();
  });

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`with motion ${motion}, animations ${motion === 'reduce' ? 'do not run' : 'are seen'}`, async ({
    launch,
  }) => {
    const { app, page, apk } = await launch({ open: false });
    await page.emulateMedia({ reducedMotion: motion });
    await watchAnimations(page);
    await answerOpenDialog(app, apk);
    await page.keyboard.press('Control+o');
    await projectOpen(page);
    await page.keyboard.press('Control+n');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F1');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);
    // The control: without the preference the same steps do animate, so the watch can see it.
    if (motion === 'reduce') expect(seen).toEqual([]);
    else expect(seen).not.toEqual([]);
  });
}

test('no new window, navigation, permission or Node in the page', async ({ launch }) => {
  const { app, page } = await launch({ open: false });
  const url = page.url();
  expect(url).toMatch(/^forja:\/\/app\//);
  expect(await page.evaluate(() => window.open('https://example.com/') === null)).toBe(true);
  expect(app.windows()).toHaveLength(1);

  const answers = await page.evaluate(async () => ({
    notifications: await Notification.requestPermission(),
    // Asked, not used: a machine without a camera fails on that before any permission.
    camera: (await navigator.permissions.query({ name: 'camera' })).state,
    location: await new Promise<string>((done) => {
      navigator.geolocation.getCurrentPosition(
        () => {
          done('granted');
        },
        (e) => {
          done(e.code === e.PERMISSION_DENIED ? 'denied' : e.message);
        },
      );
    }),
    node: ['require', 'process', 'module', 'Buffer'].filter((name) => name in window),
  }));
  expect(answers).toEqual({
    notifications: 'denied',
    camera: 'denied',
    location: 'denied',
    node: [],
  });

  // Last, and checked from the main process: Playwright goes on waiting for a navigation that
  // was refused.
  await app.evaluate(({ BrowserWindow }) => {
    const refused: string[] = [];
    (globalThis as unknown as { refused: string[] }).refused = refused;
    BrowserWindow.getAllWindows()[0]?.webContents.on('will-navigate', (event) => {
      if (event.defaultPrevented) refused.push(event.url);
    });
  });
  await page.evaluate(() => {
    setTimeout(() => {
      window.location.assign('https://example.com/');
    }, 0);
  });
  await expect
    .poll(() => app.evaluate(() => (globalThis as unknown as { refused: string[] }).refused))
    .toEqual(['https://example.com/']);
  const after = await app.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    return [
      contents?.getURL(),
      (await contents?.executeJavaScript("document.querySelector('h1').textContent")) as string,
    ];
  });
  expect(after).toEqual([url, 'Forja']);
});
