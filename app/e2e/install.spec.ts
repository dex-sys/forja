/** "Install an APK…" (S5-09), with an adb and an aapt that are not real. */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { answerOpenDialog, expect, projectOpen, screen, SUMMARY_APK, test } from './helpers';
import { fakes, openFrida, PIXEL, region, violations } from './phones';

const TOOLS = resolve(__dirname, 'fixtures/patch');
const ID = 'com.forja.summary';
const BADGING = `package: name='${ID}' versionCode='1' versionName='1.0'\napplication-label:'Notes'\nlaunchable-activity: name='${ID}.Main'`;
const CLASH = `INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package ${ID} signatures do not match newer version; ignoring!`;

test('installs an APK, asks before uninstalling, and gets into the app (S5-09)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  const other = { ...PIXEL, id: 'emulator-5554', props: ['Google', 'sdk', '15', 'x86_64'] };
  phone.put([{ ...PIXEL, refuses: CLASH }, other]);
  const told = info.outputPath('told.json');
  writeFileSync(told, JSON.stringify({ badging: BADGING }));
  const env = { ...phone.env, PATH: `${TOOLS}:${phone.env.PATH}`, FORJA_FAKE_PATCH: told };
  const { app, page } = await launch({ from: SUMMARY_APK, env });
  await projectOpen(page);
  await openFrida(page);
  const open = region(page).getByRole('button', { name: 'Install an APK…' });
  await open.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Install in a device' });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const said = dialog.getByRole('status');
  const did = (what: string) => phone.runs().filter((run) => run.includes(` ${what} `));

  // Which app, and which device: it chooses none, not even the one on screen.
  const apk = info.outputPath('notes-frida.apk');
  writeFileSync(apk, 'an APK');
  await answerOpenDialog(app, apk);
  await button('Choose an APK…').press('Enter');
  await expect(dialog.locator('dd')).toHaveText(['Notes', ID, '1.0', 'notes-frida.apk']);
  const device = dialog.getByRole('combobox', { name: 'Device' });
  await expect(device).toHaveValue('');
  await expect(button('Install')).toHaveCount(0);
  await device.selectOption(PIXEL.id);
  await expect(dialog).toContainText(`Serial: ${PIXEL.id}`);
  await screen(page, 's5-09-ready');
  expect(await violations(page, '[role=dialog]')).toEqual([]);

  await button('Install').press('Enter');
  await expect(said).toContainText('signed by somebody else');
  await expect(dialog.locator('code')).toContainText('INSTALL_FAILED_UPDATE_INCOMPATIBLE');
  await expect(button('Close')).toBeFocused();
  await screen(page, 's5-09-signature');
  expect(await violations(page, '[role=dialog]')).toEqual([]);

  // It says whose data goes, and from where. Doing nothing is what is at hand.
  await button('Uninstall the one there…').press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(`Uninstall Notes (${ID}) from Google Pixel 9 (${PIXEL.id})`);
  await expect(dialog.getByRole('alert')).toContainText('All the data that the app has in that device is deleted');
  await expect(button('Do not uninstall')).toBeFocused();
  await screen(page, 's5-09-uninstall');
  expect(await violations(page, '[role=dialog]')).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  // Of another device it was not asked.
  await button('Uninstall the one there…').press('Enter');
  await device.selectOption(other.id);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(button('Install')).toBeVisible();
  await device.selectOption(PIXEL.id);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  expect(did('uninstall')).toEqual([]);

  await button('Uninstall the one there…').press('Enter');
  // Asked by Forja itself too: the page alone cannot delete anything.
  const answer = (response: number) =>
    app.evaluate(({ dialog: native }, chosen) => {
      const asked: string[] = [];
      Object.assign(globalThis, { asked });
      native.showMessageBox = ((_window: unknown, { message, detail }: { message: string; detail: string }) => {
        asked.push(message, detail);
        return Promise.resolve({ response: chosen, checkboxChecked: false });
      }) as typeof native.showMessageBox;
    }, response);
  const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
  await answer(1);
  await button('Uninstall and delete its data').press('Enter');
  await expect.poll(asked).toEqual([
    `Uninstall ${ID} and delete its data?`,
    expect.stringMatching(new RegExp(`^From .*\\(${PIXEL.id}\\)\\. This cannot be undone\\.$`)),
  ]);
  expect(did('uninstall')).toEqual([]);
  await answer(0);
  await button('Uninstall the one there…').press('Enter');
  await button('Uninstall and delete its data').press('Enter');
  await expect(said).toHaveText('Installed.');
  expect(did('uninstall')).toEqual([expect.stringContaining(`-s ${PIXEL.id} uninstall ${ID} `)]);
  await screen(page, 's5-09-installed');
  expect(await violations(page, '[role=dialog]')).toEqual([]);

  await button('Open and attach').press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(region(page).getByRole('button', { name: 'Detach' })).toBeVisible();
  await expect(region(page).getByText('Attached', { exact: true })).toBeVisible();
  await screen(page, 's5-09-attached');
});

test('says in words why it was not installed, and can be given up (S5-09)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, slow: true }]);
  const told = info.outputPath('told.json');
  writeFileSync(told, JSON.stringify({ badging: BADGING }));
  const env = { ...phone.env, PATH: `${TOOLS}:${phone.env.PATH}`, FORJA_FAKE_PATCH: told };
  const { app, page } = await launch({ from: SUMMARY_APK, env });
  await projectOpen(page);
  await openFrida(page);
  const open = region(page).getByRole('button', { name: 'Install an APK…' });
  await open.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Install in a device' });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const said = dialog.getByRole('status');
  await answerOpenDialog(app, SUMMARY_APK);
  await button('Choose an APK…').press('Enter');
  await dialog.getByRole('combobox', { name: 'Device' }).selectOption(PIXEL.id);
  await button('Install').press('Enter');
  await expect(said).toContainText('Installing…');
  await expect(button('Cancel')).toBeFocused();
  // Esc does not leave it going on behind.
  await page.keyboard.press('Escape');
  await button('Cancel').press('Enter');
  await expect(said).toContainText('Cancelled.');
  await expect.poll(() => phone.alive().filter((run) => run.includes(' install '))).toEqual([]);

  for (const [refuses, text] of [
    ['INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected', 'has a newer version'],
    ['INSTALL_FAILED_USER_RESTRICTED: Install canceled by user', 'The device did not allow it'],
    ['INSTALL_FAILED_INSUFFICIENT_STORAGE', 'no room for it'],
  ] as const) {
    phone.put([{ ...PIXEL, refuses }]);
    await button('Try again').press('Enter');
    await expect(said).toContainText(text);
  }
  await expect(button('Uninstall the one there…')).toHaveCount(0);
  await screen(page, 's5-09-no-room');

  phone.put([]);
  await expect(dialog.getByRole('combobox', { name: 'Device' })).toHaveText('No device is ready');
  await expect(button('Try again')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
