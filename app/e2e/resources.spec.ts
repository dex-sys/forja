import { code, codeRegion, expect, projectOpen, screen, tabs, test, treeRow } from './helpers';

test('the manifest, a layout, text, an image and binary data', async ({ launch }) => {
  const { page } = await launch();
  await projectOpen(page);
  const open = async (...path: string[]) => {
    for (const folder of path.slice(0, -1)) {
      const row = treeRow(page, folder);
      await expect(row).toBeVisible();
      if ((await row.getAttribute('aria-expanded')) !== 'true') await row.press('ArrowRight');
      await expect(row).toHaveAttribute('aria-expanded', 'true');
    }
    await treeRow(page, path.at(-1) ?? '').press('Enter');
  };

  await open('res:', 'res:AndroidManifest.xml');
  const manifest = code(page, 'AndroidManifest.xml');
  await expect(manifest).toContainText('package="com.forja.demo"');
  await expect(manifest).toContainText('android:name="com.forja.demo.MainActivity"');
  await screen(page, '14-manifest');
  // The class it names leads to its code.
  await manifest.getByText('com.forja.demo.MainActivity').click({ modifiers: ['Control'] });
  await expect(code(page, 'MainActivity.java')).toBeVisible();

  await open('res:', 'res:res/', 'res:res/layout/', 'res:res/layout/activity_main.xml');
  const layout = code(page, 'activity_main.xml');
  await expect(layout).toContainText('<LinearLayout');
  await expect(layout).toContainText('android:text="Hello from the layout"');
  await screen(page, '15-layout');

  await open('res:', 'res:assets/', 'res:assets/notes.txt');
  await expect(code(page, 'notes.txt')).toContainText('The second line mentions Greeter.');

  await open('res:', 'res:res/', 'res:res/drawable/', 'res:res/drawable/icon.png');
  await expect(codeRegion(page).getByRole('img', { name: 'icon.png' })).toBeVisible();
  await expect(codeRegion(page)).toContainText('32 × 32 px');
  await screen(page, '16-image');

  await open('res:', 'res:assets/', 'res:assets/data.bin');
  await expect(codeRegion(page)).toContainText('Not text or an image');
  await expect(tabs(page).filter({ hasText: 'data.bin' })).toHaveAttribute('aria-selected', 'true');
  await screen(page, '17-binary');
});
