import {
  caretIn,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  SUMMARY_APK,
  tabs,
  test,
} from './helpers';

test('a use the Java does not show is listed, and leads to the smali (#100)', async ({ launch }) => {
  const { page } = await launch({ from: SUMMARY_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Ledger', 'Lcom/forja/summary/Ledger;');
  const ledger = code(page, 'Ledger.java');
  await caretIn(ledger, 'Ledger', 1);
  await ledger.press('Shift+F12');
  const panel = page.getByRole('region', { name: 'Usages' });
  await expect(panel.getByRole('status')).toHaveText(
    'No usages found. 1 class uses it only in the smali.',
  );
  await expect(panel.getByRole('row', { name: /^Only in the smali/ })).toBeFocused();
  await screen(page, '100-only-in-smali');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const smali = code(page, 'DailyLedger.smali');
  // At the call, not at the top of the class.
  await expect(smali.locator('.cm-activeLine')).toContainText('Ledger;-><init>()V');
});

test('definitions, usages, back and forward, go to class', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  const main = code(page, 'MainActivity.java');
  const greeter = code(page, 'Greeter.java');
  const line = (editor: typeof main) => editor.locator('.cm-activeLine');

  await caretIn(main, 'greet');
  await main.press('F12');
  await expect(line(greeter)).toContainText('public String greet(String str)');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(line(main)).toContainText('this.greeter.greet("Forja")');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(line(greeter)).toContainText('public String greet(String str)');

  // Usages in three classes, and one of them opened from the panel.
  await greeter.press('Shift+F12');
  const panel = page.getByRole('region', { name: 'Usages' });
  await expect(panel).toContainText('4 usages in 3 classes');
  await screen(page, '11-usages');
  await panel.getByRole('row', { name: /greeter\.greet\("summary"\)/ }).dblclick();
  await expect(line(code(page, 'Report.java'))).toContainText('greeter.greet("summary")');
  await page.keyboard.press('Shift+Escape');
  await expect(panel).toBeHidden();

  // A method named through a subclass is found where it is declared.
  await codeRegion(page).getByRole('button', { name: 'Back' }).click();
  await codeRegion(page).getByRole('button', { name: 'Back' }).click();
  await expect(main).toBeVisible();
  await caretIn(main, 'log');
  await main.press('F12');
  await expect(line(code(page, 'BaseScreen.java'))).toContainText('public void log(String str)');

  await page.keyboard.press('Control+n');
  const box = page.getByRole('dialog', { name: 'Go to class or symbol' });
  const field = box.getByRole('combobox').or(box.getByRole('textbox'));
  await field.fill('step42');
  await expect(box.getByRole('option').first()).toContainText('step42');
  await screen(page, '12-go-to-symbol');
  await field.press('Enter');
  await expect(box).toBeHidden();
  await expect(line(code(page, 'LongList.java'))).toContainText('public static String step42()');
  await expect(tabs(page).filter({ hasText: 'LongList' })).toHaveAttribute('aria-selected', 'true');
});
