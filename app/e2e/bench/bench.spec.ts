// The app's performance on the public APKs of the corpus (docs/rendimiento.md). It measures, it
// does not judge: a figure over its limit is written down, and only a run that cannot be trusted
// fails. No window is opened (--ozone-platform=headless, as in the tests).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  answerOpenDialog,
  code,
  engineOf,
  expect,
  filterField,
  test,
  tree,
  treeRow,
  type Forja,
} from '../helpers';

interface Apk {
  readonly file: string;
  /** The app's own package: its classes are the ones opened. */
  readonly pkg: string;
  /** Code search decompiles the whole APK: only on the small one. */
  readonly codeSearch?: boolean;
  /** One very long, and another. */
  readonly long?: readonly [string, string];
  /** Available memory it needs, in MB. */
  readonly needsMb?: number;
}

const APKS: Record<string, Apk> = {
  binaryeye: {
    file: 'de.markusfisch.android.binaryeye_184.apk',
    pkg: 'de.markusfisch.android.binaryeye',
    codeSearch: true,
  },
  newpipe: {
    file: 'org.schabi.newpipe_1017.apk',
    pkg: 'org.schabi.newpipe',
    long: ['Landroidx/recyclerview/widget/RecyclerView;', 'Landroidx/fragment/app/Fragment;'],
  },
  element: { file: 'im.vector.app_40106624.apk', pkg: 'im.vector.app', needsMb: 5000 },
};

/** `FORJA_BENCH_CLASSES=0` measures only the rest: the classes take most of the time. */
const CLASSES = Number(process.env.FORJA_BENCH_CLASSES ?? 100);
const SEED = 34;
const TIMES = 15;
/** A task made on purpose: a run whose observer misses it says nothing. */
const CONTROL_MS = 80;
/** This long without a new long task, and what was asked for is done with. */
const QUIET_MS = 700;
const CODE_TIMEOUT_MS = 30_000;
const NOISY_LOAD = 4;
const OUT = resolve(__dirname, '../out/bench');

interface LongTask {
  readonly start: number;
  readonly dur: number;
}

interface BenchWindow {
  forjaTasks: LongTask[];
  forjaDownAt: number | null;
  forjaKeyAt: number | null;
  forjaPainted: (label: string, timeout: number) => Promise<number | null>;
  forjaOpening: () => Promise<number>;
  forjaAwaited: Promise<number | null>;
}

/** In the page: the long tasks, and when a press was answered by what it asked for. */
async function mark(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as BenchWindow;
    w.forjaTasks = [];
    w.forjaDownAt = null;
    w.forjaKeyAt = null;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        w.forjaTasks.push({ start: e.startTime, dur: e.duration });
      }
    }).observe({ type: 'longtask' });
    document.addEventListener('pointerdown', (e) => (w.forjaDownAt = e.timeStamp), true);
    document.addEventListener('keydown', (e) => (w.forjaKeyAt = e.timeStamp), true);
    // Painted: the editor's label is the class's, then one frame and one task.
    const after = (from: number, done: (ms: number) => void) => {
      requestAnimationFrame(() =>
        setTimeout(() => {
          done(performance.now() - from);
        }, 0),
      );
    };
    w.forjaPainted = (label, timeout) =>
      new Promise((done) => {
        w.forjaDownAt = null;
        const end = performance.now() + timeout;
        const tick = () => {
          const host = document.querySelector('section[aria-label=Code] div[class*=host]');
          const code = host?.shadowRoot?.querySelector('.cm-content');
          if (w.forjaDownAt !== null && code?.getAttribute('aria-label') === label) {
            after(w.forjaDownAt, done);
          } else if (performance.now() > end) done(null);
          else requestAnimationFrame(tick);
        };
        tick();
      });
    w.forjaOpening = () =>
      new Promise((done) => {
        w.forjaKeyAt = null;
        const seen = () =>
          [...document.querySelectorAll('h1')].some((h) => h.textContent.startsWith('Opening'));
        const observer = new MutationObserver(() => {
          if (w.forjaKeyAt === null || !seen()) return;
          observer.disconnect();
          after(w.forjaKeyAt, done);
        });
        observer.observe(document.body, { subtree: true, childList: true });
      });
  });
}

const now = (page: Page) => page.evaluate(() => performance.now());

/** Waits until the window has been free for a while, and gives the long tasks since `since`. */
async function tasksSince(page: Page, since: number): Promise<LongTask[]> {
  return page.evaluate(
    async ([from, quiet]) => {
      const w = window as unknown as BenchWindow;
      const start = performance.now();
      for (;;) {
        await new Promise((done) => setTimeout(done, 100));
        const last = Math.max(start, ...w.forjaTasks.map((t) => t.start + t.dur));
        if (performance.now() - last >= quiet) break;
      }
      return w.forjaTasks.filter((t) => t.start + t.dur > from);
    },
    [since, QUIET_MS] as const,
  );
}

const longest = (tasks: readonly LongTask[]) => Math.round(Math.max(0, ...tasks.map((t) => t.dur)));

/**
 * The longest task of `action`, each of `times`; `before` and `after` are not measured. What the
 * test looks for goes in `after` where it can: Playwright walks the whole page to find it, in the
 * window's own thread, and that was counted as the app's (up to 35 ms). `after` only looks: a key
 * that did nothing has to fail there.
 */
async function scenario(
  page: Page,
  times: number,
  action: () => Promise<void>,
  before?: () => Promise<void>,
  after?: () => Promise<void>,
): Promise<{ longestMs: number; each: number[]; ms?: number[] }> {
  const each: number[] = [];
  const ms: number[] = [];
  for (let i = 0; i < times; i++) {
    if (before) {
      await before();
      await tasksSince(page, await now(page));
    }
    const from = await now(page);
    await action();
    ms.push(Math.round((await now(page)) - from));
    each.push(longest(await tasksSince(page, from)));
    await after?.();
  }
  // With `after`, the action is only a key: how long that took says nothing.
  return { longestMs: Math.max(...each), each, ...(!after && { ms }) };
}

/** An open that never painted counts as the slowest, so no percentile looks better than it is. */
function summary(samples: readonly (number | null)[]) {
  const ms = samples.map((s) => s ?? Infinity).sort((a, b) => a - b);
  const at = (p: number) => {
    const value = ms[Math.max(0, Math.ceil((p / 100) * ms.length) - 1)] ?? NaN;
    return value === Infinity ? 'timeout' : Math.round(value);
  };
  const failures = samples.filter((s) => s === null).length;
  return { n: samples.length, p50: at(50), p95: at(95), max: at(100), failures };
}

/** A seeded shuffle (mulberry32): the same classes in every run. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let a = seed;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

interface Picked {
  readonly id: string;
  readonly name: string;
}

/**
 * The app's top-level classes under their own names, unique among them; and the package with the
 * most classes, with the packages to expand down to it.
 */
async function survey(page: Page, pkg: string) {
  return page.evaluate(async (own) => {
    const api = (
      window as unknown as {
        forja: {
          tree: {
            children: (id: string) => Promise<{ id: string; kind: string; name: string }[]>;
          };
        };
      }
    ).forja.tree;
    type Node = Awaited<ReturnType<typeof api.children>>[number];
    const classes: { id: string; name: string }[] = [];
    let largest = { classes: 0, path: [] as string[] };
    const walk = async (node: Node, path: string[]) => {
      const children = await api.children(node.id);
      const here = [...path, node.id];
      const direct = children.filter((c) => c.kind !== 'package');
      if (direct.length > largest.classes) largest = { classes: direct.length, path: here };
      const name = node.id.slice('pkg:'.length);
      if (name === own || name.startsWith(`${own}.`)) {
        for (const c of direct) {
          if (!c.id.includes('$') && (c.id.endsWith(`/${c.name};`) || c.id === `L${c.name};`)) {
            classes.push({ id: c.id, name: c.name });
          }
        }
      }
      for (const c of children) if (c.kind === 'package') await walk(c, here);
    };
    const state = await (
      window as unknown as { forja: { project: { state: () => Promise<{ roots?: Node[] }> } } }
    ).forja.project.state();
    for (const root of state.roots ?? []) if (root.kind === 'package') await walk(root, []);
    return { classes, largest };
  }, pkg);
}

/** A row of the browse tree, scrolled to: the tree draws only those in view. */
async function scrolledTo(page: Page, id: string): Promise<Locator> {
  const row = treeRow(page, id);
  // Again until it is there: the children of a row just expanded may still be on their way.
  await expect(async () => {
    await tree(page).evaluate(async (el, key) => {
      const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
      const drawn = () => el.querySelector(`[role=row][data-key="${CSS.escape(key)}"]`);
      el.scrollTop = 0;
      await frame();
      while (!drawn() && el.scrollTop + el.clientHeight + 1 < el.scrollHeight) {
        el.scrollTop += el.clientHeight;
        await frame();
      }
      drawn()?.scrollIntoView({ block: 'center' });
    }, id);
    await expect(row).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return row;
}

/** Opens a class with a click on its row in the filtered tree: from the press to its code. */
async function openClass(page: Page, cls: Picked) {
  const from = await now(page);
  await filterField(page).fill(cls.id.slice(1, -1).replaceAll('/', '.'));
  const row = treeRow(page, cls.id);
  await expect(row.locator('mark').first()).toBeVisible();
  await page.evaluate(
    ([label, timeout]) => {
      const w = window as unknown as BenchWindow;
      w.forjaAwaited = w.forjaPainted(label, timeout);
    },
    [`${cls.name}.java`, CODE_TIMEOUT_MS] as const,
  );
  await row.click();
  const ms = await page.evaluate(() => (window as unknown as BenchWindow).forjaAwaited);
  // Once the window is quiet: a task just after the paint is this open's too.
  return { ms, tasks: await tasksSince(page, from) };
}

/** A figure of /proc/<pid>/status, in MB. */
function memoryOf(pid: number) {
  const status = readFileSync(`/proc/${String(pid)}/status`, 'utf8');
  const mb = (key: string) =>
    Math.round(Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(status)?.[1] ?? NaN) / 1024);
  return { vmHwmMb: mb('VmHWM'), rssAnonMb: mb('RssAnon') };
}

function machine() {
  const available = /^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1];
  return { load: loadavg()[0] ?? 0, availableMb: Math.round(Number(available) / 1024) };
}

/** The key, then the dialog's answer: how long to "Opening" painted, and until the tree shows. */
async function open({ app, page, apk }: Forja) {
  await answerOpenDialog(app, apk);
  await page.evaluate(() => {
    const w = window as unknown as BenchWindow;
    w.forjaAwaited = w.forjaOpening();
  });
  const from = await now(page);
  await page.keyboard.press('Control+o');
  const openingMs = await page.evaluate(() => (window as unknown as BenchWindow).forjaAwaited);
  await expect(tree(page).getByRole('row').first()).toBeVisible({ timeout: 10 * 60_000 });
  const treeMs = Math.round((await now(page)) - from);
  return {
    openingMs: openingMs === null ? null : Math.round(openingMs),
    treeMs,
    longestMs: longest(await tasksSince(page, from)),
  };
}

/** The symbol box: from the query to its answer, then closed. */
async function symbolSearch(page: Page, query: string) {
  await page.keyboard.press('Control+n');
  const box = page.getByRole('dialog', { name: 'Go to class or symbol' });
  await box.getByPlaceholder('Class, method or field').fill(query);
  await expect(box.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('Escape');
  if (await box.isVisible()) await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
}

/** Turns one scope of the search on, and the others off, without searching. */
async function onlyScope(page: Page, name: string) {
  // After a search, a change of scope searches again: not with nothing to look for.
  await page
    .getByRole('region', { name: 'Search the APK' })
    .getByRole('textbox', { name: 'Search for' })
    .fill('');
  const scopes = page.getByRole('group', { name: 'Search in' });
  const scope = (other: string) => scopes.getByRole('button', { name: other });
  if ((await scope(name).getAttribute('aria-pressed')) !== 'true') await scope(name).click();
  for (const other of ['Names', 'Code', 'Resources'].filter((o) => o !== name)) {
    if ((await scope(other).getAttribute('aria-pressed')) === 'true') await scope(other).click();
  }
  await tasksSince(page, await now(page));
}

async function textSearch(page: Page, query: string) {
  const pane = page.getByRole('region', { name: 'Search the APK' });
  const field = pane.getByRole('textbox', { name: 'Search for' });
  await field.fill(query);
  await field.press('Enter');
  // Its end: the button is Search again.
  await expect(pane.getByRole('button', { name: 'Search', exact: true })).toBeVisible({
    timeout: 8 * 60_000,
  });
}

for (const [key, apk] of Object.entries(APKS)) {
  test(key, async ({ launch }) => {
    const dir = process.env.FORJA_BENCH_DIR;
    if (!dir) throw new Error('FORJA_BENCH_DIR: the folder with the APKs is not set');
    const from = join(resolve(dir), apk.file);
    test.skip(!existsSync(from), `${apk.file} is not in FORJA_BENCH_DIR`);
    const before = machine();
    test.skip(
      before.availableMb < (apk.needsMb ?? 0),
      `${String(before.availableMb)} MB available, ${String(apk.needsMb)} needed`,
    );

    const forja = await launch({ open: false, from });
    const { app, page } = forja;
    // The tracing of the tests takes screenshots and snapshots: it would be measured too.
    await app.context().tracing.stop();
    await mark(page);

    // The control: without it the zeros below would mean nothing.
    const control = await now(page);
    await page.evaluate((ms) => {
      setTimeout(() => {
        const end = performance.now() + ms;
        while (performance.now() < end);
      }, 0);
    }, CONTROL_MS);
    const seen = longest(await tasksSince(page, control));
    expect(seen, 'VOID: the injected long task was not seen').toBeGreaterThanOrEqual(
      CONTROL_MS - 5,
    );

    const result: Record<string, unknown> = {
      apk: apk.file,
      date: new Date().toISOString(),
      commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: __dirname })
        .toString()
        .trim(),
      uncommittedChanges:
        execFileSync('git', ['status', '--porcelain'], { cwd: __dirname }).toString() !== '',
      jadx: /^jadx = "(.+)"/m.exec(
        readFileSync(resolve(__dirname, '../../../engine/gradle/libs.versions.toml'), 'utf8'),
      )?.[1],
      cpu: `${cpus()[0]?.model ?? '?'} x${String(cpus().length)}`,
      ramMb: Math.round(totalmem() / 2 ** 20),
      before,
      controlMs: seen,
    };
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${key}-${new Date().toISOString().replaceAll(':', '-')}.json`);
    const save = (name: string, value: unknown) => {
      result[name] = value;
      writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
      console.log(`BENCH ${key} ${name} ${JSON.stringify(value)}`);
    };

    save('load', await open(forja));
    const found = await survey(page, apk.pkg);
    const unique = new Map<string, number>();
    for (const c of found.classes) unique.set(c.name, (unique.get(c.name) ?? 0) + 1);
    const picks = shuffled(
      found.classes.filter((c) => unique.get(c.name) === 1),
      SEED,
    ).slice(0, CLASSES);
    save('classes', {
      own: found.classes.length,
      opened: picks.length,
      largestPackage: {
        id: found.largest.path.at(-1),
        classes: found.largest.classes,
      },
    });

    // Each class for the first time, and then again after one other.
    const first: (number | null)[] = [];
    const cached: (number | null)[] = [];
    let worst = { longestMs: 0, class: '', open: 'none' };
    let firstClass = 0;
    const seenTasks = (cls: Picked, how: string, tasks: readonly LongTask[]) => {
      if (longest(tasks) > worst.longestMs) {
        worst = { longestMs: longest(tasks), class: cls.id, open: how };
      }
    };
    const failed: string[] = [];
    const visit = async (cls: Picked, how: 'first' | 'cached') => {
      const { ms, tasks } = await openClass(page, cls);
      (how === 'first' ? first : cached).push(ms);
      if (ms === null) failed.push(`${how} ${cls.id}`);
      return tasks;
    };
    let previous: Picked | undefined;
    for (const [i, cls] of picks.entries()) {
      const tasks = await visit(cls, 'first');
      if (i === 0) firstClass = longest(tasks);
      else seenTasks(cls, 'first', tasks);
      if (previous) seenTasks(previous, 'cached', await visit(previous, 'cached'));
      previous = cls;
    }
    // The last one has no next class to come back from.
    const [start] = picks;
    if (start && previous && picks.length > 1) {
      await openClass(page, start);
      seenTasks(previous, 'cached', await visit(previous, 'cached'));
    }
    save('firstOpenMs', summary(first));
    save('cachedOpenMs', summary(cached));
    save('firstClassLongestTaskMs', firstClass);
    save('classesLongestTask', worst);
    save('failedOpens', failed);

    // Out of the filter: the browse tree, then down to the largest package.
    await filterField(page).press('Escape');
    await tasksSince(page, await now(page));
    const { path } = found.largest;
    for (const id of path.slice(0, -1)) {
      const row = await scrolledTo(page, id);
      if ((await row.getAttribute('aria-expanded')) !== 'true') await row.press('ArrowRight');
      await expect(row).toHaveAttribute('aria-expanded', 'true');
    }
    const target = path.at(-1) ?? '';
    const packageRow = () => treeRow(page, target);
    const collapse = async () => {
      const row = await scrolledTo(page, target);
      if ((await row.getAttribute('aria-expanded')) === 'true') await row.press('ArrowLeft');
      await expect(row).toHaveAttribute('aria-expanded', 'false');
      await row.focus();
    };
    save(
      'expandLargestPackage',
      await scenario(
        page,
        TIMES,
        () => page.keyboard.press('ArrowRight'),
        collapse,
        () => expect(packageRow()).toHaveAttribute('aria-expanded', 'true'),
      ),
    );

    const filtered = async () => {
      await filterField(page).fill('a');
      await expect(page.getByText(/matches/).first()).toBeVisible();
    };
    const cleared = async () => {
      await filterField(page).press('Escape');
      await expect(filterField(page)).toHaveValue('');
      await expect(tree(page)).toHaveAccessibleName('Classes');
      await expect(tree(page).getByRole('row').first()).toBeVisible();
    };
    const isFiltered = () => expect(tree(page)).toHaveAccessibleName(/filtered|matching/i);
    const isWhole = async () => {
      await expect(filterField(page)).toHaveValue('');
      await expect(tree(page)).toHaveAccessibleName('Classes');
    };
    const inField = (start: () => Promise<void>) => async () => {
      await start();
      // Leaving the filter gives the focus to the tree, once it is whole: after that.
      await tasksSince(page, await now(page));
      await filterField(page).focus();
      await tasksSince(page, await now(page));
      await expect(filterField(page)).toBeFocused();
    };
    const type = () => page.keyboard.press('a');
    save('filterA', await scenario(page, TIMES, type, inField(cleared), isFiltered));
    const leave = () => page.keyboard.press('Escape');
    save('leaveFilter', await scenario(page, TIMES, leave, inField(filtered), isWhole));
    await cleared();

    save('symbolSearch', await scenario(page, TIMES, () => symbolSearch(page, 'Act')));
    await page.keyboard.press('Control+Shift+F');
    await onlyScope(page, 'Names');
    save('nameSearch', await scenario(page, TIMES, () => textSearch(page, 'Activity')));
    await onlyScope(page, 'Resources');
    save('resourceSearch', await scenario(page, TIMES, () => textSearch(page, 'http')));
    if (apk.codeSearch) {
      await onlyScope(page, 'Code');
      save('codeSearch', await scenario(page, TIMES, () => textSearch(page, 'http')));
    }

    const renderer = await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId() ?? 0,
    );
    save('memory', { renderer: memoryOf(renderer), engine: memoryOf(await engineOf(app)) });

    // A tab with a very long class, from another one (#124). Last: its memory was never counted.
    if (apk.long) {
      // The search has a tab too, and would be the next one.
      await page.getByRole('textbox', { name: 'Search for' }).press('Control+w');
      await expect(page.getByRole('region', { name: 'Search the APK' })).toBeHidden();
      const labels: string[] = [];
      for (const id of apk.long) {
        const name = id.slice(id.lastIndexOf('/') + 1, -1);
        labels.push(`${name}.java`);
        await openClass(page, { id, name });
        await treeRow(page, id).dblclick();
      }
      await cleared();
      const [long = '', other = ''] = labels;
      const next = () => page.keyboard.press('Control+Tab');
      const on = (label: string) => async () => {
        if ((await code(page, label).count()) === 0) await next();
        await expect(code(page, label)).toBeVisible();
      };
      const shows = (label: string) => () => expect(code(page, label)).toBeVisible();
      await on(long)();
      save('toLongClass', await scenario(page, TIMES, next, on(other), shows(long)));
      save('fromLongClass', await scenario(page, TIMES, next, on(long), shows(other)));
    }

    const after = machine();
    save('after', after);
    save('noisy', Math.max(before.load, after.load) > NOISY_LOAD);
  });
}
