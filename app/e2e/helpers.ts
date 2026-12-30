// What the specs share: a fresh app per launch, the checks every test ends with, and the locators
// of the parts of the window, by role and name as a user finds them.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import {
  _electron,
  expect,
  test as base,
  type ElectronApplication,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

export { expect };

const APP_DIR = resolve(__dirname, '..');
const FIXTURE = resolve(
  APP_DIR,
  process.env.FORJA_E2E_APK ?? '../engine/contract-tests/build/fixture/forja-fixtures.apk',
);
/** The fixtures of the trace (engine/contract-tests/src/test/resources/trace), as an APK. */
export const TRACE_APK = resolve(FIXTURE, '../forja-trace.apk');
/** The methods of the flow graph (engine/contract-tests/src/test/resources/flow), as an APK. */
export const FLOW_APK = resolve(FIXTURE, '../forja-flow.apk');
/** The classes of the calls graph (engine/contract-tests/src/test/resources/calls), as an APK. */
export const CALLS_APK = resolve(FIXTURE, '../forja-calls.apk');
/** A table of strings in three languages, one read through its field of R (S2-11). */
export const STRINGS_APK = resolve(FIXTURE, '../forja-strings.apk');
/** What a Manifest exports (engine/contract-tests/src/fixture/summary-apk). */
export const SUMMARY_APK = resolve(FIXTURE, '../forja-summary.apk');
/** A class, a field and a method of one letter, and a method jadx decompiles wrong (S3-07). */
export const OPTIONS_APK = resolve(FIXTURE, '../forja-options.apk');
/** A class, a method and a file with names of 5,000 characters (#189). */
export const LONG_APK = resolve(FIXTURE, '../forja-long-names.apk');
/** A React Native app with a Hermes bundle, and one with a bundle of plain JavaScript (S3-14). */
export const HERMES_APK = resolve(FIXTURE, '../forja-hermes.apk');
export const JS_APK = resolve(FIXTURE, '../forja-js.apk');
const SCREENS = join(__dirname, 'out', 'screens');
const CACHE = join(__dirname, 'out', 'cache');

export const DEMO = 'Lcom/forja/demo/';
/** The demo app's classes (engine/contract-tests/src/fixture): their ids, by simple name. */
export const id = (name: string) => `${DEMO}${name};`;
/** `MainActivity` with a Cyrillic A. */
export const LOOK_ALIKE = 'Main\u0410ctivity';

interface Launch {
  /** Whether the fixture APK is opened from the command line, as `forja app.apk`. */
  readonly open?: boolean;
  /** Another APK in place of the fixture. */
  readonly from?: string;
  /** The HOME of an earlier launch of this test, closed by now: what it remembered. */
  readonly home?: string;
  /** Another file for the command line in place of the APK, such as a project. */
  readonly file?: string;
  /** Variables of the environment to change; an empty one counts as unset for the locale. */
  readonly env?: Readonly<Record<string, string>>;
}

export interface Forja {
  readonly app: ElectronApplication;
  readonly page: Page;
  /** This launch's HOME, with nothing but the APK at first. */
  readonly home: string;
  /** The fixture APK, copied into HOME: the screenshots show no path of this machine. */
  readonly apk: string;
}

interface Running extends Forja {
  readonly problems: string[];
}

/** A cache for each HOME: Forja's code searched is not shared between tests, the fonts' index is. */
function cacheOf(home: string): string {
  const cache = join(home, '.cache');
  const fonts = join(CACHE, 'fontconfig');
  mkdirSync(cache, { recursive: true });
  mkdirSync(fonts, { recursive: true });
  if (!existsSync(join(cache, 'fontconfig'))) symlinkSync(fonts, join(cache, 'fontconfig'));
  return cache;
}

async function start(
  dir: string,
  { open = true, from = FIXTURE, home = join(dir, 'home'), file, env }: Launch,
) {
  mkdirSync(home, { recursive: true });
  const apk = join(home, basename(from));
  copyFileSync(from, apk);
  // Offline, only these ports may carry a packet: the later switch wins over Playwright's `=0`.
  const [devtools, inspector] = process.env.FORJA_E2E_PORTS?.split(',') ?? [];
  const ports =
    devtools && inspector
      ? [`--remote-debugging-port=${devtools}`, `--inspect=${inspector}`]
      : [];
  const app = await _electron.launch({
    // The app's folder first: what follows it is not taken for a file to open.
    args: [process.env.FORJA_E2E_APP ?? APP_DIR, '--ozone-platform=headless', ...ports, ...(open ? [file ?? apk] : [])],
    // Without it Playwright adds --no-sandbox, which the app refuses (RNF-17).
    chromiumSandbox: true,
    env: {
      ...(process.env as Record<string, string>),
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      // Kept between launches: a new one makes fontconfig index every font each time (13 s).
      XDG_CACHE_HOME: cacheOf(home),
      XDG_DATA_HOME: join(home, '.local', 'share'),
      ...env,
    },
  });
  const problems: string[] = [];
  const page = await app.firstWindow();
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`console ${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  await page.exposeFunction('forjaE2eViolation', (what: string) => problems.push(what));
  await page.evaluate(() => {
    document.addEventListener(
      'securitypolicyviolation',
      (e) => {
        const report = (window as unknown as { forjaE2eViolation: (what: string) => void })
          .forjaE2eViolation;
        report(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
      },
      true,
    );
  });
  // What came before the listeners were there.
  for (const message of await page.consoleMessages()) {
    const text = `console ${message.type()}: ${message.text()}`;
    if ((message.type() === 'error' || message.type() === 'warning') && !problems.includes(text)) {
      problems.push(text);
    }
  }
  for (const error of await page.pageErrors()) problems.push(`page error: ${error.message}`);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1280, 800);
  });
  await app.context().tracing.start({ screenshots: true, snapshots: true });
  // The welcome screen's keys answer once it is drawn.
  if (!open) await expect(page.getByRole('heading', { name: 'Forja' })).toBeVisible();
  return { app, page, home, apk, problems };
}

async function stop(running: Running, info: TestInfo): Promise<void> {
  const { app, page } = running;
  const failed = info.status !== info.expectedStatus || running.problems.length > 0;
  if (failed) {
    const shot = info.outputPath('failure.png');
    await page.screenshot({ path: shot }).then(
      () => info.attach('failure', { path: shot, contentType: 'image/png' }),
      () => undefined,
    );
  }
  const trace = failed ? { path: info.outputPath('trace.zip') } : {};
  // A test may have closed its app already.
  await app.context().tracing.stop(trace).catch(() => undefined);
  await app.close().catch(() => undefined);
}

export const test = base.extend<{ launch: (options?: Launch) => Promise<Forja> }>({
  // Playwright reads the fixtures a fixture needs from this pattern: none here.
  // eslint-disable-next-line no-empty-pattern
  launch: async ({}, use, info) => {
    const dir = mkdtempSync(join(tmpdir(), 'forja-e2e-'));
    const all: Running[] = [];
    await use(async (options = {}) => {
      const running = await start(join(dir, String(all.length)), options);
      all.push(running);
      return running;
    });
    const problems: string[] = [];
    for (const running of all) {
      problems.push(...running.problems);
      await stop(running, info);
    }
    rmSync(dir, { recursive: true, force: true });
    expect(problems, 'errors, warnings or CSP violations in the page').toEqual([]);
  },
});

/** A screenshot for the review, in e2e/out/screens. */
export async function screen(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENS, { recursive: true });
  // The pointer out of the way, and nothing half drawn.
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({ path: join(SCREENS, `${name}.png`), animations: 'disabled' });
}

// --- The window's parts ----------------------------------------------------------------------

export const tree = (page: Page) => page.getByRole('treegrid', { name: /^Classes/ });
export const filterField = (page: Page) =>
  page.getByRole('textbox', { name: 'Filter classes and files' });
/** A row of the tree by its node id: names repeat (a class and its file, look-alikes). */
export const treeRow = (page: Page, nodeId: string) =>
  page.locator(`aside [role=row][data-key="${nodeId}"]`);
export const tabs = (page: Page) =>
  page.getByRole('tablist', { name: 'Open classes' }).getByRole('tab');
export const codeRegion = (page: Page) => page.getByRole('region', { name: 'Code' });
/** The code on screen, by what a screen reader calls it (`Name.java`, `Name.smali`, a file). */
export const code = (page: Page, label: string | RegExp) =>
  page.getByRole('textbox', { name: label, exact: true });

export async function projectOpen(page: Page): Promise<void> {
  await expect(tree(page).getByRole('row').first()).toBeVisible({ timeout: 60_000 });
}

/** Opens a class or a file through the tree's filter, with the keyboard. */
export async function openFromFilter(page: Page, query: string, nodeId: string): Promise<void> {
  await filterField(page).fill(query);
  const row = treeRow(page, nodeId);
  // The filtered tree's row, its match marked: the whole tree may show the node too.
  await expect(row.locator('mark').first()).toBeVisible();
  await row.press('Enter');
}

/** Puts the caret `into` characters inside the `nth` place where `text` is drawn in the code. */
export async function caretIn(editor: Locator, text: string, nth = 0, into = 1): Promise<void> {
  const span = editor.getByText(text, { exact: true }).nth(nth);
  await span.click({ position: { x: 1, y: 5 } });
  for (let i = 0; i < into; i++) await editor.press('ArrowRight');
}

/** The number of the line the caret is in, as the gutter highlights it. */
export const caretLine = (page: Page) =>
  codeRegion(page).locator('.cm-lineNumbers .cm-activeLineGutter');

/** Makes the next "Open" dialog answer `path`. */
export async function answerOpenDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, path);
}

/** Makes the next "Save" dialogs answer `path`. */
export async function answerSaveDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: chosen });
  }, path);
}

/** The engine this app started: a child of its main process. */
export async function engineOf(app: ElectronApplication): Promise<number> {
  const main = String(await app.evaluate(() => process.pid));
  for (const thread of readdirSync(`/proc/${main}/task`)) {
    const children = readFileSync(`/proc/${main}/task/${thread}/children`, 'utf8');
    for (const pid of children.split(' ').filter(Boolean)) {
      if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('forja.server.Main')) {
        return Number(pid);
      }
    }
  }
  throw new Error('The app has no engine process');
}

// --- Accessibility ---------------------------------------------------------------------------

export interface AllowedViolation {
  readonly rule: string;
  readonly target: string;
  /** The maintenance issue that fixes it; 0 while it has none. */
  readonly issue: number;
}

export const axeSource = () =>
  readFileSync(createRequire(__filename).resolve('axe-core/axe.min.js'), 'utf8');
