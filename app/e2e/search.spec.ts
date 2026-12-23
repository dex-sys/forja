import { code, expect, projectOpen, screen, tabs, test } from './helpers';

test('names, code and resources, with the options, and a result opened', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await page.keyboard.press('Control+Shift+F');
  const pane = page.getByRole('region', { name: 'Search the APK' });
  const field = pane.getByRole('textbox', { name: 'Search for' });
  await expect(field).toBeFocused();
  const results = pane.getByRole('treegrid', { name: 'Search results' });
  const section = (name: string) => results.getByRole('row', { name: new RegExp(`^${name} \\d`) });
  const run = pane.getByRole('button', { name: 'Search', exact: true });
  const search = async (query: string) => {
    await field.fill(query);
    await field.press('Enter');
    // Its end: the button is Search again.
    await expect(run).toBeVisible();
  };

  await search('greet');
  await expect(section('Names')).toBeVisible();
  await expect(section('Code')).toBeVisible();
  await expect(section('Resources')).toBeVisible();
  await screen(page, '18-search');

  // One scope at a time: the new one on first, as the last one on cannot be turned off.
  const scopes = pane.getByRole('group', { name: 'Search in' });
  const only = async (name: string) => {
    const scope = (other: string) => scopes.getByRole('button', { name: other });
    const all = ['Names', 'Code', 'Resources'];
    if ((await scope(name).getAttribute('aria-pressed')) !== 'true') await scope(name).click();
    for (const other of all.filter((o) => o !== name)) {
      if ((await scope(other).getAttribute('aria-pressed')) === 'true') await scope(other).click();
      await expect(scope(other)).toHaveAttribute('aria-pressed', 'false');
    }
    await search('greet');
    await expect(section(name)).toBeVisible();
    for (const other of all.filter((o) => o !== name)) await expect(section(other)).toBeHidden();
  };
  await only('Names');
  await only('Resources');
  await only('Code');

  // Options.
  await field.press('Alt+c');
  await expect(pane.getByRole('button', { name: 'Match case' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await search('GREET');
  await expect(pane.getByText('No results.', { exact: true }).first()).toBeVisible();
  await field.press('Alt+c');
  await field.press('Alt+w');
  await search('gree');
  await expect(pane.getByText('No results.', { exact: true }).first()).toBeVisible();
  await field.press('Alt+w');
  await field.press('Alt+r');
  await search('gre+t\\("sum');
  await expect(section('Code')).toBeVisible();

  const place = results.getByRole('row', { name: /greeter\.greet\("summary"\)/ });
  await place.dblclick();
  await expect(code(page, 'Report.java').locator('.cm-activeLine')).toContainText(
    'greeter.greet("summary")',
  );
  await expect(tabs(page).filter({ hasText: 'Search' })).toBeVisible();
});
