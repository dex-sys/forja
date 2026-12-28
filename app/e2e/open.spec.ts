import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answerOpenDialog, expect, projectOpen, screen, test } from './helpers';

test('welcome, open through the dialog, then from the recent files', async ({ launch }) => {
  const first = await launch({ open: false });
  const { page } = first;
  await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
  await expect(page.getByText('Files you open appear here.')).toBeVisible();
  await expect(page.getByText(/^Engine [\d.]+ · Java/)).toBeVisible();
  await screen(page, '01-welcome');

  await answerOpenDialog(first.app, first.apk);
  await page.getByRole('button', { name: /Open APK or DEX/ }).click();
  await projectOpen(page);
  await expect(page.getByRole('banner')).toContainText('forja-fixtures.apk');
  await expect(page.getByRole('banner')).toContainText('15 classes');
  await screen(page, '02-project-open');
  await first.app.close();

  const again = await launch({ open: false, home: first.home });
  const recent = again.page.getByRole('row', { name: /forja-fixtures\.apk/ });
  await expect(recent).toContainText('15 classes');
  await screen(again.page, '03-welcome-recent');
  await recent.press('Enter');
  await projectOpen(again.page);
});

test('a file that is not an APK gets a notice that says why', async ({ launch }) => {
  const { app, page, home } = await launch({ open: false });
  const other = join(home, 'report.pdf');
  writeFileSync(other, '%PDF-1.7\n');
  await answerOpenDialog(app, other);
  await expect(page.getByText('Files you open appear here.')).toBeVisible();
  await page.keyboard.press('Control+o');
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('Forja could not open report.pdf');
  await expect(notice).toContainText('report.pdf is not an Android app.');
  await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
  await screen(page, '04-not-an-apk');
});

for (const [name, LANG] of Object.entries({
  'no locale': '',
  'a UTF-8 locale that is not installed': 'xx_YY.UTF-8',
})) {
  test(`with ${name}, an APK with accents in its path opens`, async ({ launch }) => {
    const { app, page, home, apk } = await launch({
      open: false,
      env: { LANG, LC_ALL: '', LC_CTYPE: '' },
    });
    const folder = join(home, 'análisis ñ 🔍');
    mkdirSync(folder);
    const accented = join(folder, 'aplicación.apk');
    copyFileSync(apk, accented);
    await answerOpenDialog(app, accented);
    await page.keyboard.press('Control+o');
    await projectOpen(page);
    await expect(page.getByRole('banner')).toContainText('aplicación.apk');
  });
}
