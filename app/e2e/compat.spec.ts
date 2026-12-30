// What earlier versions saved (S7-01): a project, the settings and the recent files of each one
// published since the first with projects, as it wrote them (e2e/fixtures/saved/README.md).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { TestInfo } from '@playwright/test';
import { caretLine, code, codeRegion, expect, id, openFromFilter, projectOpen, tabs, test } from './helpers';
import { fakes, openFrida, PIXEL, region, SERVER } from './phones';

const SAVED = resolve(__dirname, 'fixtures/saved');
const APK = join(SAVED, 'forja-fixtures.apk');
const VERSIONS = readdirSync(SAVED, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? [d.name] : []));

type Json = Record<string, unknown>;
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Json;

/** A HOME as that version left it. `change` is done to its project first. */
function homeOf(version: string, info: TestInfo, change: (project: Json) => Json = (p) => p) {
  const home = info.outputPath('home');
  const from = join(SAVED, version);
  const profile = join(home, '.config', 'Forja');
  mkdirSync(home, { recursive: true });
  cpSync(join(from, 'profile'), profile, { recursive: true });
  for (const file of readdirSync(profile, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.json')) continue;
    const text = readFileSync(join(profile, file), 'utf8');
    writeFileSync(join(profile, file), text.replaceAll('/media/ana', home));
  }
  if (existsSync(join(from, 'analysis.forja'))) {
    cpSync(join(from, 'analysis.forja'), join(home, 'analysis.forja'), { recursive: true });
  }
  const path = join(home, 'analysis.forja.json');
  writeFileSync(path, `${JSON.stringify(change(read(join(from, 'analysis.forja.json'))), null, 2)}\n`);
  return { home, path, project: read(path) };
}

test('there is one of each version published with projects', () => {
  const root = resolve(__dirname, '../..');
  const { version: now } = read(join(root, 'app/package.json'));
  const published = [...readFileSync(join(root, 'CHANGELOG.md'), 'utf8').matchAll(/^## \[(\d[^\]]*)\]/gm)]
    .flatMap(([, version = '']) => (/^0\.[12]\./.test(version) || version === now ? [] : [version]));
  expect(published).toContain('0.3.0');
  // The one missing is made as e2e/fixtures/saved/README.md says.
  expect(published.filter((version) => !VERSIONS.includes(version))).toEqual([]);
});

for (const version of VERSIONS) {
  test(`opens all that ${version} saved, and loses nothing when it saves`, async ({ launch }, info) => {
    // Fields that no version knows, such as those of a later one.
    const extra = { later: { kept: [1, 'two'] } };
    const each = (list: unknown) => (list as Json[]).map((one) => ({ ...one, ...extra }));
    const { home, path, project } = homeOf(version, info, (p) => {
      const ui = p.ui as Json;
      const frida = p.frida as Json | undefined;
      return {
        ...p,
        ...extra,
        inputs: each(p.inputs),
        renames: each(p.renames),
        notes: each(p.notes),
        bookmarks: each(p.bookmarks),
        ui: { ...ui, ...extra, tabs: each(ui.tabs), tree: { ...(ui.tree as Json), ...extra } },
        ...(frida && { frida: { ...frida, ...extra, scripts: each(frida.scripts) } }),
      };
    });
    const renamed = (project.renames as unknown[]).length > 0;
    const phone = fakes(info.outputPath());
    phone.put([{ ...PIXEL, ...SERVER }]);

    // Opening the APK finds the project, through the link in the profile.
    const first = await launch({ home, from: APK, env: phone.env });
    const { page } = first;
    await projectOpen(page);
    await expect(tabs(page)).toHaveText(['Greeter', 'LongList', 'Report']);
    await expect(tabs(page).nth(2)).toHaveAccessibleName('Report, preview');
    await expect(tabs(page).nth(2)).toHaveAttribute('aria-selected', 'true');
    await expect(caretLine(page)).toHaveText('5');
    await tabs(page).nth(1).click();
    await expect(code(page, 'LongList.smali')).toBeVisible();
    await tabs(page).nth(0).click();
    const greeter = code(page, 'Greeter.java');
    await expect(greeter).toContainText(renamed ? 'this.tally++' : 'this.count++');
    const greeting = codeRegion(page).locator('.cm-line', { hasText: 'concat' });
    await expect(greeting.locator('.cm-note')).toHaveText('checks the name');
    await expect(codeRegion(page).locator('.cm-bookmarks .cm-bookmark')).toHaveCount(1);
    if (existsSync(join(SAVED, version, 'profile/settings.json'))) {
      // 18 px, at 1.57.
      expect((await greeting.boundingBox())?.height).toBe(28);
      await page.keyboard.press('Control+,');
      const settings = page.getByRole('dialog', { name: 'Settings' });
      await expect(settings.getByRole('switch', { name: 'Ligatures' })).toBeChecked();
      await page.keyboard.press('Escape');
      await expect(settings).toBeHidden();
    }
    if (project.frida) {
      await openFrida(page);
      const script = region(page).getByRole('option').filter({ hasText: 'pin.js' });
      // Read and approved there: it is not asked again.
      await expect(script).toHaveText('pin.js');
      await script.click();
      await expect(region(page).getByRole('textbox', { name: 'Script pin.js' })).toHaveText('console.log("pin");');
    }

    // Something new, so that it is written again.
    await openFromFilter(page, 'MainActivity', id('MainActivity'));
    const main = code(page, 'MainActivity.java');
    await expect(main).toBeFocused();
    await main.press('Control+F11');
    await expect.poll(() => (read(path).bookmarks as unknown[]).length).toBe(2);
    await first.app.close();

    const { ui, bookmarks, createdWith, ...rest } = read(path);
    const { ui: uiBefore, bookmarks: marks, createdWith: madeBefore, ...before } = project;
    expect(rest).toEqual(before);
    expect(bookmarks).toEqual(expect.arrayContaining(marks as unknown[]));
    expect(ui).toMatchObject({ ...extra, tree: extra });
    expect((ui as { tabs: unknown[] }).tabs.slice(0, 2)).toMatchObject(
      (uiBefore as { tabs: { node: string; view: string }[] }).tabs.slice(0, 2).map(({ node, view }) => ({ node, view, ...extra })),
    );
    // The caret of the smali, which may be out of sight with the larger text.
    expect((ui as { tabs: unknown[] }).tabs[1]).toMatchObject({ line: 41 });
    // Whoever writes it last says so.
    expect(madeBefore).toMatchObject({ app: version });
    expect(createdWith).toMatchObject({ jadx: expect.any(String) });
    if (project.frida) expect(readFileSync(join(home, 'analysis.forja/scripts/pin.js'), 'utf8')).toBe('console.log("pin");');

    // The recent files, and it opens from them.
    const again = await launch({ home, from: APK, open: false });
    const recent = again.page.getByRole('grid', { name: 'Recent' });
    await expect(recent.getByRole('row')).toHaveCount(2);
    await recent.getByRole('row', { name: 'analysis.forja.json' }).click();
    await projectOpen(again.page);
    await expect(tabs(again.page).first()).toHaveText('Greeter');
  });
}

test('refuses a project of a later format, says why and leaves it as it was', async ({ launch }, info) => {
  const { home, path } = homeOf('0.5.0', info, (p) => ({ ...p, formatVersion: 3 }));
  const before = readFileSync(path);
  const { app, page } = await launch({ home, from: APK, file: path });
  await expect(page.getByText(/made by a newer Forja \(format 3\); this one reads format 2/).first()).toBeVisible();
  await app.close();
  // Nor by its APK, which opens without it.
  const by = await launch({ home, from: APK });
  await projectOpen(by.page);
  await expect(by.page.getByText(/was made by a newer Forja/).first()).toBeVisible();
  await openFromFilter(by.page, 'Greeter', id('Greeter'));
  const greeter = code(by.page, 'Greeter.java');
  await expect(greeter).toBeFocused();
  await greeter.press('Control+F11');
  await by.app.close();
  expect(readFileSync(path).equals(before)).toBe(true);
});
