/** A live session (S5-06): an app of a phone, the scripts in it and what they say. */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { answerSaveDialog, expect, projectOpen, screen, test } from './helpers';
import { unzip } from './project-zip';
import { fakes, openFrida, PIXEL, region, SERVER, violations, type FakePhone } from './phones';

const APP = 'com.forja.login';
const apps = (pid: number) => [
  { id: APP, name: 'Login', pid },
  { id: 'com.android.settings', name: 'Settings', pid: 31 },
  { id: 'org.example.notes', name: 'Notes', pid: 0 },
];
const phoneWith = (pid: number, change: Partial<FakePhone> = {}): FakePhone => ({ ...PIXEL, ...SERVER, apps: apps(pid), ...change });

const button = (page: Page, name: string) => region(page).getByRole('button', { name, exact: true });
const row = (page: Page, file: string) =>
  region(page).getByRole('listbox', { name: 'Scripts of the project' }).getByRole('option').filter({ hasText: file });
const picker = (page: Page) => region(page).getByRole('combobox', { name: 'App' });
const text = (page: Page) => region(page).getByRole('textbox', { name: 'Console of the session' });
const line = (page: Page, said: string) => text(page).locator('.cm-line').filter({ hasText: said });
const editor = (page: Page, file: string) => region(page).getByRole('textbox', { name: `Script ${file}` });
const saved = (page: Page) => region(page).getByText('Saved with the project', { exact: true });

async function newScript(page: Page, name: string, source: string) {
  await button(page, 'New script').click();
  await expect(region(page).getByRole('textbox', { name: 'Name of the script' })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(row(page, `${name}.js`)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor(page, `${name}.js`)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(source);
}

test('attaches to an app, loads the scripts, and says what they say', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(4881)]);
  const { page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await newScript(page, 'log-network', "console.log('GET /login');\nconsole.warn('no pinning');\nboom();\n");
  await newScript(page, 'accept-any-pin', "Java.perform(function () {\n  console.log('isValid(alice, 0000) = false, now true');\n});\n");
  await region(page).getByRole('switch', { name: 'Load when attached' }).press('Space');
  await expect(row(page, 'accept-any-pin')).toContainText('Off');
  await expect(button(page, 'Load')).toHaveCount(0); // in no app

  // The one of another APK is chosen: this one has no such package.
  await expect(picker(page)).toHaveValue('');
  await picker(page).selectOption(APP);
  await screen(page, 's5-06-choose');
  await button(page, 'Attach').click();
  await expect(region(page).getByText('Attached', { exact: true })).toBeVisible();
  await expect(page.getByText(`Frida: attached to ${APP}`)).toBeVisible();
  await expect(row(page, 'log-network')).toContainText('Loaded');
  await expect(row(page, 'accept-any-pin')).toContainText('Off');
  await expect(line(page, `Attached to ${APP} (4881)`)).toHaveText(/^\d\d:\d\d:\d\d {2}Attached/);
  await expect(line(page, 'GET /login')).toHaveText(/^\d\d:\d\d:\d\d {2}log-network\.js {2}GET \/login$/);
  await expect(line(page, 'no pinning')).toContainText('log-network.js  warning  no pinning');

  // By hand, what is typed goes with it.
  await editor(page, 'accept-any-pin.js').click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type("console.log('second');\n");
  await page.keyboard.press('Control+Enter');
  await expect(line(page, 'second')).toHaveCount(1);
  await expect(line(page, 'now true')).toHaveCount(1);
  await expect(row(page, 'accept-any-pin')).toContainText('Loaded');
  await expect(editor(page, 'accept-any-pin.js')).toBeFocused();
  await expect(line(page, 'Loaded accept-any-pin.js')).toBeInViewport({ ratio: 1 });
  await screen(page, 's5-06-session');
  expect(await violations(page)).toEqual([]);

  await page.keyboard.type('// one more');
  await expect(row(page, 'accept-any-pin')).toContainText('Loaded, changed since');
  await button(page, 'Reload').click();
  await expect(line(page, 'Reloaded accept-any-pin.js')).toHaveCount(1);
  await expect(row(page, 'accept-any-pin')).not.toContainText('changed since');
  await button(page, 'Unload').click();
  await expect(line(page, 'Unloaded accept-any-pin.js')).toHaveCount(1);
  await expect(row(page, 'accept-any-pin')).toContainText('Off');

  // An error takes to its line, with the mouse and with the keyboard.
  // As anybody would, with the wheel, that lets go of the end, and the pointer there first: a click
  // in the same frame as the scroll goes elsewhere.
  await text(page).hover();
  await page.mouse.wheel(0, -60);
  await line(page, "'boom' is not defined").getByText('log-network.js:3').hover();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await line(page, "'boom' is not defined").getByText('log-network.js:3').click();
  await expect(editor(page, 'log-network.js')).toBeFocused();
  await expect(editor(page, 'log-network.js').locator('.cm-activeLine')).toHaveText('boom();');
  await row(page, 'accept-any-pin').click();
  await line(page, "'boom' is not defined").hover({ position: { x: 5, y: 5 } });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await line(page, "'boom' is not defined").click({ position: { x: 5, y: 5 } });
  await expect(text(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor(page, 'log-network.js')).toBeFocused();

  // One that is not JavaScript says where, and the version before stays.
  await page.keyboard.press('Control+End');
  await page.keyboard.type('let x = @@');
  await page.keyboard.press('Control+Enter');
  await expect(line(page, 'the one before is still loaded')).toContainText('log-network.js:4  error  Not loaded: SyntaxError');
  await expect(row(page, 'log-network')).toContainText('Loaded, changed since');

  await button(page, 'Detach').click();
  await expect(line(page, `Detached from ${APP}`)).toHaveCount(1);
  await expect(button(page, 'Attach')).toBeVisible();
  await expect(row(page, 'log-network')).not.toContainText('Loaded');
});

test('only the hours are at the edge of the console, and what is copied is as it was', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(4881)]);
  const { app, page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  const fake = '14:28:52 warning com.bank was closed.';
  const long = `long ${'and longer '.repeat(60)}`;
  await newScript(page, 'a', `console.log('one\\n${fake}');\nconsole.log('${long}');\n`);
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(APP);
  await button(page, 'Attach').click();
  await expect(line(page, 'and longer')).toHaveCount(1);
  /** Where each row of a line begins. */
  const edges = (said: string) =>
    line(page, said).evaluate((el) => {
      const all = document.createRange();
      all.selectNodeContents(el);
      const rows = new Map<number, number>();
      for (const { top, left } of all.getClientRects()) {
        const row = Math.round(top / 4);
        rows.set(row, Math.min(rows.get(row) ?? Infinity, left));
      }
      return [...rows.values()];
    });
  const [hours = 0, ...wrapped] = await edges('and longer');
  expect(wrapped.length).toBeGreaterThan(0);
  const [under = 0] = await edges(fake);
  for (const left of [under, ...wrapped]) expect(left).toBeGreaterThan(hours + 40);
  await screen(page, 's7-02-console');

  await button(page, 'Copy').click();
  await expect(region(page).getByText('Copied', { exact: true })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain(`one\n${fake}\n`);
});

test('filters, copies, saves and clears the console', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(4881)]);
  const { app, page, home } = await launch({ env: phone.env });
  await projectOpen(page);
  const project = join(home, 'login.forja');
  await answerSaveDialog(app, project);
  await page.getByRole('menuitem', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save project as…' }).click();
  await expect.poll(() => existsSync(project)).toBe(true);
  await openFrida(page);
  await newScript(page, 'a', "console.log('token=abc');\nconsole.warn('careful');\n");
  await newScript(page, 'b', "console.error('bad');\n");
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(APP);
  await button(page, 'Attach').click();
  await expect(line(page, 'Loaded b.js')).toHaveCount(1);
  const all = text(page).locator('.cm-line');
  await expect(all).toHaveCount(6);

  const field = region(page).getByRole('textbox', { name: 'Filter the console' });
  await field.fill('TOKEN');
  await expect(all).toHaveCount(1);
  await expect(region(page).getByText('1 of 6 lines')).toBeVisible();
  await field.fill('nothing like it');
  await expect(region(page).getByText('0 of 6 lines')).toBeVisible();
  await field.press('Escape');
  await expect(all).toHaveCount(6);
  await region(page).getByRole('combobox', { name: 'Level' }).selectOption('Warnings and errors');
  await expect(all).toHaveText([/careful/, /bad/]);
  await region(page).getByRole('combobox', { name: 'Script' }).selectOption('b.js');
  await expect(all).toHaveText([/bad/]);
  await screen(page, 's5-06-filter');

  await button(page, 'Copy').click();
  await expect(region(page).getByText('Copied', { exact: true })).toBeVisible();
  expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toMatch(/^\d\d:\d\d:\d\d {2}b\.js {2}error {2}bad$/);

  // All of it, whatever is shown.
  const file = join(home, 'said.jsonl');
  writeFileSync(file, 'before', { mode: 0o644 });
  await answerSaveDialog(app, file);
  await button(page, 'Save…').click();
  await expect(region(page).getByText('Saved as said.jsonl')).toBeVisible();
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as object);
  expect(lines).toHaveLength(6);
  // What an app says may have passwords in it.
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(lines).toContainEqual(expect.objectContaining({ level: 'info', script: 'a.js', text: 'token=abc' }));
  expect(readFileSync(file, 'utf8')).not.toContain(PIXEL.id);
  // Nor is it in the project, which is shared.
  await expect.poll(() => Object.keys(unzip(project)).sort()).toEqual(['project.json', 'scripts/a.js', 'scripts/b.js']);

  await button(page, 'Full height').click();
  await expect(editor(page, 'b.js')).toHaveCount(0);
  await button(page, 'Show the script').click();
  await button(page, 'Clear').click();
  await expect(region(page).getByText('0 lines')).toBeVisible();
  await button(page, 'Reload').click();
  await expect(line(page, 'bad')).toHaveCount(1);
});

test('says why it ended, and attaches again in one go', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(0)]);
  const { page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await newScript(page, 'a', "console.log('from the start');\n");
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(APP);
  // It is closed: Forja opens it, and lets it go on once the scripts are in it.
  await button(page, 'Open').click();
  await expect(line(page, `Opened ${APP} (4242)`)).toHaveCount(1);
  await expect(line(page, 'from the start')).toHaveCount(1);

  phone.put([phoneWith(0)]);
  await expect(region(page).getByText('The app was closed', { exact: true })).toBeVisible();
  await expect(line(page, `${APP} was closed.`)).toHaveCount(1);
  await expect(page.getByText(/^Frida: attached/)).toHaveCount(0);
  await screen(page, 's5-06-ended');
  expect(await violations(page)).toEqual([]);
  await button(page, 'Attach again').click();
  await expect(region(page).getByText('Attached', { exact: true })).toBeVisible();
  await expect(line(page, 'from the start')).toHaveCount(2);

  // The cable.
  phone.put([]);
  await expect(region(page).getByText('The device was disconnected', { exact: true })).toBeVisible();
  await expect(button(page, 'Attach again')).toHaveCount(0);
  phone.put([phoneWith(5000)]);
  await button(page, 'Attach again').click();
  await expect(line(page, `Attached to ${APP} (5000)`)).toHaveCount(1);
  await button(page, 'Detach').click();

  // One that never answers is given up.
  phone.put([phoneWith(5000, { stuck: true })]);
  await button(page, 'Attach').click();
  await expect(region(page).getByText('Attaching…')).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(button(page, 'Attach')).toBeVisible();

  // Its tab closed, nothing goes on.
  phone.put([phoneWith(5000)]);
  await button(page, 'Attach').click();
  await expect(region(page).getByText('Attached', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+w');
  await expect(region(page)).toHaveCount(0);
  await expect.poll(phone.alive).toEqual([]);
});

test('a thousand messages a second never hold the window up', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(4881)]);
  const { page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await newScript(page, 'flood', 'flood(1000, 6);\n');
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(APP);
  await page.evaluate(() => {
    const w = window as unknown as { long: number[] };
    w.long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.long.push(Math.round(e.duration));
    }).observe({ type: 'longtask' });
  });
  const long = () => page.evaluate(() => (window as unknown as { long: number[] }).long);
  await button(page, 'Attach').click();
  await expect(row(page, 'flood')).toContainText('Loaded');
  const started = await long();
  await expect(line(page, 'call 6000 of')).toHaveCount(1, { timeout: 20_000 });
  const flooded = (await long()).slice(started.length);
  await info.attach('long-tasks', { body: JSON.stringify({ started, flooded }), contentType: 'application/json' });
  console.log(`long tasks: attaching ${JSON.stringify(started)}, flooded ${JSON.stringify(flooded)}`);
  await expect(region(page).getByText('6,002 lines')).toBeVisible();
  await expect(line(page, 'dropped')).toHaveCount(0);
  await screen(page, 's5-06-flood');
  // None here on its own (the target is 50 ms); with others beside it, and in CI, it says less.
  expect(Math.max(0, ...flooded)).toBeLessThan(250);

  // Up in it, it stays where it is.
  await button(page, 'Reload').click();
  // What it says goes by too fast to be looked for.
  await expect(region(page).getByText('6,002 lines')).toHaveCount(0);
  await text(page).click();
  await expect(text(page)).toBeFocused();
  await page.keyboard.press('Control+Home');
  await expect(line(page, 'Attached to')).toBeInViewport();
  await page.waitForTimeout(500);
  await expect(line(page, 'Attached to')).toBeInViewport();
  // The caret is there already, and the wheel went away from it.
  await text(page).hover();
  await page.mouse.wheel(0, 3000);
  await expect(line(page, 'Attached to')).not.toBeInViewport();
  await page.keyboard.press('Control+Home');
  await expect(line(page, 'Attached to')).toBeInViewport();
});

test('the terminal runs what is written, calls functions and sends messages', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([phoneWith(4881)]);
  const { app, page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await newScript(page, 'accept-any-pin', 'const Pin = 1;\nrpc.exports = {\n  check(user, pin) { // exported\n  },\n};\n');
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(APP);
  const terminal = region(page).getByRole('textbox', { name: 'Terminal' });
  await expect(terminal).toHaveCount(0);
  await button(page, 'Attach').click();
  await expect(row(page, 'accept-any-pin')).toContainText('Loaded');
  await terminal.click();
  await page.keyboard.type('Process.arch');
  await expect(line(page, '❯')).toHaveCount(0); // nothing until it is confirmed
  await page.keyboard.press('Enter');
  await expect(line(page, '❯ Process.arch')).toHaveText(/^\d\d:\d\d:\d\d {2}❯ Process\.arch$/);
  await expect(line(page, '"arm64"')).toHaveCount(1);
  await expect(terminal).toHaveText('Any JavaScript, in the app');

  // In a script, with more than one line.
  const place = region(page).getByRole('combobox', { name: 'Where' });
  await place.selectOption('in accept-any-pin.js');
  await terminal.click();
  await page.keyboard.type('if (Pin)');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('go()');
  await page.keyboard.press('Enter');
  await expect(line(page, 'accept-any-pin.js  ❯ if (Pin)')).toHaveCount(1);
  await expect(line(page, '… ').filter({ hasText: 'go()' })).toHaveCount(1);
  await page.keyboard.type('nope');
  await page.keyboard.press('Enter');
  await expect(line(page, "error  ReferenceError: 'nope' is not defined")).toHaveCount(1);

  // Pasted, it waits to be confirmed.
  await app.evaluate(({ clipboard }) => clipboard.writeText("console.log('pasted');\n"));
  await page.keyboard.press('Control+v');
  await expect(terminal).toContainText("console.log('pasted');");
  await page.waitForTimeout(200);
  await expect(line(page, 'pasted')).toHaveCount(0);
  await page.keyboard.press('Control+c');
  await expect(terminal).toHaveText('Any JavaScript, in the app');

  // The history runs nothing by itself.
  for (const was of ['nope', 'if (Pin)go()']) {
    await page.keyboard.press('ArrowUp');
    await expect(terminal).toHaveText(was.startsWith('if') ? /^if \(Pin\)\s*go\(\)$/ : was);
  }
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowUp');
  await expect(terminal).toHaveText('Process.arch');
  await expect(line(page, '❯')).toHaveCount(3);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(terminal).toHaveText('Any JavaScript, in the app');

  // Tab completes, as far as it is sure, and then lets choose.
  await page.keyboard.type('Pi');
  await page.keyboard.press('Tab');
  await expect(terminal).toHaveText('Pin');
  await page.keyboard.press('Control+c');
  await page.keyboard.type('Process.en');
  await page.keyboard.press('Tab');
  const names = region(page).getByRole('listbox', { name: 'Names to complete with' });
  await expect(terminal).toHaveText('Process.enumerateM');
  await expect(names.getByRole('option')).toHaveText(['enumerateMallocRanges', 'enumerateModules']);
  await screen(page, 's5-10-complete');
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press('Tab');
  await expect(names.getByRole('option', { selected: true })).toHaveText('enumerateModules');
  await page.keyboard.press('Enter');
  await expect(names).toHaveCount(0);
  await expect(terminal).toHaveText('Process.enumerateModules');
  await page.keyboard.press('Control+c');

  // What never answers is given up.
  await page.keyboard.type('never()');
  await page.keyboard.press('Enter');
  await expect(region(page).getByText('Waiting for the app…')).toBeVisible();
  await screen(page, 's5-10-waiting');
  await page.keyboard.press('Control+c');
  await expect(line(page, 'Stopped waiting for the answer.')).toHaveCount(1);
  await expect(button(page, 'Stop waiting')).toHaveCount(0);

  // What the script exports.
  const mode = region(page).getByRole('combobox', { name: 'What to do' });
  await mode.selectOption('Call a function');
  await expect(region(page).getByRole('combobox', { name: 'Function' })).toContainText('check');
  await terminal.click();
  await page.keyboard.type('alice');
  await page.keyboard.press('Enter');
  await expect(region(page).getByText('The arguments have to be JSON')).toBeVisible();
  await page.keyboard.press('Control+c');
  await page.keyboard.insertText('"alice", [1, null]');
  await page.keyboard.press('Enter');
  await expect(line(page, '❯ check("alice", [1, null])')).toHaveCount(1);
  await expect(line(page, 'check [\\"alice\\",[1,null]]')).toHaveCount(1);
  await screen(page, 's5-10-call');
  await mode.selectOption('Send a message');
  await terminal.click();
  await page.keyboard.insertText('{"type": "go"}');
  await page.keyboard.press('Enter');
  await expect(line(page, 'got {"type":"go"}')).toHaveCount(1);

  await button(page, 'Full height').click();
  await expect(terminal).toBeVisible();
  await button(page, 'Show the script').click();
  await terminal.click();
  await page.keyboard.press('Escape');
  await expect(row(page, 'accept-any-pin')).toBeFocused();
  await terminal.click();
  await button(page, 'Detach').click();
  await expect(terminal).toHaveCount(0);
});

test('goes into another process of the app, or waits for it to begin (#260)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  const SYNC = `${APP}:sync`;
  const at = (...processes: { name: string; pid: number; uid?: number }[]) => {
    phone.put([{ ...phoneWith(4881), processes: [{ name: APP, pid: 4881 }, ...processes] }]);
  };
  at({ name: SYNC, pid: 50 });
  const { page } = await launch({ env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await newScript(page, 'hook', "console.log('from the start');\n");
  await expect(saved(page)).toBeVisible();
  await picker(page).selectOption(SYNC);
  await button(page, 'Attach').click();
  await expect(line(page, `Attached to ${SYNC} (50)`)).toHaveCount(1);
  await button(page, 'Detach').click();

  await button(page, 'Close and wait').click();
  await expect(region(page)).toContainText('Waiting for it to begin…');
  await expect(line(page, `Waiting for ${SYNC} to begin: open on the device what runs in it.`)).toHaveCount(1);
  expect(await violations(page)).toEqual([]);
  await screen(page, 's7-process-waiting');
  at();
  await expect(region(page)).toContainText('Waiting for it to begin…');
  // One of another app may be called the same: nothing goes into it.
  at({ name: SYNC, pid: 60, uid: 10999 });
  await expect(line(page, `One called ${SYNC} began that is not of ${APP}: nothing was put in it. Still waiting.`)).toHaveCount(1);
  await expect(line(page, 'from the start')).toHaveCount(1);
  at({ name: SYNC, pid: 51 });
  await expect(line(page, `Attached to ${SYNC} (51)`)).toHaveCount(1);
  await expect(line(page, 'from the start')).toHaveCount(2);

  // Given up, nothing is left waiting.
  await button(page, 'Detach').click();
  await button(page, 'Close and wait').click();
  await expect(region(page)).toContainText('Waiting for it to begin…');
  await button(page, 'Cancel').click();
  await expect(button(page, 'Close and wait')).toBeVisible();
});
