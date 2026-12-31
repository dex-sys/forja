// Saves the same work with whatever version of Forja runs, for the fixtures of compat.spec.ts: see
// e2e/fixtures/saved/README.md. Not a test: it is run once for each version that is published.
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import {
  answerSaveDialog,
  caretIn,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  tabs,
  test,
} from '../helpers';
import { projectJson } from '../project-zip';
import { fakes, openFrida, PIXEL, region, SERVER } from '../phones';

const version = process.env.FORJA_SAVED_VERSION ?? '';
const OUT = resolve(__dirname, '../fixtures/saved', version);
const has = (what: string) => (process.env.FORJA_SAVED_WITH ?? '').split(',').includes(what);

async function type(page: Page, dialog: RegExp, text: string) {
  const field = page.getByRole('dialog', { name: dialog }).getByRole('textbox');
  await expect(field).toBeFocused();
  await field.fill(text);
  await field.press('Enter');
  await expect(page.getByRole('dialog', { name: dialog })).toBeHidden();
}

test.use({ actionTimeout: 10_000 });

test('saves a project, the settings and the recent files', async ({ launch }, info) => {
  test.skip(version === '', 'Only with FORJA_SAVED_VERSION, not in the benchmark');
  expect(version).toMatch(/^\d+\.\d+\.\d+(-rc\.\d+)?$/);
  expect(process.env.FORJA_E2E_APP, 'the published app, not the one of this folder').toBeTruthy();
  expect(existsSync(OUT), 'what a version saved is not made again').toBe(false);
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, ...SERVER }]);
  const { app, page, home, apk } = await launch({ env: phone.env });
  await projectOpen(page);

  await openFromFilter(page, 'Greeter', id('Greeter'));
  const greeter = code(page, 'Greeter.java');
  await expect(greeter).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await caretIn(greeter, 'concat');
  await greeter.press(';');
  await type(page, /^Note on /, 'checks the name');
  await greeter.press('Control+F11');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+Z');
  if (has('names')) {
    await caretIn(greeter, 'count');
    await greeter.press('n');
    await type(page, /^New name for /, 'tally');
    await expect(greeter).toContainText('this.tally++');
  }
  await expect(codeRegion(page).locator('.cm-bookmarks .cm-bookmark')).toHaveCount(1);

  await openFromFilter(page, 'LongList', id('LongList'));
  await expect(code(page, 'LongList.java')).toBeFocused();
  await page.keyboard.press('Control+Shift+Enter');
  await page.keyboard.press('Control+Shift+s');
  const smali = code(page, 'LongList.smali');
  await expect(smali).toBeVisible();
  for (let i = 0; i < 40; i++) await smali.press('ArrowDown');

  await openFromFilter(page, 'Report', id('Report'));
  const report = code(page, 'Report.java');
  await expect(report).toBeFocused();
  for (let i = 0; i < 4; i++) await report.press('ArrowDown');
  await expect(tabs(page)).toHaveText(['Greeter', 'LongList', 'Report']);

  if (has('settings')) {
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Settings' });
    await settings.getByRole('textbox').first().fill('18');
    await page.keyboard.press('Tab');
    const ligatures = settings.getByRole('switch', { name: 'Ligatures' });
    await ligatures.press('Space');
    await expect(ligatures).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
  }

  // One file since 1.0.0; a JSON and a folder before.
  const name = has('one-file') ? 'analysis.forja' : 'analysis.forja.json';
  const json = () => (has('one-file') ? projectJson(path) : readFileSync(path, 'utf8'));
  const path = join(home, name);
  await answerSaveDialog(app, path);
  await page.keyboard.press('Control+s');
  await expect.poll(() => existsSync(path)).toBe(true);

  if (has('scripts')) {
    await openFrida(page);
    await region(page).getByRole('button', { name: 'New script', exact: true }).click();
    await expect(region(page).getByRole('textbox', { name: 'Name of the script' })).toBeFocused();
    await page.keyboard.type('pin');
    await page.keyboard.press('Enter');
    await expect(region(page).getByRole('option').filter({ hasText: 'pin.js' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(region(page).getByRole('textbox', { name: 'Script pin.js' })).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('console.log("pin");');
    await expect(region(page).getByText('Saved with the project')).toBeVisible();
    await expect.poll(json).toContain('pin.js');
  }
  await app.close();

  const { createdWith } = JSON.parse(json()) as { createdWith: unknown };
  expect(createdWith).toMatchObject({ app: version });
  mkdirSync(OUT, { recursive: true });
  if (!existsSync(join(OUT, '../forja-fixtures.apk'))) copyFileSync(apk, join(OUT, '../forja-fixtures.apk'));
  copyFileSync(path, join(OUT, name));
  if (has('scripts') && !has('one-file')) cpSync(join(home, 'analysis.forja'), join(OUT, 'analysis.forja'), { recursive: true });
  const profile = join(home, '.config', 'Forja');
  for (const file of readdirSync(profile, { recursive: true, encoding: 'utf8' })) {
    if (!/^(projects\/.+\.json|(recent-files|settings|approved-scripts)\.json)$/.test(file)) continue;
    mkdirSync(dirname(join(OUT, 'profile', file)), { recursive: true });
    // Where it was: compat.spec.ts puts its own folder there.
    writeFileSync(join(OUT, 'profile', file), readFileSync(join(profile, file), 'utf8').replaceAll(home, '/media/ana'));
  }
});
