// "Copy as Frida hook" (S3-06): from the keyboard, the context menu and the Edit menu, what goes
// to the clipboard and what is said.
import type { ElectronApplication, Page } from '@playwright/test';
import { caretIn, code, expect, id, openFromFilter, projectOpen, screen, test } from './helpers';

const item = (page: Page) => page.getByRole('menuitem', { name: 'Copy as Frida hook' });
const said = (page: Page) => page.getByRole('status').filter({ hasText: /hook/i });
const clipboard = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.readText());
const clear = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.writeText('untouched'));
/** The lines of a script that say which method it hooks. */
const hooked = async (app: ElectronApplication) =>
  (await clipboard(app)).split('\n').filter((l) => /^ {2}const cls|^ {2}hook\(|^\/\/ com/.test(l));

const GREET = [
  '// com.forja.demo.Greeter.greet(java.lang.String): java.lang.String',
  '  const cls = Java.use("com.forja.demo.Greeter");',
  '  hook(cls["greet"].overload("java.lang.String"));',
];

async function greeter(page: Page) {
  await projectOpen(page);
  await openFromFilter(page, 'Greeter', id('Greeter'));
  const editor = code(page, 'Greeter.java');
  await expect(editor).toBeFocused();
  return editor;
}

test('from the keyboard, in Java and in smali, and on a name or around the caret', async ({
  launch,
}) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await clear(app);
  await caretIn(editor, 'greet', 0, 1);
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of greet copied.');
  await expect(editor).toBeFocused();
  await screen(page, 's3-06-hook-copied');
  expect(await hooked(app)).toEqual(GREET);
  const script = await clipboard(app);
  expect(script).toContain('const result = method.call(this, a0);');
  // Moving the caret takes the message away.
  await editor.press('ArrowDown');
  await expect(said(page)).toHaveCount(0);
  // Inside its body, on a field: the method around.
  await clear(app);
  await caretIn(editor, 'count', 1);
  await editor.press('Control+Shift+H');
  await expect.poll(() => clipboard(app)).toBe(script);
  // A call to outside the APK.
  await clear(app);
  await caretIn(editor, 'concat');
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText(
    'A Frida hook is made for a method of the APK, and concat is not one.',
  );
  expect(await clipboard(app)).toBe('untouched');

  await editor.press('Control+Shift+S');
  const smali = code(page, 'Greeter.smali');
  await expect(smali).toBeFocused();
  // The call to outside the APK, in smali.
  await clear(app);
  await smali.getByText('concat', { exact: true }).click();
  await smali.press('Control+Shift+H');
  await expect(said(page)).toHaveText(
    'A Frida hook is made for a method of the APK, and concat is not one.',
  );
  expect(await clipboard(app)).toBe('untouched');
  // Inside greet: the smali writes the static method before it.
  await smali.locator('.cm-line', { hasText: '"Hello, "' }).click();
  await smali.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of greet copied.');
  expect(await clipboard(app)).toBe(script);
});

test('from the menus: a method, a static one, and nothing on a field', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await clear(app);
  await editor.getByText('greet', { exact: true }).click({ button: 'right' });
  await expect(item(page)).toBeEnabled();
  await screen(page, 's3-06-hook-menu');
  await item(page).click();
  await expect(said(page)).toHaveText('Hook of greet copied.');
  await expect(editor).toBeFocused();
  expect(await hooked(app)).toEqual(GREET);

  await editor.getByText('count', { exact: true }).first().click({ button: 'right' });
  await expect(item(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await expect(editor).toBeFocused();

  // The Edit menu, on a static method: what the caret is in.
  await caretIn(editor, 'brand');
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await item(page).click();
  await expect(said(page)).toHaveText('Hook of brand copied.');
  await expect(editor).toBeFocused();
  expect((await hooked(app))[2]).toBe('  hook(cls["brand"].overload());');
});

test('a constructor, an abstract method and a static initialiser', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'Calc', 'Lcom/forja/fixtures/Calc;');
  const calc = code(page, 'Calc.java');
  await expect(calc).toBeFocused();
  await clear(app);
  await calc.locator('.cm-line', { hasText: 'Calc(int i)' }).getByText('Calc').click();
  await calc.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of Calc copied.');
  expect(await hooked(app)).toEqual([
    '// com.forja.fixtures.Calc.$init(int): void',
    '  const cls = Java.use("com.forja.fixtures.Calc");',
    '  hook(cls["$init"].overload("int"));',
  ]);
  expect(await clipboard(app)).not.toContain('result');

  await openFromFilter(page, 'Animal', 'Lcom/forja/fixtures/Animal;');
  const animal = code(page, 'Animal.java');
  await expect(animal).toBeFocused();
  await clear(app);
  await caretIn(animal, 'sound');
  await animal.press('Control+Shift+H');
  await expect(said(page)).toHaveText('sound is abstract: it has no body to hook.');
  expect(await clipboard(app)).toBe('untouched');

  await openFromFilter(page, 'Level', 'Lcom/forja/fixtures/Config$Level;');
  await expect(page.getByRole('textbox', { name: /\.java$/ })).toBeFocused();
  await page.keyboard.press('Control+Shift+S');
  const level = page.getByRole('textbox', { name: /\.smali$/ });
  await expect(level).toBeFocused();
  await level.press('Control+f');
  await page.getByRole('textbox', { name: 'Find' }).fill('<clinit>');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(level).toBeFocused();
  await level.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Frida cannot hook a static initialiser (<clinit>).');
  await level.press('Shift+F10');
  await expect(item(page)).toHaveAttribute('aria-disabled', 'true');
  expect(await clipboard(app)).toBe('untouched');
});

test('on a new, it says where the constructor is and not the method around', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  await openFromFilter(page, 'MainActivity', id('MainActivity'));
  const editor = code(page, 'MainActivity.java');
  await expect(editor).toBeFocused();
  await clear(app);
  const line = editor.locator('.cm-line', { hasText: 'new Greeter(' });
  await line.getByText('Greeter', { exact: true }).last().click();
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText(
    'To hook a constructor of Greeter, go to where Greeter declares it, or to this call in the smali.',
  );
  expect(await clipboard(app)).toBe('untouched');
  // As it says: the call in the smali names it.
  await editor.press('Control+Shift+S');
  const smali = code(page, 'MainActivity.smali');
  await expect(smali).toBeFocused();
  const call = smali.locator('.cm-line', { hasText: /invoke-direct.*Greeter;-><init>/ });
  await call.getByText('<init>', { exact: true }).click();
  await smali.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of <init> copied.');
  expect((await hooked(app)).slice(1)).toEqual([
    '  const cls = Java.use("com.forja.demo.Greeter");',
    '  hook(cls["$init"].overload());',
  ]);

  // An anonymous class: what it calls is not a constructor of the one named.
  await openFromFilter(page, 'Outer', 'Lcom/forja/fixtures/Outer;');
  const outer = code(page, 'Outer.java');
  await expect(outer).toBeFocused();
  await clear(app);
  await outer.locator('.cm-line', { hasText: 'new Runnable() {' }).getByText('Runnable').click();
  await outer.press('Control+Shift+H');
  await expect(page.getByRole('status').filter({ hasText: 'anonymous' })).toHaveText(
    'This makes an anonymous class from Runnable: its constructor is only in the smali.',
  );
  expect(await clipboard(app)).toBe('untouched');
});

interface Handlers {
  _invokeHandlers: Map<string, (event: unknown, ...args: unknown[]) => unknown>;
}

/** The signature of the methods with `text` in their id answers after `ms`, or fails. */
async function slow(app: ElectronApplication, text: string, ms: number, fail = false) {
  await app.evaluate(
    ({ ipcMain }, { wanted, wait, broken }) => {
      const handlers = (ipcMain as unknown as Handlers)._invokeHandlers;
      const real = handlers.get('code:signature');
      if (!real) throw new Error('No handler for code:signature');
      handlers.set('code:signature', async (event, ...args) => {
        if (!JSON.stringify(args).includes(wanted)) return real(event, ...args);
        await new Promise((r) => setTimeout(r, wait));
        if (broken) throw new Error('Injected failure');
        return real(event, ...args);
      });
    },
    { wanted: text, wait: ms, broken: fail },
  );
}

test('a late answer copies nothing once something else is asked or shown', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await slow(app, 'greet', 1500);
  await clear(app);
  await caretIn(editor, 'greet');
  await editor.press('Control+Shift+H');
  await openFromFilter(page, 'LongList', id('LongList'));
  await expect(code(page, 'LongList.java')).toBeFocused();
  await page.waitForTimeout(2000);
  expect(await clipboard(app)).toBe('untouched');
  await expect(said(page)).toHaveCount(0);

  // The one asked for last is the one copied.
  await openFromFilter(page, 'Greeter', id('Greeter'));
  await expect(editor).toBeFocused();
  await caretIn(editor, 'greet');
  await editor.press('Control+Shift+H');
  await caretIn(editor, 'brand');
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of brand copied.');
  await page.waitForTimeout(2000);
  expect((await hooked(app))[2]).toContain('"brand"');
});

test('a request that fails says so, and a slow one still copies', async ({ launch }) => {
  const { app, page } = await launch();
  const editor = await greeter(page);
  await slow(app, 'brand', 0, true);
  await caretIn(editor, 'brand');
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Could not copy the hook of brand. Try again.');
  // Past the five seconds a key press counts as one for the browser.
  await slow(app, 'greet', 7000);
  await clear(app);
  await caretIn(editor, 'greet');
  await editor.press('Control+Shift+H');
  await expect(said(page)).toHaveText('Hook of greet copied.', { timeout: 15_000 });
  expect(await hooked(app)).toEqual(GREET);
});
