import { readdirSync, readFileSync } from 'node:fs';
import type { ElectronApplication, Page } from '@playwright/test';
import { answerOpenDialog, expect, projectOpen, screen, test } from './helpers';

/** The engine this app started: a child of its main process. */
async function engineOf(app: ElectronApplication): Promise<number> {
  const main = String(await app.evaluate(() => process.pid));
  for (const thread of readdirSync(`/proc/${main}/task`)) {
    const children = readFileSync(`/proc/${main}/task/${thread}/children`, 'utf8');
    for (const pid of children.split(' ').filter(Boolean)) {
      if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('forja.server.Main')) {
        return Number(pid);
      }
    }
  }
  throw new Error('The app has no engine process');
}

test('the engine killed leaves a notice, and Restart brings it back', async ({ launch }) => {
  const { app, page, apk } = await launch();
  await projectOpen(page);
  process.kill(await engineOf(app), 'SIGKILL');

  const banner = page.getByRole('alert').filter({ hasText: 'The engine stopped unexpectedly' });
  await expect(banner).toContainText('It was terminated by SIGKILL.');
  await screen(page, '23-engine-stopped');
  await banner.getByRole('button', { name: 'Restart engine' }).click();
  await expect(banner).toBeHidden();
  await expect(page.getByText(/^Engine [\d.]+ · Java/)).toBeVisible();

  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  await projectOpen(page);
  await expect(page.getByRole('banner')).toContainText('15 classes');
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
