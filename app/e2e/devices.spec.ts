/** Frida and the devices (S5-03), with the keyboard only, and an adb and a Frida that are not real. */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { axeSource, expect, projectOpen, screen, SUMMARY_APK, tabs, test } from './helpers';

const FAKES = resolve(__dirname, 'fixtures/phone');

interface FakePhone {
  readonly id: string;
  readonly state: string;
  readonly frida?: 'none' | 'server' | 'other' | 'gadget' | 'dies';
  readonly server?: string;
  readonly programs?: readonly string[];
  readonly debuggable?: boolean;
  readonly props?: readonly string[];
}
const PIXEL: FakePhone = {
  id: '0A1B2C3D',
  state: 'device',
  frida: 'none',
  props: ['Google', 'Pixel 9', '14', 'arm64-v8a'],
};
const SERVER = {
  frida: 'server',
  server: '17.31.1',
  programs: ['/system/bin/adbd', 'frida-server-17.31.1-android-arm64 -D'],
} as const;

/** A folder with the tools and the file that says which phones there are. */
function fakes(dir: string) {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const name of ['adb', 'frida-python']) {
    copyFileSync(join(FAKES, name), join(bin, name));
    chmodSync(join(bin, name), 0o755);
  }
  const file = join(dir, 'phones.json');
  const put = (phones: readonly FakePhone[], computer: string | null = '17.31.1') => {
    writeFileSync(`${file}.new`, JSON.stringify({ computer, phones }));
    renameSync(`${file}.new`, file);
  };
  const runs = () => (existsSync(`${file}.log`) ? readFileSync(`${file}.log`, 'utf8').trim().split('\n') : []);
  put([]);
  return {
    put,
    runs,
    /** The processes started here that are still running. */
    alive: () =>
      runs().filter((run) => existsSync(`/proc/${/\[(\d+)\]$/.exec(run)?.[1] ?? ''}`)),
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      FORJA_FRIDA_PYTHON: join(bin, 'frida-python'),
      FORJA_FAKE_PHONE: file,
    },
  };
}

/** Where a program is, past its links: java looks for the rest beside itself. */
function onPath(name: string): string {
  const folder = (process.env.PATH ?? '').split(':').find((f) => existsSync(join(f, name)));
  return folder ? realpathSync(join(folder, name)) : name;
}

const region = (page: Page) => page.getByRole('region', { name: 'Frida' });
const says = (page: Page) => region(page).getByRole('heading');
const fact = (page: Page, name: string) =>
  region(page).locator('dl > div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');

async function openFrida(page: Page) {
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('emulator');
  await expect(page.getByRole('option', { name: /Frida/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(region(page)).toBeFocused();
}

async function violations(page: Page): Promise<string[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource());
  return page.evaluate(async () => {
    const { axe } = window as unknown as {
      axe: { run(context: Element, options: object): Promise<{ violations: { id: string }[] }> };
    };
    const found = await axe.run(document.querySelector('section[aria-label="Frida"]') ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      preload: false,
    });
    return found.violations.map((v) => v.id);
  });
}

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
  await page.keyboard.press('Tab');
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
  await page.keyboard.press('Enter');
  await expect(region(page).getByText('Copied')).toBeVisible();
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
