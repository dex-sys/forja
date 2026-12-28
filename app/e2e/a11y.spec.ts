import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import allowed from './axe-allowed.json';
import {
  answerOpenDialog,
  axeSource,
  caretIn,
  code,
  codeRegion,
  engineOf,
  expect,
  filterField,
  CALLS_APK,
  FLOW_APK,
  HERMES_APK,
  STRINGS_APK,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
  treeRow,
  type AllowedViolation,
} from './helpers';

interface Violation {
  readonly state: string;
  readonly rule: string;
  readonly impact: string;
  readonly target: string;
  readonly why: string;
  readonly html: string;
}

// The part of axe's answer read here.
interface AxeResults {
  readonly violations: readonly {
    readonly id: string;
    readonly impact?: string;
    readonly nodes: readonly {
      readonly element?: Element;
      readonly failureSummary?: string;
      readonly html: string;
    }[];
  }[];
}

// The inventory of the build under test, for the licences pane.
test.beforeAll(() => {
  execFileSync(process.execPath, [resolve(__dirname, '../scripts/third-party-notices.mjs')]);
});

async function audit(page: Page, state: string): Promise<Violation[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource());
  const found = await page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(context: Document, options: object): Promise<AxeResults> };
    };
    const results = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      elementRef: true,
      // Preloading fetches stylesheets, which the app's CSP forbids.
      preload: false,
    });
    // What the list of exceptions calls an element: its role or tag and class, inside the part
    // of the window it is in. Axe's own selectors have ids that change from run to run.
    const describe = (el: Element) => {
      const name = (e: Element) => {
        const role = e.getAttribute('role');
        // CSS modules: `_name_1um3n_108` is `.name`, whatever the file looks like today.
        const own = /^_([A-Za-z]+)_/.exec(e.classList[0] ?? '')?.[1];
        return `${e.tagName.toLowerCase()}${role ? `[role=${role}]` : ''}${own ? `.${own}` : ''}`;
      };
      const landmarks = '[role=dialog], [role=menu], [role=tablist], [data-area]';
      const parent = el.parentElement;
      // A bare element says nothing: its parent does.
      const itself =
        parent && !/[.[]/.test(name(el)) ? `${name(parent)} > ${name(el)}` : name(el);
      const around = parent?.closest(landmarks);
      return around ? `${name(around)} ${itself}` : itself;
    };
    return results.violations.flatMap((v) =>
      v.nodes.map((n) => ({
        rule: v.id,
        impact: v.impact ?? 'unknown',
        target: n.element ? describe(n.element) : '?',
        why: n.failureSummary ?? '',
        html: n.html,
      })),
    );
  });
  return found.map((v) => ({ state, ...v }));
}

const key = (v: { rule: string; target: string }) => `${v.rule} at ${v.target}`;

/** Fails for a violation that is not in the list, and for one in the list that is gone. */
async function judge(found: readonly Violation[], info: TestInfo): Promise<void> {
  const path = info.outputPath('axe-violations.json');
  writeFileSync(path, JSON.stringify(found, null, 2));
  await info.attach('axe-violations', { path, contentType: 'application/json' });
  const list: readonly AllowedViolation[] = allowed;
  const known = new Set(list.map(key));
  const seen = new Set(found.map(key));
  expect
    .soft(
      [...new Set(found.filter((v) => !known.has(key(v))).map((v) => `${v.state}: ${key(v)}`))],
      'violations not in axe-allowed.json',
    )
    .toEqual([]);
  expect
    .soft(
      [...known].filter((k) => !seen.has(k)),
      'entries of axe-allowed.json that no longer happen',
    )
    .toEqual([]);
}

/** From the menu bar, by the keyboard: Help, and its last command. */
async function openAbout(page: Page): Promise<void> {
  await page.keyboard.press('F10');
  await expect(page.getByRole('menuitem', { name: 'File', exact: true })).toBeFocused();
  await page.keyboard.press('h');
  await expect(page.getByRole('menuitem', { name: 'Help', exact: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menu', { name: 'Help' })).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'About Forja' })).toBeFocused();
  await page.keyboard.press('Enter');
}

test('axe finds no new WCAG A or AA violation on any screen', async ({ launch }, info) => {
  const { app, page, apk } = await launch({ open: false });
  // A dialog half faded in has no real colours yet.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const found: Violation[] = [];
  const check = async (state: string) => {
    found.push(...(await audit(page, state)));
  };
  await check('welcome');

  // The error state: a file that is not an APK.
  await answerOpenDialog(app, __filename);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('alert')).toBeVisible();
  await check('welcome with an error');

  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toContainText('class Greeter');
  await check('tree and code');

  await editor.press('Control+f');
  const bar = codeRegion(page).getByRole('search', { name: 'Find in the code' });
  await bar.getByRole('textbox', { name: 'Find' }).fill('count');
  await expect(bar.getByRole('status')).toHaveText(/of \d/);
  await check('find bar');
  await bar.getByRole('textbox', { name: 'Find' }).press('Escape');

  await caretIn(editor, 'greet');
  await editor.press('Shift+F12');
  await expect(page.getByRole('region', { name: 'Usages' })).toContainText('usages in');
  await check('usages');
  await page.keyboard.press('Shift+Escape');

  await editor.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Code actions' })).toBeVisible();
  await check('code menu');
  await page.keyboard.press('Escape');

  // A note (S3-05): its box, what it draws on the line, the panel and the box there.
  await caretIn(editor, 'concat');
  await editor.press(';');
  const note = page.getByRole('dialog', { name: /^Note on / });
  await expect(note.getByRole('textbox')).toBeFocused();
  await page.keyboard.type('checks the name');
  await check('note box');
  await page.keyboard.press('Enter');
  await expect(codeRegion(page).locator('.cm-note')).toBeVisible();
  await check('a note on its line');
  await page.keyboard.press('Control+Shift+N');
  const notes = page.getByRole('region', { name: 'Notes', exact: true });
  await expect(notes.locator('[role=row][data-key]').first()).toBeFocused();
  await check('notes panel');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F2');
  await expect(note.getByRole('textbox')).toBeFocused();
  await check('note box in the panel');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+N');
  await expect(notes).toBeHidden();
  await editor.focus();

  // A bookmark (S3-04): its flag, the panel's other side and the box of its name.
  await caretIn(editor, 'count', 1);
  await editor.press('Control+F11');
  await expect(codeRegion(page).locator('.cm-bookmarks .cm-bookmark')).toBeVisible();
  await check('a bookmark on its line');
  await page.keyboard.press('Control+Shift+B');
  const bookmarks = page.getByRole('region', { name: 'Bookmarks', exact: true });
  await expect(bookmarks.locator('[role=row][data-key]').first()).toBeFocused();
  await check('bookmarks panel');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F2');
  await expect(page.getByRole('dialog', { name: /^Name of the bookmark on / })).toBeVisible();
  await check('bookmark name box');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+B');
  await expect(bookmarks).toBeHidden();
  await editor.focus();

  // The graph of a value (S3-16).
  await caretIn(editor, 'str');
  await editor.press('Control+Shift+t');
  await expect(page.locator('[data-box]').first()).toBeFocused();
  await check('trace');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('a');
  await check('trace, find');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+w');
  await expect(editor).toBeVisible();

  // The menu bar (S2-23): a menu with radios and disabled rows, and the submenu.
  await page.keyboard.press('F10');
  await page.keyboard.press('v');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', { name: 'View' })).toBeVisible();
  await check('menu bar, View');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Open recent' })).toBeVisible();
  await check('menu bar, Open recent');
  // One at a time: an Escape sent while a menu is still closing is lost.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Open recent' })).toBeHidden();
  await expect(page.getByRole('menuitem', { name: 'Open recent' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'File' })).toBeHidden();
  const file = page.getByRole('menubar').getByRole('menuitem', { name: 'File' });
  await expect(file).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(file).not.toBeFocused();

  await page.keyboard.press('Control+n');
  const box = page.getByRole('dialog', { name: 'Go to class or symbol' });
  await box.getByRole('combobox').or(box.getByRole('textbox')).fill('greet');
  await expect(box.getByRole('option').first()).toBeVisible();
  await check('go to class');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();

  // The command palette (S2-06), with commands that cannot be done now.
  await page.keyboard.press('Control+Shift+P');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('option').first()).toBeVisible();
  await check('command palette');
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();

  await page.keyboard.press('Control+Shift+F');
  const search = page.getByRole('region', { name: 'Search the APK' });
  await search.getByRole('textbox', { name: 'Search for' }).fill('greet');
  await search.getByRole('textbox', { name: 'Search for' }).press('Enter');
  await expect(search.getByRole('row', { name: /^Resources \d/ })).toBeVisible();
  await expect(search.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await check('search');

  await filterField(page).fill('');
  const resources = treeRow(page, 'res:');
  await resources.press('ArrowRight');
  await treeRow(page, 'res:AndroidManifest.xml').press('Enter');
  await expect(code(page, 'AndroidManifest.xml')).toContainText('manifest');
  await check('resources');

  await page.keyboard.press('F1');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await check('shortcuts sheet');
  await page.keyboard.press('Escape');
  // It gives the focus back a frame after it closes: a menu opened before that would lose it.
  await expect(code(page, 'AndroidManifest.xml')).toBeFocused();

  // "About Forja" (S3-10), both panes; the licences with the inventory built above.
  await openAbout(page);
  const about = page.getByRole('dialog', { name: 'About Forja' });
  await expect(about.getByRole('button', { name: 'Copy details' })).toBeVisible();
  await check('about');
  await about.getByRole('tab', { name: 'Licences' }).click();
  await expect(about.locator('pre')).toContainText('TERMS AND CONDITIONS');
  await check('about, licences');
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();

  // Settings (S3-07).
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByRole('switch', { name: 'Ligatures' })).toBeVisible();
  await check('settings');
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();

  // The strings table (S2-11), with a language beside its default, its menu and its usages.
  await answerOpenDialog(app, STRINGS_APK);
  await page.keyboard.press('Control+o');
  // The one before is still on screen until this one opens.
  await expect(page.getByRole('banner')).toContainText('forja-strings.apk');
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+L');
  const table = page.getByRole('region', { name: 'Strings table' });
  await expect(table.locator('[role=row][data-key]:focus')).toContainText('app_name');
  await check('strings table');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+F12');
  await expect(page.getByRole('region', { name: 'Usages' })).toContainText('Screen');
  await check('strings table, usages');
  await page.keyboard.press('Shift+Escape');
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'String actions' })).toBeVisible();
  await check('strings table, menu');
  await page.keyboard.press('Escape');
  await table.getByRole('combobox', { name: 'Language' }).selectOption('es');
  await expect(table.getByRole('status')).toHaveText('2 strings');
  await check('strings table, another language');

  // A React Native app (S3-14): the notice and the two tables of its bundle.
  await answerOpenDialog(app, HERMES_APK);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('button', { name: 'Open it' })).toBeVisible();
  await projectOpen(page);
  await check('React Native notice');
  await page.getByRole('button', { name: 'Open it' }).press('Enter');
  const hermes = page.getByRole('group', { name: 'Hermes bytecode' });
  await expect(hermes.locator('[role=row][data-key]:focus')).toBeVisible();
  await check('Hermes strings');
  await hermes.getByRole('radio', { name: 'Functions' }).press('Space');
  await expect(hermes.getByRole('grid', { name: 'Functions' })).toBeVisible();
  await check('Hermes functions');

  // The flow graph (S2-17), of an APK whose methods branch: yes, no, a loop and the tags.
  await answerOpenDialog(app, FLOW_APK);
  await page.keyboard.press('Control+o');
  // Open, and not only asked for: opening empties the filter.
  await expect(page.getByRole('banner')).toContainText('forja-flow.apk');
  await projectOpen(page);
  await openFromFilter(page, 'Shapes', 'Lcom/forja/flow/Shapes;');
  const shapes = code(page, 'Shapes.java');
  await expect(shapes).toBeFocused();
  // Only the lines in sight are drawn: `sum`, which has a loop, may be further down.
  await expect(async () => {
    if ((await shapes.getByText('sum', { exact: true }).count()) === 0) await shapes.press('PageDown');
    await expect(shapes.getByText('sum', { exact: true }).first()).toBeVisible({ timeout: 500 });
  }).toPass();
  await caretIn(shapes, 'sum');
  await shapes.press('Space');
  await expect(page.locator('[data-box]').first()).toBeFocused();
  await check('flow graph');

  // The calls of a class (S2-18): folded and unfolded classes, notes and tags.
  await answerOpenDialog(app, CALLS_APK);
  await page.keyboard.press('Control+o');
  await expect(page.getByRole('banner')).toContainText('forja-calls.apk');
  await projectOpen(page);
  await openFromFilter(page, 'Vault', 'Lcom/forja/calls/Vault;');
  await expect(code(page, 'Vault.java')).toBeFocused();
  // In the class: on its first line the caret is outside it.
  await caretIn(code(page, 'Vault.java'), 'Vault');
  await page.keyboard.press('Control+Shift+K');
  const calls = page.getByRole('region', { name: 'Calls graph' });
  await expect(calls.locator('[data-box]').first()).toBeFocused();
  // Only what is in sight is drawn: all of it.
  await page.keyboard.press('0');
  await calls.getByRole('button', { name: /^Class com\.forja\.calls\.Crypto,/ }).press('e');
  await expect(calls.locator('[aria-expanded=true]')).toBeFocused();
  await check('calls graph');

  // The calls of a method (S2-19): boxes opened by hand, their buttons and the details.
  await calls.getByRole('button', { name: /^check\(/ }).press('Enter');
  await expect(code(page, 'Vault.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+G');
  const around = page.getByRole('region', { name: 'Call graph' });
  await expect(around.locator('[data-box]')).toHaveCount(1);
  await expect(around.locator('[data-box]')).toBeFocused();
  await page.keyboard.press('[');
  await expect(around.locator('[data-box]')).not.toHaveCount(1);
  await check('call graph');

  // The project without its engine (S3-11).
  process.kill(await engineOf(app), 'SIGKILL');
  await expect(page.getByRole('button', { name: 'Restart engine' })).toBeVisible();
  await check('engine stopped');

  await judge(found, info);
});

/**
 * Presses Tab `stops` times and says which of the stops show no focus ring. Two kinds of them show
 * the focus their own way: where text is written, the caret and the frame around it; and the
 * splitters, whose line gets thicker.
 */
async function withoutRing(page: Page, stops: number): Promise<string[]> {
  const bare = new Set<string>();
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body) return null;
      if (el.matches('input, textarea, [contenteditable=true], [role=separator]')) return null;
      const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(el);
      const seen = outlineStyle !== 'none' && outlineColor !== 'rgba(0, 0, 0, 0)';
      if (seen && parseFloat(outlineWidth) >= 2) return null;
      const label = el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 40);
      return `${el.getAttribute('role') ?? el.tagName.toLowerCase()} ${label}`;
    });
    if (name !== null) bare.add(name);
  }
  return [...bare];
}

test('each stop of the Tab key shows the focus, and the editor only its caret', async ({
  launch,
}) => {
  const { app, page, apk } = await launch({ open: false });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const bare: Record<string, string[]> = { welcome: await withoutRing(page, 5) };
  await screen(page, '30-1-focus-recent');

  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  bare.empty = await withoutRing(page, 12);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveCSS('outline-style', 'none');
  await expect(page.locator('section[data-code] [class*=_host_]')).toHaveCSS('outline-style', 'none');
  await screen(page, '30-2-focus-editor');
  bare.code = await withoutRing(page, 16);

  await page.keyboard.press('F1');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  bare.shortcuts = await withoutRing(page, 4);
  await sheet.getByRole('textbox').press('Tab');
  await expect(sheet.getByRole('region')).toBeFocused();
  await screen(page, '30-3-focus-shortcuts');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  await openAbout(page);
  const about = page.getByRole('dialog', { name: 'About Forja' });
  await expect(about.getByRole('button', { name: 'Copy details' })).toBeVisible();
  bare.about = await withoutRing(page, 6);
  await about.getByRole('tab', { name: 'Licences' }).click();
  await expect(about.locator('pre')).toContainText('TERMS AND CONDITIONS');
  bare.licences = await withoutRing(page, 6);

  for (const [where, stops] of Object.entries(bare)) expect(stops, where).toEqual([]);
});
