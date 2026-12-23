import {
  caretIn,
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
} from './helpers';

test('Java and smali, staying at the same method', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const java = code(page, 'Greeter.java');
  // The invisible character in a string is written out, not hidden.
  await expect(java).toContainText('"pay\\u200bpal"');
  await caretIn(java, 'concat');
  await java.press('Control+Shift+s');

  const smali = code(page, 'Greeter.smali');
  await expect(smali).toBeFocused();
  await expect(smali.locator('.cm-activeLine')).toContainText('.method public greet(');
  const view = codeRegion(page).getByRole('radiogroup', { name: 'View' });
  await expect(view.getByRole('radio', { name: 'Smali' })).toBeChecked();
  await screen(page, '13-smali');

  await view.getByRole('radio', { name: 'Java' }).click();
  await expect(java.locator('.cm-activeLine')).toContainText('public String greet(String str)');
});
