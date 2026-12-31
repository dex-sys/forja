/** How far a class being decompiled and an APK being opened are (#263), as told by the engine. */
import type { ElectronApplication } from '@playwright/test';
import { codeRegion, expect, id, openFromFilter, projectOpen, screen, test } from './helpers';
import { violations } from './phones';

const send = (app: ElectronApplication, channel: string, what: object) =>
  app.evaluate(
    ({ BrowserWindow }, [to, payload]) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send(to, payload);
    },
    [channel, what] as const,
  );

test('a class that is slow to come shows how far it is', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  // The one asked for never comes.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('code:class');
    ipcMain.handle('code:class', () => new Promise(() => undefined));
  });
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const bar = codeRegion(page).getByRole('progressbar', { name: 'How far the class is' });
  await expect(codeRegion(page).getByRole('status')).toContainText('Decompiling Greeter');
  // Nothing is known yet: only the time.
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveAttribute('aria-valuenow');
  await expect(codeRegion(page)).toContainText(/\d+ s/);

  await send(app, 'code:class-progress', { classId: id('Greeter'), whole: 0.42 });
  await expect(bar).toHaveAttribute('aria-valuenow', '42');
  await expect(codeRegion(page)).toContainText('42 %');
  expect((await bar.boundingBox())?.width).toBeGreaterThan(100);
  // Of the one that was left.
  await send(app, 'code:class-progress', { classId: id('Other'), whole: 0.9 });
  await expect(bar).toHaveAttribute('aria-valuenow', '42');
  // What changes all the time is not announced.
  await expect(codeRegion(page).getByRole('status').getByRole('progressbar')).toHaveCount(0);
  expect(await violations(page, 'main')).toEqual([]);
  await screen(page, '263-class');
});

test('an APK that is opening shows how far it is', async ({ launch }) => {
  const { app, page } = await launch({ open: false });
  const opening = { kind: 'opening', path: '/opt/x/big.apk', name: 'big.apk', phase: null, whole: null, startedAt: Date.now(), cancelling: false };
  await send(app, 'project:state-changed', opening);
  const bar = page.getByRole('progressbar', { name: 'How far the opening is' });
  await expect(page.getByRole('heading', { name: /big\.apk/ })).toBeVisible();
  await expect(bar).toHaveCount(0);
  await send(app, 'project:state-changed', { ...opening, phase: 'loading', whole: 0.6 });
  await expect(bar).toHaveAttribute('aria-valuenow', '60');
  expect((await bar.boundingBox())?.width).toBeGreaterThan(100);
  await screen(page, '263-opening');
  await send(app, 'project:state-changed', { ...opening, phase: 'loading', whole: 0.6, cancelling: true });
  await expect(bar).toHaveCount(0);
});
