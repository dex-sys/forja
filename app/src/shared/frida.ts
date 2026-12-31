// Frida as the main process sees it (ADR-0008). The bridge itself is app/bridge/forja-frida.py.

/** Oldest Frida that works: 17 changed what a script finds, and how devices answer. */
export const MIN_FRIDA = 17;

export interface FridaInfo {
  readonly frida: string;
  readonly python: string;
  /** `Java` is there for the scripts: it comes with frida-tools. */
  readonly java: boolean;
}

export type FridaStatus =
  | { readonly state: 'stopped' }
  | { readonly state: 'starting' }
  | { readonly state: 'ready'; readonly info: FridaInfo }
  /** Not in this computer, older than `MIN_FRIDA`, or there and not working. */
  | {
      readonly state: 'unavailable';
      readonly reason: 'missing' | 'old' | 'broken';
      readonly message: string;
    }
  | {
      readonly state: 'crashed';
      readonly exitCode: number | null;
      readonly signal: string | null;
      readonly stderrTail: readonly string[];
    };

export interface FridaDevice {
  readonly id: string;
  readonly name: string;
}

export interface FridaDeviceInfo {
  /** `full` with a server; `jailed` without one: only apps with the gadget, or debuggable. */
  readonly access: 'full' | 'jailed';
  readonly arch: string;
  readonly system: string;
  readonly version: string;
  readonly apiLevel: number | null;
}

export interface FridaApp {
  readonly id: string;
  readonly name: string;
  /** 0 when it is not running. */
  readonly pid: number;
  /** It is not the app but another process of it (`com.a:sync`): whose. */
  readonly of?: string;
}

export interface FridaProcess {
  readonly pid: number;
  readonly name: string;
}

export const LOG_LEVELS = ['debug', 'info', 'warning', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

interface FromScript {
  readonly session: number;
  readonly script: number;
  /** It was longer than what is kept. */
  readonly cut: boolean;
}

/** What a script says. All of it is hostile text (RNF-18). */
export type FridaMessage =
  | (FromScript & { readonly kind: 'log'; readonly level: LogLevel; readonly text: string })
  | (FromScript & {
      readonly kind: 'send';
      /** What it sent, as JSON; empty if it sent nothing that can be read. */
      readonly json: string;
      /** The start of its binary part, in base64, and how many bytes it had. */
      readonly data: string | null;
      readonly dataSize: number;
    })
  | (FromScript & {
      readonly kind: 'error';
      readonly text: string;
      readonly stack: string;
      /** In the script as the user wrote it; null when it is not in it. */
      readonly line: number | null;
      readonly column: number | null;
    });

export type FridaEvent =
  | { readonly kind: 'message'; readonly message: FridaMessage }
  /** Messages lost here because they came too fast. */
  | { readonly kind: 'dropped'; readonly count: number }
  | {
      readonly kind: 'detached';
      readonly session: number;
      /** Frida's own: `process-terminated`, `device-lost`… */
      readonly reason: string;
      readonly crash: string | null;
    }
  /** What a session waits for may have begun, and is held until `catch` says whether it is it. */
  | { readonly kind: 'began'; readonly session: number; readonly pid: number }
  /** A script that did not answer was cut short, to put a new version in its place. */
  | { readonly kind: 'interrupted'; readonly session: number; readonly script: number }
  /** One that was taken out to change another, and did not come back. */
  | { readonly kind: 'lost'; readonly session: number; readonly script: number; readonly why: string };

export const FridaChannels = {
  state: 'frida:state',
  open: 'frida:open',
  close: 'frida:close',
  check: 'frida:check',
  server: 'frida:server',
  stateChanged: 'frida:state-changed',
  apps: 'frida:apps',
  live: 'frida:live',
  attach: 'frida:attach',
  detach: 'frida:detach',
  load: 'frida:load',
  unload: 'frida:unload',
  liveChanged: 'frida:live-changed',
  output: 'frida:output',
  outputReady: 'frida:output-ready',
  clear: 'frida:clear',
  save: 'frida:save',
  showSaved: 'frida:show-saved',
  talk: 'frida:talk',
  giveUp: 'frida:give-up',
  functions: 'frida:functions',
  names: 'frida:names',
  patchState: 'frida:patch-state',
  patchChanged: 'frida:patch-changed',
  patchLook: 'frida:patch-look',
  patchAct: 'frida:patch-act',
  installState: 'frida:install-state',
  installChanged: 'frida:install-changed',
  installAct: 'frida:install-act',
} as const;

/** What Frida's gadget calls itself among the apps. */
export const GADGET = 're.frida.Gadget';

/** The open APK's app, where there is nothing of Frida running. */
export interface FridaTarget {
  readonly id: string;
  readonly installed: boolean;
  /** Frida can go into it without root and without a patch, given the gadget's file. */
  readonly debuggable: boolean;
  /** Where Frida looks for that file on this computer, and whether the right one is there. */
  readonly gadgetFile: string;
  readonly hasGadget: boolean;
}

/** What there is of Frida on a device (the states of ADR-0008). */
export type FridaOnDevice =
  | { readonly state: 'unknown' }
  /** `version`: null when it cannot be told. */
  | { readonly state: 'server'; readonly version: string | null }
  | { readonly state: 'other-version'; readonly version: string | null }
  /** A patched app is open, with Frida inside. */
  | { readonly state: 'gadget' }
  | { readonly state: 'none'; readonly target: FridaTarget | null }
  | { readonly state: 'failed'; readonly message: string };

export interface PanelDevice {
  /** Its serial for adb, which is also its id for Frida. */
  readonly id: string;
  readonly link: 'ready' | 'unauthorized' | 'forbidden' | 'offline';
  /** What the device says of itself; empty until it does. */
  readonly name: string;
  readonly android: string;
  readonly arch: string;
  readonly frida: FridaOnDevice;
}

/** Why there is no server of ours in a device (S5-07). */
export type ServerProblem =
  | 'gone'
  | 'no-root'
  | 'denied'
  | 'file'
  | 'not-server'
  | 'not-gadget'
  | 'other-arch'
  | 'other-version'
  | 'changed'
  | 'copy'
  | 'port'
  | 'start'
  | 'ended'
  | 'network'
  | 'not-published'
  | 'no-sum'
  | 'bad-sum';

export type ServerStep = 'download' | 'file' | 'root' | 'copy' | 'start' | 'stop';

/** The server that Forja starts, and stops. */
export type OwnServer =
  | { readonly state: 'off' }
  /** `done` and `total`, in bytes, of a download; 0 when it is not known. */
  | { readonly state: 'busy'; readonly step: ServerStep; readonly done: number; readonly total: number }
  | { readonly state: 'on'; readonly version: string }
  | { readonly state: 'failed'; readonly why: ServerProblem; readonly detail: string };

export interface DeviceServer {
  readonly id: string;
  /** The one Forja has for it. `version`: null until it has been run. */
  readonly file: { readonly version: string | null } | null;
  /** What it would download; null if Frida makes none for it. */
  readonly offer: { readonly version: string; readonly arch: string; readonly megabytes: number } | null;
  readonly own: OwnServer;
}

export type ServerAction = 'start' | 'stop' | 'download' | 'choose';
export const SERVER_ACTIONS: readonly ServerAction[] = ['start', 'stop', 'download', 'choose'];

/** Why an APK cannot be patched, or was not (S5-08). */
export type PatchProblem =
  | ServerProblem
  | 'no-apk'
  | 'unreadable'
  | 'split'
  | 'no-launcher'
  | 'processors'
  | 'apktool'
  | 'objection'
  | 'not-patched'
  | 'processes-stay'
  | 'signature'
  | 'original';

export type PatchStep = 'download' | 'file' | 'copy' | 'unpack' | 'build' | 'sign' | 'check';

/** A processor that the patched app can be for, and the gadget there is for it. */
export interface PatchChoice {
  readonly abi: string;
  /** `version`: null if it is not known. */
  readonly gadget: { readonly version: string | null; readonly from: 'forja' | 'objection' } | null;
  readonly offer: { readonly version: string; readonly megabytes: number } | null;
}

/** What is known of the open APK before it is patched. */
export interface PatchPlan {
  readonly name: string;
  /** Programs that this computer does not have. */
  readonly missing: readonly string[];
  readonly problem: { readonly why: PatchProblem; readonly detail: string } | null;
  /** It asks for the network already: if not, it will. */
  readonly internet: boolean;
  /** Something of it runs in another process, where the gadget is not. */
  readonly processes: boolean;
  readonly choices: readonly PatchChoice[];
  /** The best for the device on screen. */
  readonly suggested: string | null;
}

export type PatchWork =
  | { readonly state: 'off' }
  | {
      readonly state: 'busy';
      readonly step: PatchStep;
      /** Bytes of a download. */
      readonly done: number;
      readonly total: number;
      /** How far all of it is, from 0 to 1; null when nothing tells. */
      readonly whole: number | null;
      /** When it began. */
      readonly since: number;
    }
  | { readonly state: 'done'; readonly file: string }
  | { readonly state: 'failed'; readonly why: PatchProblem; readonly detail: string; readonly log: string };

export interface PatchState {
  /** Null while it is looked at. */
  readonly plan: PatchPlan | null;
  readonly work: PatchWork;
}

export type PatchAction =
  | { readonly do: 'download'; readonly abi: string }
  | { readonly do: 'choose'; readonly abi: string }
  /**
   * `wait`: the app waits for somebody to attach. `certificates`: it trusts those of the user.
   * `together`: what its Manifest puts in other processes goes in the main one.
   */
  | { readonly do: 'start'; readonly abi: string; readonly wait: boolean; readonly certificates: boolean; readonly together: boolean }
  | { readonly do: 'cancel' }
  | { readonly do: 'show' };

/** Why an APK is not in the device, or not open there (S5-09). */
export type InstallProblem =
  | 'aapt'
  | 'file'
  | 'unreadable'
  | 'split'
  | 'gone'
  | 'signature'
  | 'older'
  | 'space'
  | 'blocked'
  | 'system'
  | 'processors'
  | 'clash'
  | 'refused'
  | 'slow'
  | 'unsure'
  | 'kept'
  | 'cancelled'
  | 'not-ready'
  | 'no-screen'
  | 'not-opened'
  | 'other-gadget'
  | 'closed'
  | 'no-frida';

export type InstallStep = 'uninstall' | 'install' | 'open';

/** What is going to be installed. All but `id` is hostile text (RNF-18). */
export interface InstallApk {
  readonly file: string;
  readonly id: string;
  readonly name: string;
  readonly version: string;
}

/** `device`: its id. */
export type InstallWork =
  | { readonly state: 'off' }
  | { readonly state: 'busy'; readonly device: string; readonly step: InstallStep }
  | { readonly state: 'installed'; readonly device: string }
  /** Frida can go into it: what to attach to, and how. */
  | { readonly state: 'open'; readonly device: string; readonly app: string; readonly how: AttachHow }
  | {
      readonly state: 'failed';
      readonly device: string;
      readonly why: InstallProblem;
      /** What Android says. */
      readonly detail: string;
      /** Without the one that is there, it would go in. */
      readonly replace: boolean;
      /** The one that was there is not any more. */
      readonly removed: boolean;
      /** It is there, and could not be opened. */
      readonly installed: boolean;
    };

export interface InstallState {
  readonly looking: boolean;
  readonly apk: InstallApk | null;
  readonly problem: { readonly why: InstallProblem; readonly detail: string } | null;
  readonly work: InstallWork;
}

export type InstallAction =
  /** At the APK that was patched, if there is one. */
  | { readonly do: 'look' | 'choose' | 'cancel' | 'close' }
  /** `replace`: uninstalls the one that is there, with its data. */
  | { readonly do: 'install' | 'replace' | 'open'; readonly device: string };

export type AdbState =
  | { readonly state: 'starting' | 'ready' | 'missing' }
  | { readonly state: 'failed'; readonly message: string };

export interface FridaPanelState {
  readonly computer: FridaStatus;
  readonly adb: AdbState;
  readonly devices: readonly PanelDevice[];
  /** Of the devices that are ready. */
  readonly servers: readonly DeviceServer[];
  /** Looking at the devices now: what is shown may change. */
  readonly checking: boolean;
}

/** `own`: the package of the open APK. */
export interface FridaApps {
  readonly apps: readonly FridaApp[];
  readonly own: string | null;
}

/** `any`: the app that is running, or else opened. */
export type AttachHow = 'attach' | 'open' | 'any';
export const ATTACH_HOWS: readonly AttachHow[] = ['attach', 'open', 'any'];

/** Why a session ended without being asked to. */
export type EndReason = 'closed' | 'crashed' | 'unplugged' | 'server' | 'replaced' | 'frida' | 'flooded' | 'unknown';

interface OfApp {
  /** Its id for adb and Frida. */
  readonly device: string;
  readonly app: string;
}

/** The live session (S5-06): one at a time. */
export type LiveState =
  | { readonly state: 'none' }
  /** `waiting`: for a process that has not begun. It is the user who opens what runs in it. */
  | (OfApp & { readonly state: 'joining'; readonly waiting?: boolean })
  | (OfApp & { readonly state: 'attached'; readonly pid: number })
  | (OfApp & { readonly state: 'ended'; readonly why: EndReason })
  | (OfApp & { readonly state: 'failed'; readonly message: string });

/** A script in the app. `stamp`: of its file when it was read to load it. */
export interface LoadedScript {
  readonly id: string;
  readonly stamp: { readonly mtimeMs: number; readonly size: number };
  /** Going in, or out. */
  readonly busy: boolean;
}

export interface FridaLive {
  readonly session: LiveState;
  readonly loaded: readonly LoadedScript[];
}

/** What is asked from the terminal (S5-10). `script`: its id; null: the terminal's own place. */
export type Talk =
  | { readonly kind: 'run'; readonly script: string | null; readonly source: string }
  /** `args`: as they are written between the brackets, in JSON. */
  | { readonly kind: 'call'; readonly script: string; readonly name: string; readonly args: string }
  /** `message`: JSON, for its `recv()`. */
  | { readonly kind: 'post'; readonly script: string | null; readonly message: string };

/** `refused`: why nothing was asked, to be put right where it was written. */
export type TalkAnswer = { readonly refused: string } | null;

/** How long what is written may be. */
export const MAX_TALK = 200_000;

/** What a script lets call: its `rpc.exports`, now. */
export interface ScriptFunctions {
  readonly script: string;
  /** Null: it is going in, or it does not answer. */
  readonly names: readonly string[] | null;
}

/** What the app answers; `error`: what it says went wrong. */
export interface FridaAnswer {
  readonly kind: string;
  /** Hostile (RNF-18). */
  readonly text: string;
  readonly cut: boolean;
}

/** `note`: Forja says it, not a script. `input` and `value`: of the terminal, asked and answered. */
export type ConsoleLevel = LogLevel | 'note' | 'input' | 'value';

export interface ConsoleLine {
  /** When Forja had it, in ms. */
  readonly at: number;
  readonly level: ConsoleLevel;
  /** Whose it is, with the name it had when it was loaded. */
  readonly script: { readonly id: string; readonly file: string } | null;
  /** Hostile (RNF-18). */
  readonly text: string;
  /** How much of the text is left out here; it is whole in what is saved. */
  readonly more: number;
  /** In the script; null when it is not known. */
  readonly line: number | null;
  readonly column: number | null;
}

/** How many lines of console are kept (ADR-0008); the oldest go first. */
export const MAX_CONSOLE_LINES = 100_000;

export interface ConsoleBatch {
  readonly lines: readonly ConsoleLine[];
  /** Lines that went before the window took them. */
  readonly lost: number;
  /** There are more to ask for already. */
  readonly more: boolean;
}

/** Null: the user did not choose where. */
export type SavedOutput = { readonly file: string } | { readonly failed: string } | null;
