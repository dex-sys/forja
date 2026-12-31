/** "Patch the APK…" (S5-08), with an objection and an aapt that are not real. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { answerOpenDialog, answerSaveDialog, expect, projectOpen, screen, SUMMARY_APK, test } from './helpers';
import { fakes, onPath, openFrida, PIXEL, region, violations } from './phones';

const TOOLS = resolve(__dirname, 'fixtures/patch');
const BADGING = `package: name='com.forja.summary'\nlaunchable-activity: name='com.forja.summary.Main'`;
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Patch/ });

/** A gadget for arm64: only its start is looked at. */
function gadget(): Buffer {
  const data = Buffer.alloc(2_000);
  data.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  data.writeUInt16LE(3, 16);
  data.writeUInt16LE(183, 18);
  return data;
}

test('patches a copy of the APK, and says what comes out (S5-08)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([PIXEL]);
  const told = info.outputPath('told.json');
  const tell = (what: object) => {
    writeFileSync(told, JSON.stringify({ badging: BADGING, ...what }));
  };
  tell({ does: 'lies' });
  const env = { ...phone.env, PATH: `${TOOLS}:${phone.env.PATH}`, FORJA_FAKE_PATCH: told };
  const { app, page } = await launch({ from: SUMMARY_APK, env });
  await projectOpen(page);
  await openFrida(page);
  const open = region(page).getByRole('button', { name: 'Patch the APK…' });
  await open.press('Enter');
  const dialog = dialogOf(page);
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  await expect(dialog).toContainText('Forja can download version 17.31.1, about 10 MB, from github.com');
  await expect(dialog.getByRole('combobox', { name: 'Processor of the device' })).toHaveValue('arm64-v8a');
  await expect(button('Patch…')).toHaveCount(0);
  await screen(page, 's5-08-offer');
  expect(await violations(page, '[role=dialog]')).toEqual([]);

  // Nobody knows of which version it is: the download goes on there.
  const unnamed = info.outputPath('gadget.so');
  writeFileSync(unnamed, gadget());
  await answerOpenDialog(app, unnamed);
  await button('Choose a file…').press('Enter');
  await expect(dialog).toContainText('If it is not a 17.x, as the Frida of this computer');
  await expect(button('Download (10 MB)')).toBeVisible();

  const file = info.outputPath('frida-gadget-17.31.1-android-arm64.so');
  writeFileSync(file, gadget());
  await answerOpenDialog(app, file);
  await button('Choose another file…').press('Enter');
  await expect(dialog).toContainText('Version 17.31.1, kept by Forja.');
  await screen(page, 's5-08-ready');

  // objection says that it went well, and it did not.
  const to = info.outputPath('patched.apk');
  await answerSaveDialog(app, to);
  await button('Patch…').press('Enter');
  await expect(dialog).toContainText('It was not patched: what came out does not have the gadget.');
  await dialog.getByText('What objection said').press('Enter');
  await expect(dialog.getByRole('region', { name: 'What objection said' })).toContainText('Signed the new APK');
  await screen(page, 's5-08-not-patched');
  expect(await violations(page, '[role=dialog]')).toEqual([]);
  expect(existsSync(to)).toBe(false);

  // Given up half way: Esc does not leave it going on behind.
  tell({ does: 'slow' });
  await button('Patch…').press('Enter');
  await expect(dialog).toContainText('Taking the APK apart…');
  await expect(button('Cancel')).toBeFocused();
  await expect(dialog.getByRole('switch', { name: 'Wait for Forja at start' })).toBeDisabled();
  const bar = dialog.getByRole('progressbar', { name: 'How far the patch is' });
  await expect(bar).toHaveAttribute('aria-valuenow', '12');
  await expect(bar).toBeInViewport({ ratio: 1 });
  expect((await bar.boundingBox())?.width).toBeGreaterThan(100);
  await expect(dialog).toContainText(/12 %\d+ s/);
  await screen(page, 's5-08-patching');
  expect(await violations(page, '[role=dialog]')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(button('Cancel')).toBeVisible();
  await button('Cancel').press('Enter');
  await expect(button('Close')).toBeFocused();
  await expect(bar).toHaveCount(0);

  tell({});
  await dialog.getByRole('switch', { name: 'Wait for Forja at start' }).press('Space');
  await button('Patch…').press('Enter');
  await expect(dialog).toContainText('Patched, and checked');
  await expect(dialog.locator('code')).toHaveText(to);
  expect(await violations(page, '[role=dialog]')).toEqual([]);
  expect(readFileSync(to).includes('"on_load":"wait"')).toBe(true);
  // From there it can be installed: it is the one proposed (S5-09).
  await button('Install…').press('Enter');
  const install = page.getByRole('dialog', { name: 'Install in a device' });
  await expect(install.locator('dd').last()).toHaveText('patched.apk');
  await page.keyboard.press('Escape');
  await expect(install).toHaveCount(0);
  await expect(region(page)).toBeFocused();
});

test('says before starting why an APK cannot be patched (S5-08)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  const told = info.outputPath('told.json');
  writeFileSync(told, JSON.stringify({ badging: BADGING, manifest: 'A: android:requiredSplitTypes(0x0101064e)="base__abi"' }));
  // Without what this computer may have.
  const only = info.outputPath('only');
  mkdirSync(only);
  for (const name of ['aapt', 'objection']) copyFileSync(join(TOOLS, name), join(only, name));
  symlinkSync(process.execPath, join(only, 'node'));
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : onPath('java');
  const env = { ...phone.env, PATH: only, FORJA_JAVA: java, ANDROID_HOME: '', ANDROID_SDK_ROOT: '', FORJA_FAKE_PATCH: told };
  const { page } = await launch({ from: SUMMARY_APK, env });
  await projectOpen(page);
  await openFrida(page);
  await region(page).getByRole('button', { name: 'Patch the APK…' }).press('Enter');
  const dialog = dialogOf(page);
  await expect(dialog).toContainText('This computer does not have: apktool, zipalign, apksigner.');
  await expect(dialog.locator('code')).toHaveText('sudo apt install apktool zipalign apksigner');
  await expect(dialog).toContainText('This APK is only a part of an app');
  await screen(page, 's5-08-cannot');
  expect(await violations(page, '[role=dialog]')).toEqual([]);

  for (const name of ['apktool', 'zipalign', 'apksigner']) copyFileSync(join(TOOLS, name), join(only, name));
  await dialog.getByRole('button', { name: 'Look again' }).press('Enter');
  await expect(dialog.locator('code')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Patch…' })).toHaveCount(0);
});
