import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { answerOpenDialog, expect, projectOpen, screen, test } from './helpers';

test('welcome, open through the dialog, then from the recent files', async ({ launch }) => {
  const first = await launch({ open: false });
  const { page } = first;
  await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
  await expect(page.getByText('Files you open appear here.')).toBeVisible();
  await expect(page.getByText(/^Engine \d[\w.-]* · Java/)).toBeVisible();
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

/** A ZIP of files that are not compressed. */
function zipOf(files: Readonly<Record<string, Buffer>>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, Buffer.from(name), data]);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), common, rest, Buffer.from(name)]));
    locals.push(local);
    at += local.length;
  }
  const entries = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06');
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, entries, end]);
}

test('code that cannot be read is said, and the rest of the APK opens (#240)', async ({ launch }) => {
  const { app, page, home } = await launch({ open: false });
  const apk = join(home, 'packed.apk');
  const encrypted = Buffer.alloc(4_000, 0x5a);
  writeFileSync(apk, zipOf({ 'classes.dex': encrypted, 'assets/a.txt': Buffer.from('hello') }));
  await answerOpenDialog(app, apk);
  await page.keyboard.press('Control+o');
  const notice = page
    .getByRole('status')
    .filter({ hasText: 'classes.dex could not be read, and any code in it is not shown.' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('banner')).toContainText('0 classes');
  await screen(page, 's7-01-code-left-out');
  await notice.getByRole('button').click();
  await expect(notice).toBeHidden();
});
