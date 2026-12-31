/** Frida and the devices (S5-03), with the keyboard only, and an adb and a Frida that are not real. */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { answerOpenDialog, expect, projectOpen, screen, SUMMARY_APK, tabs, test } from './helpers';
import { FAKES, fakes, onPath, openFrida, PIXEL, region, SERVER, violations } from './phones';

const says = (page: Page) => region(page).getByRole('status').getByRole('heading');
const fact = (page: Page, name: string) =>
  region(page).locator('dl > div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

test('follows the phone by itself: connected, authorized, with a server, gone', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  const { page } = await launch({ from: SUMMARY_APK, env: phone.env });
  await projectOpen(page);
  // Nothing of adb nor Frida until the panel is open (RNF-16).
  expect(phone.runs()).toEqual([]);

  await openFrida(page);
  await expect(tabs(page)).toHaveText(['Frida']);
  await expect(says(page)).toHaveText('No device');
  await screen(page, 's5-03-no-device');

  phone.put([{ ...PIXEL, state: 'unauthorized' }]);
  await expect(says(page)).toHaveText('Not authorized');
  await screen(page, 's5-03-unauthorized');

  // F6 goes round the areas, and comes back into the panel.
  await page.keyboard.press('Shift+F6');
  await expect(region(page).locator(':focus')).toHaveCount(0);
  await page.keyboard.press('F6');
  await expect(region(page).getByRole('combobox', { name: 'Device' })).toBeFocused();
  await region(page).press('F6');
  await page.keyboard.press('Shift+F6');

  phone.put([PIXEL]);
  await expect(says(page)).toHaveText('Frida is not running on the device');
  await expect(fact(page, 'Device')).toHaveText('Google Pixel 9');
  await expect(fact(page, 'Android')).toHaveText('14');
  await expect(fact(page, 'Architecture')).toHaveText('arm64-v8a');
  await expect(fact(page, 'Frida on this computer')).toHaveText('17.31.1 (Python 3.13.5)');
  await expect(fact(page, 'Frida on the device')).toHaveText('Not running');
  await screen(page, 's5-03-not-running');

  // Started by hand: nobody says so, it is asked.
  phone.put([{ ...PIXEL, ...SERVER }]);
  // Past the list of the scripts, and what gets a server.
  for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
  await expect(region(page).getByRole('button', { name: 'Check again' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(says(page)).toHaveText('frida-server ready');
  await expect(fact(page, 'Frida on the device')).toHaveText('17.31.1');
  await expect(region(page).getByRole('button', { name: 'Check again' })).toBeFocused();
  await screen(page, 's5-03-server');
  expect(await violations(page)).toEqual([]);

  phone.put([]);
  await expect(says(page)).toHaveText('No device');

  // Closed, nothing is left running; and it can be opened again.
  await page.keyboard.press('Control+w');
  await expect(tabs(page)).toHaveCount(0);
  await expect.poll(phone.alive).toEqual([]);
  const before = phone.runs().length;
  phone.put([PIXEL]);
  await page.waitForTimeout(300);
  expect(phone.runs()).toHaveLength(before);
  await openFrida(page);
  await expect(says(page)).toHaveText('Frida is not running on the device');
});

test('says what each device needs, and keeps the one chosen', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([
    PIXEL,
    { ...PIXEL, id: 'emulator-5554', ...SERVER, frida: 'other', server: '16.7.19', programs: ['frida-server'] },
    { ...PIXEL, id: 'GADGET', frida: 'gadget', props: ['samsung', 'SM-X1', '15', 'arm64-v8a'] },
    { ...PIXEL, id: 'DEBUG', debuggable: true },
    { id: 'NORULE', state: 'no permissions (user in plugdev group); see [http://example.com]' },
    { id: 'SLEEPING', state: 'offline' },
  ]);
  const { page } = await launch({ from: SUMMARY_APK, env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await expect(says(page)).toHaveText('Frida is not running on the device');

  const device = region(page).getByRole('combobox', { name: 'Device' });
  const states = [
    ['emulator-5554', 'Another version of Frida', 'other-version'],
    ['GADGET', 'Gadget ready', 'gadget'],
    ['DEBUG', 'This app can be debugged: a file is missing', 'debuggable'],
    ['NORULE', 'This computer may not use the phone', 'forbidden'],
    ['SLEEPING', 'The device is not ready', 'offline'],
  ] as const;
  await page.keyboard.press('Tab');
  await expect(device).toBeFocused();
  for (const [id, title, name] of states) {
    await device.press('ArrowDown');
    await expect(device).toHaveValue(id);
    await expect(says(page)).toHaveText(title);
    await screen(page, `s5-03-${name}`);
    expect(await violations(page)).toEqual([]);
  }
  await device.selectOption('emulator-5554');
  await expect(region(page)).toContainText('This computer has 17.31.1, and the device 16.7.19');

  // It goes, and another is shown; it comes back, and so does the choice.
  phone.put([PIXEL]);
  await expect(says(page)).toHaveText('Frida is not running on the device');
  phone.put([PIXEL, { ...PIXEL, id: 'emulator-5554', ...SERVER }]);
  await expect(says(page)).toHaveText('frida-server ready');

  // The path of the missing file, copied with the keyboard.
  phone.put([{ ...PIXEL, id: 'DEBUG', debuggable: true }]);
  await expect(region(page).locator('code')).toHaveText('~/.cache/frida/gadget-android-arm64.so');
  await device.press('Tab');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(region(page).getByRole('button', { name: 'Copy the path' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(region(page).getByText('Copied')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(region(page).getByText('Copied')).toHaveCount(0);

  // Two that look the same.
  phone.put([{ ...PIXEL, id: 'ONE' }, { ...PIXEL, id: 'TWO' }]);
  await expect(device.locator('option')).toHaveText([/ · ONE$/, / · TWO$/]);
});

test('says what this computer needs, and goes on when it is there', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([PIXEL], null);
  const { page } = await launch({ from: SUMMARY_APK, env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  await expect(says(page)).toHaveText('Frida is not installed');
  await expect(region(page).locator('code')).toHaveText('pipx install frida-tools');
  await screen(page, 's5-03-not-installed');

  phone.put([PIXEL], '16.7.19');
  await region(page).getByRole('button', { name: 'Check again' }).press('Enter');
  await expect(says(page)).toHaveText('Frida is too old');

  phone.put([PIXEL]);
  await region(page).getByRole('button', { name: 'Check again' }).press('Enter');
  await expect(says(page)).toHaveText('Frida is not running on the device');

  // It dies: it is said, the project goes on, and it can be started again.
  phone.put([{ ...PIXEL, frida: 'dies' }]);
  await region(page).getByRole('button', { name: 'Check again' }).press('Enter');
  await expect(says(page)).toHaveText('Frida stopped working');
  await expect(page.getByText(/^Engine .* ready|Engine/).first()).toBeVisible();
  phone.put([{ ...PIXEL, ...SERVER }]);
  await region(page).getByRole('button', { name: 'Check again' }).press('Enter');
  await expect(says(page)).toHaveText('frida-server ready');
});

test('says that adb is missing, and finds it once it is there', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([PIXEL]);
  // A PATH with only what the engine and the Frida of the test need.
  const only = join(info.outputPath(), 'only');
  mkdirSync(only);
  symlinkSync(process.execPath, join(only, 'node'));
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : onPath('java');
  const { page } = await launch({
    from: SUMMARY_APK,
    env: { ...phone.env, PATH: only, FORJA_JAVA: java, ANDROID_HOME: '', ANDROID_SDK_ROOT: '' },
  });
  await projectOpen(page);
  await openFrida(page);
  await expect(says(page)).toHaveText('adb is not installed');
  await expect(region(page).locator('code')).toHaveText('sudo apt install adb');
  await screen(page, 's5-03-no-adb');

  copyFileSync(join(FAKES, 'adb'), join(only, 'adb'));
  await region(page).getByRole('button', { name: 'Check again' }).press('Enter');
  await expect(says(page)).toHaveText('Frida is not running on the device');
});

/** The start of a program of Android; 183 is arm64, 62 x86_64. */
function program(machine: number): Buffer {
  const data = Buffer.alloc(300_000);
  data.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  data.writeUInt16LE(3, 16);
  data.writeUInt16LE(machine, 18);
  return data;
}

/**
 * In place of the network, that no test may use: what Frida publishes in GitHub, with the SHA-256 it
 * has or another; or nobody there.
 */
async function answerFetch(app: ElectronApplication, as: 'good' | 'other-sum' | 'offline') {
  const file = Buffer.concat([Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]), program(183)]);
  const sum = as === 'good' ? createHash('sha256').update(file).digest('hex') : 'a'.repeat(64);
  await app.evaluate(
    (_electron, { as, sum, data }) => {
      const main = globalThis as unknown as { asked?: string[]; fetch: unknown };
      main.asked ??= [];
      main.fetch = (url: string) => {
        main.asked?.push(url);
        if (as === 'offline') {
          return Promise.reject(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND api.github.com') }));
        }
        const file = Buffer.from(data, 'base64');
        if (url === 'https://github.com/file') return Promise.resolve(new Response(file));
        const asset = {
          name: 'frida-server-17.31.1-android-arm64.xz',
          size: file.length,
          digest: `sha256:${sum}`,
          browser_download_url: 'https://github.com/file',
        };
        return Promise.resolve(Response.json({ assets: [asset] }));
      };
    },
    { as, sum, data: file.toString('base64') },
  );
  return () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
}

test('downloads frida-server, starts it and stops it (S5-07)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([{ ...PIXEL, root: 'su' }]);
  const { app, page } = await launch({ from: SUMMARY_APK, env: phone.env });
  const asked = await answerFetch(app, 'other-sum');
  await projectOpen(page);
  await openFrida(page);
  const button = (name: string | RegExp) => region(page).getByRole('button', { name, exact: true });
  // It says what, how much and from where, and nothing is asked until somebody wants it.
  await expect(region(page)).toContainText('frida-server 17.31.1 for arm64, about 25 MB, from github.com');
  await screen(page, 's5-07-offer');
  expect(await violations(page)).toEqual([]);
  expect(await asked()).toEqual([]);

  await button('Download (25 MB)').press('Enter');
  await expect(region(page)).toContainText('its SHA-256 is another. It has been deleted.');
  await screen(page, 's5-07-bad-sum');
  expect(await violations(page)).toEqual([]);

  expect(await asked()).toEqual([
    'https://api.github.com/repos/frida/frida/releases/tags/17.31.1',
    'https://github.com/file',
  ]);

  await answerFetch(app, 'good');
  await button('Download (25 MB)').press('Enter');
  await expect(button('Start frida-server')).toBeVisible();
  await expect(region(page).locator(':focus').or(page.locator('section[aria-label="Frida"]:focus'))).toHaveCount(1);
  await screen(page, 's5-07-ready');

  await button('Start frida-server').press('Enter');
  await expect(says(page)).toHaveText('frida-server ready');
  await expect(region(page)).toContainText('Forja started it, and stops it when you close this tab or quit.');
  await screen(page, 's5-07-on');
  expect(await violations(page)).toEqual([]);

  await button('Stop frida-server').press('Enter');
  await expect(says(page)).toHaveText('Frida is not running on the device');
  expect(phone.phones()[0]?.frida).toBe('none');

  // From the bar, too; and it is the same file, that is not copied again.
  await button('Start frida-server').press('Enter');
  await button('Stop').press('Enter');
  await expect(says(page)).toHaveText('Frida is not running on the device');
  expect(phone.runs().filter((run) => run.includes(' push '))).toHaveLength(1);

  // With the tab, it goes.
  await button('Start frida-server').press('Enter');
  await expect(button('Stop')).toBeVisible();
  await page.keyboard.press('Control+w');
  await expect(tabs(page)).toHaveCount(0);
  await expect.poll(phone.alive).toEqual([]);
  expect(phone.phones()[0]?.frida).toBe('none');
});

test('says why it cannot start frida-server (S5-07)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  phone.put([PIXEL]);
  const other = info.outputPath('x86_64');
  const right = info.outputPath('arm64');
  writeFileSync(other, program(62));
  writeFileSync(right, program(183));
  const { app, page } = await launch({ from: SUMMARY_APK, env: phone.env });
  await answerFetch(app, 'offline');
  await projectOpen(page);
  await openFrida(page);
  const button = (name: string) => region(page).getByRole('button', { name, exact: true });
  await button('Download (25 MB)').press('Enter');
  await expect(region(page)).toContainText('github.com could not be reached. Without network, choose a file');
  await screen(page, 's5-07-no-network');

  await answerOpenDialog(app, other);
  await button('Choose a file…').press('Enter');
  await expect(region(page)).toContainText('That file is for another processor.');

  await answerOpenDialog(app, right);
  await button('Choose a file…').press('Enter');
  await button('Start frida-server').press('Enter');
  await expect(region(page)).toContainText('This device has no root.');
  await screen(page, 's5-07-no-root');
  expect(await violations(page)).toEqual([]);

  // One that somebody else started is not touched.
  phone.put([{ ...PIXEL, ...SERVER }]);
  await button('Check again').press('Enter');
  await expect(region(page)).toContainText('Forja did not start it, so it will not stop it.');
  await expect(button('Stop frida-server')).toHaveCount(0);
});

test('killed, it leaves no adb behind (#237)', async ({ launch }, info) => {
  const phone = fakes(info.outputPath());
  const { app, page } = await launch({ from: SUMMARY_APK, env: phone.env });
  await projectOpen(page);
  await openFrida(page);
  const watching = () => phone.alive().filter((run) => run.includes('track-devices'));
  await expect.poll(watching).toHaveLength(1);
  app.process().kill('SIGKILL');
  await expect.poll(watching).toEqual([]);
});
