// Names of over 4,096 characters (#189): what an APK calls so is opened and followed as the rest.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import {
  code,
  codeRegion,
  expect,
  filterField,
  LONG_APK,
  openFromFilter,
  projectOpen,
  screen,
  tabs,
  test,
  type Forja,
} from './helpers';

const HIDDEN = `Hidden${'x'.repeat(5000)}`;
const TYPE = `Lcom/forja/names/${HIDDEN};`;
const CALLER = 'Lcom/forja/names/Caller;';

const box = (page: Page) => page.getByRole('dialog', { name: /^Note on / });
const flow = (page: Page) => page.getByRole('region', { name: 'Flow graph' });

async function caller(page: Page) {
  await projectOpen(page);
  await openFromFilter(page, 'Caller', CALLER);
  const editor = code(page, 'Caller.java');
  await expect(editor).toBeFocused();
  return editor;
}

const saved = ({ home }: Forja) => {
  const dir = join(home, '.config', 'Forja', 'projects');
  const [file] = existsSync(dir) ? readdirSync(dir) : [];
  if (file === undefined) return null;
  return JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
    notes: { node: string; text: string }[];
    ui: { tabs: { name: string }[] };
  };
};

test('a class and a file with long names open, in Java and in smali', async ({ launch }) => {
  const { page } = await launch({ from: LONG_APK });
  await projectOpen(page);
  await openFromFilter(page, 'Hidden', TYPE);
  await expect(codeRegion(page)).toContainText('payload');
  await expect(codeRegion(page)).toContainText('trim()');
  await screen(page, '189-1-long-class');
  await page.keyboard.press('Control+Shift+s');
  await expect(codeRegion(page)).toContainText('.method public static payload');

  // The engine cuts its path short: by its name, then.
  await filterField(page).fill('yyyy');
  const file = page.locator('aside [role=row]', { has: page.locator('mark', { hasText: 'yyyy' }) });
  await expect(file).toHaveCount(1);
  await file.press('Enter');
  await expect(codeRegion(page)).toContainText('A file with a long name.');
});

test('a method with a long signature: its graph, and a note that is there again', async ({
  launch,
}) => {
  const first = await launch({ from: LONG_APK });
  const { page } = first;
  const editor = await caller(page);
  // The editor draws no more than the start of so long a line.
  const line = editor.locator('.cm-line', { hasText: 'return' });
  await line.click({ position: { x: 5, y: 5 } });
  await editor.press(';');
  await box(page).getByRole('textbox').fill('looks here');
  await page.keyboard.press('Enter');
  await expect(codeRegion(page).locator('.cm-note')).toHaveCount(1);
  await expect.poll(() => saved(first)?.notes.map((n) => n.text)).toEqual(['looks here']);
  expect(saved(first)?.notes[0]?.node.length).toBeGreaterThan(4096);

  // From its box in the graph of calls, back to its code.
  await line.click({ position: { x: 5, y: 5 } });
  await editor.press('Control+Shift+G');
  await expect(page.getByRole('tab', { name: 'Calls of start' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-box][aria-current=true]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();

  // One longer than what a project keeps: said, and nothing half saved.
  await editor.locator('.cm-line', { hasText: 'tooMuch' }).click({ position: { x: 5, y: 5 } });
  await editor.press(';');
  await expect(page.getByText('too long to keep it in the project')).toBeVisible();
  await expect(box(page)).toHaveCount(0);

  await line.click({ position: { x: 5, y: 5 } });
  await editor.press('Space');
  await expect(flow(page).locator('[data-box]').first()).toBeVisible();
  await expect(flow(page).getByRole('status').filter({ hasText: 'block' })).toHaveText(/1 block/);
  await first.app.close();

  const again = await launch({ from: LONG_APK, home: first.home });
  await projectOpen(again.page);
  await expect(tabs(again.page)).toHaveText(['Caller']);
  await expect(codeRegion(again.page).locator('.cm-note')).toHaveText(/looks here/);
  await again.page.keyboard.press('Control+Shift+N');
  const row = again.page.getByRole('region', { name: 'Notes', exact: true }).getByRole('row');
  await expect(row.filter({ hasText: 'looks here' })).toBeVisible();
  await screen(again.page, '189-2-long-method');
});
