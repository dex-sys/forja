import type { Locator } from '@playwright/test';
import {
  code,
  codeRegion,
  expect,
  id,
  openFromFilter,
  projectOpen,
  screen,
  test,
} from './helpers';

const colour = (of: Locator) => of.evaluate((el) => getComputedStyle(el).color);

test('Java in colours, and the find bar over a long class', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'LongList', id('LongList'));
  const editor = code(page, 'LongList.java');
  await expect(editor).toBeFocused();
  const colours = await Promise.all(
    ['public', 'LongList', '"item 01"'].map((text) =>
      colour(editor.getByText(text, { exact: true }).first()),
    ),
  );
  expect(new Set(colours).size, 'keyword, class and string each in its colour').toBe(3);

  await editor.press('Control+f');
  const bar = codeRegion(page).getByRole('search', { name: 'Find in the code' });
  const field = bar.getByRole('textbox', { name: 'Find' });
  await expect(field).toBeFocused();
  await field.fill('item');
  await expect(bar.getByRole('status')).toHaveText(/of 60$/);
  await field.press('Enter');
  const second = await bar.getByRole('status').textContent();
  await field.press('Enter');
  await expect(bar.getByRole('status')).not.toHaveText(second ?? '');
  await screen(page, '07-find-bar');

  await bar.getByRole('button', { name: 'Match case' }).click();
  await field.fill('ITEM');
  await expect(bar.getByRole('status')).toHaveText('No matches');
  await bar.getByRole('button', { name: 'Regular expression' }).click();
  await field.fill('step[0-9');
  await expect(bar.getByRole('status')).toHaveText('Not a valid regex');
  await field.press('Escape');
  await expect(bar).toBeHidden();
  await expect(editor).toBeFocused();

  // Only what is on screen is drawn: the far end comes with the scroll.
  await editor.press('Control+End');
  await expect(editor.getByText('step60', { exact: true })).toBeVisible();
});

test('a class that fails says so, and Try again reads it', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  // jadx writes its own trace as the code of a class it cannot generate, so no fixture makes the
  // request fail: the first one fails in the main process, the next goes to the real engine.
  await app.evaluate(({ ipcMain }) => {
    type Handler = (...args: unknown[]) => unknown;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
      ._invokeHandlers;
    const real = handlers.get('code:class');
    if (!real) throw new Error('No handler for code:class');
    handlers.set('code:class', () => {
      handlers.set('code:class', real);
      return Promise.reject(new Error('Injected failure'));
    });
  });
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  const failure = codeRegion(page).getByRole('alert');
  await expect(failure).toContainText('MainActivity could not be decompiled.');
  await expect(failure).toContainText('Injected failure');
  const retry = failure.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused();
  await screen(page, '08-code-failed');
  await retry.press('Enter');
  const editor = code(page, 'MainActivity.java');
  await expect(editor).toContainText('public class MainActivity extends BaseScreen');
  await expect(editor).toBeFocused();
});
