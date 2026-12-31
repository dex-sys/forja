import {
  GADGET,
  type AdbState,
  type DeviceServer,
  type FridaApp,
  type FridaApps,
  type FridaOnDevice,
  type FridaPanelState,
  type FridaTarget,
  type PanelDevice,
} from '@shared/frida';
import { messageOf, printable, settlesWithin } from '../child';
import type { AdbTool, Phone, Watch } from './adb';
import { type FridaBridge, FridaError } from './frida-bridge';
import { isPackage, isProcess } from './package-name';
import { versionIn } from './version';

type Bridge = Pick<FridaBridge, 'start' | 'stop' | 'status' | 'onStatus' | 'device' | 'apps'>;

export interface FridaPanelDeps {
  readonly bridge: Bridge;
  /** Looked for each time: it may have been installed meanwhile. */
  readonly adb: () => AdbTool;
  /** The package of the open APK, if it has one. */
  readonly packageName: () => Promise<string | null>;
  /** How its Manifest calls its main process, if it says so, and the others. */
  readonly processes: () => Promise<{ readonly main: string | null; readonly others: readonly string[] }>;
  /** Where Frida looks for the gadget of a device, and whether one for it is there. */
  readonly gadget: (arch: string) => Pick<FridaTarget, 'gadgetFile' | 'hasGadget'>;
  /** What there is of the server that Forja starts (S5-07). */
  readonly server: (device: PanelDevice) => DeviceServer;
}

/**
 * The server as people name it, `frida-server`, `frida-server-17.31.1-android-arm64`…, and only in
 * the folder where it is put, which no app can write in. A process says of itself the name it
 * wants: an app could pass for it, and have its own program run with more rights than it has.
 */
const SERVER = /^(?:\/data\/local\/tmp\/)?([\w.+-]*frida-server[\w.+-]*)$/;
/** Frida and adb hear at once that a device has gone, and in any order. */
const LEAVE_MS = 1_000;
const SERVER_FOLDER = '/data/local/tmp/';

/**
 * What the Frida panel shows (S5-03): this computer's Frida, and the devices adb sees with what
 * there is of Frida in each. Nothing runs until `open`, and nothing is left running after `close`
 * but adb's own server, which other programs use (ADR-0008).
 */
export class FridaPanel {
  readonly #deps: FridaPanelDeps;
  readonly #listeners = new Set<(state: FridaPanelState) => void>();
  #open = false;
  #tool: AdbTool | undefined;
  #watch: Watch | undefined;
  #adb: AdbState = { state: 'starting' };
  #devices: readonly PanelDevice[] = [];
  /** The last look at each device: an earlier one that ends later says nothing. */
  readonly #looks = new Map<string, symbol>();
  /** When adb last stopped seeing each device. */
  readonly #left = new Map<string, number>();

  constructor(deps: FridaPanelDeps) {
    this.#deps = deps;
    deps.bridge.onStatus((status) => {
      if (!this.#open) return;
      this.#changed();
      if (status.state === 'ready') this.#lookAtAll();
    });
  }

  get state(): FridaPanelState {
    return {
      computer: this.#deps.bridge.status,
      adb: this.#adb,
      devices: this.#devices,
      servers: this.#devices.filter((d) => d.link === 'ready' && d.arch !== '').map(this.#deps.server),
      checking: this.#looks.size > 0,
    };
  }

  onState(listener: (state: FridaPanelState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Again while it is open, nothing. */
  open(): void {
    if (this.#open) return;
    this.#open = true;
    void this.#deps.bridge.start();
    this.#watchPhones();
  }

  async close(): Promise<void> {
    this.#open = false;
    this.#watch?.stop();
    this.#watch = undefined;
    this.#adb = { state: 'starting' };
    this.#devices = [];
    this.#looks.clear();
    this.#left.clear();
    await this.#deps.bridge.stop();
  }

  /** "Check again": what is missing is looked for, and the devices are asked. */
  check(): void {
    if (!this.#open) return;
    if (!this.#watch) this.#watchPhones();
    const { state } = this.#deps.bridge.status;
    if (state === 'ready') this.#lookAtAll();
    else if (state !== 'starting') void this.#deps.bridge.start();
  }

  /**
   * The apps that can be attached to. Without a server, only the one that carries the gadget or the
   * one that can be debugged: of any other Frida waits for ever, and says nothing (ADR-0008).
   */
  async apps(id: string): Promise<FridaApp[]> {
    const frida = this.#devices.find((d) => d.id === id)?.frida;
    const can = canJoin(frida);
    if (!can) return [];
    const apps = (await this.#deps.bridge.apps(id)).filter(
      (app) => (app.id === GADGET || isPackage(app.id)) && can(app.id),
    );
    return frida?.state === 'server' ? this.#withProcesses(id, apps) : apps;
  }

  /**
   * The other processes of the apps (#260): those that are running, and those that the Manifest of the
   * open APK says it has. Android says which is which: Frida calls them all by the name of the app, and
   * gives any of them for it. Only with a server can they be gone into.
   *
   * The name is not enough: an APK may give its own the name of one of another app, and an app may be
   * running for two users of the device. They have to be of the same user of Linux as what Frida gives.
   */
  async #withProcesses(id: string, apps: readonly FridaApp[]): Promise<FridaApp[]> {
    const [running, own, manifest] = await Promise.all([
      this.#tool ? processesIn(this.#tool, id) : [],
      this.#deps.packageName().catch(() => null),
      this.#deps.processes().catch(() => null),
    ]);
    if (running.length === 0) return [...apps];
    const uids = new Map(running.map(({ pid, uid }) => [pid, uid]));
    const byUid = Map.groupBy(running, ({ uid }) => uid);
    const known = new Set(apps.map((app) => app.id));
    const others: FridaApp[] = [];
    const mains = apps.map((app): FridaApp => {
      const said = app.id === own ? manifest : null;
      const main = said?.main ?? app.id;
      const found = new Map<string, FridaApp>();
      const put = (name: string, pid: number) => {
        if (name !== main && isProcess(name) && !known.has(name)) found.set(name, { id: name, name, pid, of: app.id });
      };
      for (const name of said?.others ?? []) put(name, 0);
      const uid = app.pid > 0 ? uids.get(app.pid) : undefined;
      const its = uid === undefined ? [] : (byUid.get(uid) ?? []);
      for (const { name, pid } of its) if (found.has(name) || name.startsWith(`${app.id}:`)) put(name, pid);
      others.push(...found.values());
      const pid = its.find(({ name }) => name === main)?.pid;
      if (uid === undefined || pid === app.pid) return app;
      // Of an app that is not the open one, nobody knows whether its main one is called otherwise.
      return pid === undefined && !said?.main ? app : { ...app, pid: pid ?? 0 };
    });
    return [...mains, ...others];
  }

  async appsAndOwn(id: string): Promise<FridaApps> {
    const [apps, own] = await Promise.all([this.apps(id), this.#deps.packageName().catch(() => null)]);
    return { apps, own };
  }

  /** Something has changed there: asked again, if it is still there. */
  async look(id: string): Promise<void> {
    if (!this.#open || this.#devices.find((d) => d.id === id)?.link !== 'ready') return;
    const seen = this.#look(id);
    this.#changed();
    await seen;
  }

  /** The user of Linux that a process runs as; null if it is not there. Rejects if Android does not say. */
  async uidAt(id: string, pid: number): Promise<number | null> {
    const running = this.#tool ? await processesIn(this.#tool, id) : [];
    if (running.length === 0) throw new Error('Android does not say which processes are running.');
    return running.find((p) => p.pid === pid)?.uid ?? null;
  }

  /** That of an app, whose main process is `pid`, or 0 if it is not running: then, for the first user. */
  async uidOf(id: string, app: string, pid: number): Promise<number | null> {
    const running = pid > 0 ? await this.uidAt(id, pid).catch(() => null) : null;
    if (running !== null) return running;
    // It goes in a line of a shell.
    if (!this.#tool || !/^[\w.]{1,255}$/.test(app)) return null;
    const { out } = await this.#tool.shell(id, `pm list packages -U ${app}`);
    for (const line of out.split('\n')) {
      const [, name, uid] = /^package:(\S+) uid:(\d{1,10})(?:,\d+)*\s*$/.exec(line) ?? [];
      if (name === app) return Number(uid);
    }
    return null;
  }

  /** Whether what goes into its apps goes through a server. */
  hasServer(id: string): boolean {
    return this.#devices.find((d) => d.id === id)?.frida.state === 'server';
  }

  /**
   * Whether adb has just stopped seeing a device, even if it is back, or does in the next `ms`. Not
   * when it is adb that does not answer: of the device nothing is known.
   */
  async leaves(id: string, ms = LEAVE_MS): Promise<boolean> {
    const since = performance.now() - ms;
    const here = () => this.#devices.find((d) => d.id === id);
    const gone = () =>
      this.#adb.state === 'ready' && (here()?.link !== 'ready' || (this.#left.get(id) ?? -Infinity) >= since);
    if (gone()) return true;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const stop = this.onState(() => {
      if (gone()) resolve(undefined);
    });
    try {
      return await settlesWithin(promise, ms);
    } finally {
      stop();
    }
  }

  /** What the panel says has changed, and not because of it. */
  tell(): void {
    this.#changed();
  }

  #watchPhones(): void {
    const tool = this.#deps.adb();
    this.#tool = tool;
    this.#devices = [];
    this.#looks.clear();
    this.#adb = { state: tool.there ? 'starting' : 'missing' };
    this.#changed();
    if (!tool.there) return;
    const watch = tool.watch(
      (phones) => {
        this.#adb = { state: 'ready' };
        this.#phones(phones);
      },
      (message) => {
        if (this.#watch !== watch) return;
        this.#watch = undefined;
        this.#adb = { state: 'failed', message };
        this.#devices = [];
        this.#looks.clear();
        this.#changed();
      },
    );
    this.#watch = watch;
  }

  /** Only those that are new, or that can be used now, are asked. */
  #phones(phones: readonly Phone[]): void {
    const before = new Map(this.#devices.map((d) => [d.id, d]));
    const fresh: string[] = [];
    this.#devices = phones.map(({ id, link }) => {
      const known = before.get(id);
      if (known?.link === link) return known;
      this.#looks.delete(id);
      if (link === 'ready') fresh.push(id);
      return { id, link, name: '', android: '', arch: '', frida: { state: 'unknown' } };
    });
    const now = new Set(phones.map((p) => p.id));
    for (const { id, link } of before.values()) {
      const left = link === 'ready' && phones.find((p) => p.id === id)?.link !== 'ready';
      if (left) this.#left.set(id, performance.now());
    }
    for (const id of [...this.#looks.keys()]) if (!now.has(id)) this.#looks.delete(id);
    for (const id of fresh) void this.#look(id);
    this.#changed();
  }

  #lookAtAll(): void {
    for (const { id, link } of this.#devices) if (link === 'ready') void this.#look(id);
    this.#changed();
  }

  async #look(id: string): Promise<void> {
    const tool = this.#tool;
    if (!tool) return;
    const look = Symbol(id);
    this.#looks.set(id, look);
    const put = (change: Partial<PanelDevice>): boolean => {
      if (this.#looks.get(id) !== look) return false;
      this.#devices = this.#devices.map((d) => (d.id === id ? { ...d, ...change } : d));
      return true;
    };
    const about = await describe(tool, id);
    if (!put(about)) return;
    this.#changed();
    // Without Frida on this computer nobody can ask: it is what the panel says first.
    const ready = this.#deps.bridge.status.state === 'ready';
    const frida: FridaOnDevice = ready ? await this.#fridaOn(tool, id, about.arch) : { state: 'unknown' };
    if (!put({ frida })) return;
    this.#looks.delete(id);
    this.#changed();
  }

  async #fridaOn(tool: AdbTool, id: string, arch: string): Promise<FridaOnDevice> {
    try {
      const { access } = await this.#deps.bridge.device(id);
      if (access === 'full') return { state: 'server', version: await serverVersion(tool, id) };
      const apps = await this.#deps.bridge.apps(id);
      if (apps.some((app) => app.id === GADGET && app.pid > 0)) return { state: 'gadget' };
      return { state: 'none', target: await this.#target(tool, id, arch) };
    } catch (e) {
      if (e instanceof FridaError && e.code === 'protocol') {
        return { state: 'other-version', version: await serverVersion(tool, id) };
      }
      return { state: 'failed', message: short(messageOf(e), 500) };
    }
  }

  /** The open APK's app in that device. Android itself says whether it can be debugged. */
  async #target(tool: AdbTool, id: string, arch: string): Promise<FridaTarget | null> {
    const name = await this.#deps.packageName().catch(() => null);
    if (name === null || !isPackage(name)) return null;
    const { ok, out } = await tool.shell(id, `run-as ${name} true`);
    // An old adb always says that it went well: what it writes, too, has to be nothing.
    return {
      id: name,
      installed: !out.includes('unknown package'),
      debuggable: ok && out.trim() === '',
      ...this.#deps.gadget(arch),
    };
  }

  #changed(): void {
    if (!this.#open) return;
    const { state } = this;
    for (const listener of this.#listeners) listener(state);
  }
}

/** Which apps of a device can be attached to; null if none can. */
function canJoin(frida: FridaOnDevice | undefined): ((app: string) => boolean) | null {
  if (frida?.state === 'server') return () => true;
  if (frida?.state === 'gadget') return (app) => app === GADGET;
  if (frida?.state !== 'none' || !frida.target) return null;
  const { id, installed, debuggable, hasGadget } = frida.target;
  return installed && debuggable && hasGadget ? (app) => app === id : null;
}

/** What a device says goes on screen: one line, of a length, with nothing hidden in it. */
const short = (text: string, max = 80): string => printable(text.trim()).slice(0, max);

const PROPERTIES = [
  'ro.product.manufacturer',
  'ro.product.model',
  'ro.build.version.release',
  'ro.product.cpu.abi',
];

async function describe(
  tool: AdbTool,
  id: string,
): Promise<Pick<PanelDevice, 'name' | 'android' | 'arch'>> {
  const { ok, out } = await tool.shell(id, PROPERTIES.map((p) => `getprop ${p}`).join('; '));
  const [maker = '', model = '', android = '', arch = ''] = ok
    ? out.split('\n').map((line) => short(line))
    : [];
  const whole = model.toLowerCase().startsWith(maker.toLowerCase()) ? model : `${maker} ${model}`;
  return { name: id.startsWith('emulator-') ? 'Android emulator' : whole.trim(), android, arch };
}

interface Running {
  readonly name: string;
  readonly pid: number;
  /** Of Linux: each app has its own, for each user of the device. */
  readonly uid: number;
}

/** What runs in a device, as Android calls it; nothing if it does not say. */
async function processesIn(tool: AdbTool, id: string): Promise<Running[]> {
  const { out } = await tool.shell(id, 'ps -A -o UID,PID,NAME');
  return out.split('\n').flatMap((line) => {
    const [, uid, pid, name] = /^\s*(\d{1,10})\s+(\d{1,9})\s+(\S{1,255})\s*$/.exec(line) ?? [];
    return uid !== undefined && pid !== undefined && name !== undefined
      ? [{ name, pid: Number(pid), uid: Number(uid) }]
      : [];
  });
}

/** Frida does not say it: the program that runs is asked. Null if it is not found by its name. */
async function serverVersion(tool: AdbTool, id: string): Promise<string | null> {
  const { out } = await tool.shell(id, 'ps -A -o ARGS');
  const programs = out.split('\n').map((line) => line.trim().split(/\s/)[0] ?? '');
  const names = programs.flatMap((name) => (name.length < 300 ? (SERVER.exec(name)?.[1] ?? []) : []));
  const [program] = names;
  if (program === undefined) return null;
  const { ok, out: version } = await tool.shell(id, `${SERVER_FOLDER}${program} --version`);
  return ok ? versionIn(version) : null;
}

