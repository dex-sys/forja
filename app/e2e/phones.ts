/** An adb and a Frida that are not real, and the tab that shows them (S5-03). */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { axeSource, expect } from './helpers';

export const FAKES = resolve(__dirname, 'fixtures/phone');

export interface FakePhone {
  readonly id: string;
  readonly state: string;
  readonly frida?: 'none' | 'server' | 'other' | 'gadget' | 'dies';
  readonly server?: string;
  readonly programs?: readonly string[];
  readonly debuggable?: boolean;
  /** Who gives root in it: adb itself, or `su`. Nobody, without it. */
  readonly root?: 'adb' | 'su';
  readonly props?: readonly string[];
  /** The bridge says of it what the test puts here: without its app, the session ends. */
  readonly apps?: readonly { readonly id: string; readonly name: string; readonly pid: number }[];
  /** As Android calls them. */
  readonly processes?: readonly { readonly name: string; readonly pid: number; readonly uid?: number }[];
  /** Why Android does not install an app, until the one there is uninstalled. */
  readonly refuses?: string;
  /** Its owner does not answer whether to install it. */
  readonly slow?: boolean;
  /** Nobody ever gets into its apps. */
  readonly stuck?: boolean;
}
export const PIXEL: FakePhone = {
  id: '0A1B2C3D',
  state: 'device',
  frida: 'none',
  props: ['Google', 'Pixel 9', '14', 'arm64-v8a'],
};
export const SERVER = {
  frida: 'server',
  server: '17.31.1',
  programs: ['/system/bin/adbd', 'frida-server-17.31.1-android-arm64 -D'],
} as const;

/** A folder with the tools and the file that says which phones there are. */
export function fakes(dir: string) {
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
    /** What the phones are now: what is done in them changes it. */
    phones: () => (JSON.parse(readFileSync(file, 'utf8')) as { phones: FakePhone[] }).phones,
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

export const region = (page: Page) => page.getByRole('region', { name: 'Frida' });
export async function openFrida(page: Page) {
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('emulator');
  await expect(page.getByRole('option', { name: /Frida/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(region(page)).toBeFocused();
}

/** Of the Frida tab, or of what is over it. */
export async function violations(page: Page, where = 'section[aria-label="Frida"]'): Promise<string[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.evaluate(axeSource());
  return page.evaluate(async (at) => {
    const { axe } = window as unknown as {
      axe: { run(context: Element, options: object): Promise<{ violations: { id: string; nodes: { target: unknown }[] }[] }> };
    };
    const found = await axe.run(document.querySelector(at) ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      preload: false,
    });
    return found.violations.map((v) => `${v.id} ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  }, where);
}

/** Where a program is, past its links: java looks for the rest beside itself. */
export function onPath(name: string): string {
  const folder = (process.env.PATH ?? '').split(':').find((f) => existsSync(join(f, name)));
  return folder ? realpathSync(join(folder, name)) : name;
}
