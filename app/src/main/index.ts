import { arch, homedir, release, totalmem, type } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  session,
  shell,
  type MessageBoxOptions,
} from 'electron';
import { AboutChannels, type AboutInfo } from '@shared/about';
import { IpcChannels } from '@shared/engine-status';
import { ProjectChannels } from '@shared/project';
import { PROJECT_SUFFIX } from '@shared/project-file';
import {
  formatProtocolVersion,
  Methods,
  PROTOCOL_VERSION,
  type ApkSummaryResult,
  type ProjectSummary,
} from '@shared/protocol';
import { CodeChannels } from '@shared/code';
import { CallsChannels } from '@shared/calls';
import { TableChannels } from '@shared/table';
import { PictureChannels, type PictureChosen } from '@shared/picture';
import { FlowChannels } from '@shared/flow';
import { FridaChannels, type InstallAction, type PatchAction, type SavedOutput } from '@shared/frida';
import { NoteChannels } from '@shared/notes';
import { TraceChannels, type TraceExportAnswer } from '@shared/trace';
import { sameJadx, SettingsChannels, type SettingsView } from '@shared/settings';
import { TreeChannels } from '@shared/tree';
import { WindowChannels, type ZoomCommand } from '@shared/window';
import { Licences, parseLicenceArgs } from './about';
import { APP_ENTRY } from './app-files';
import { registerAppScheme, serveApp } from './app-protocol';
import { EngineProcess, newTempDir } from './engine/engine-process';
import { automaticMb, engineCommand, heapMb, memoryChoices } from './engine/locate';
import { Adb, findAdb } from './frida/adb';
import { FridaBridge } from './frida/frida-bridge';
import { FridaPanel } from './frida/frida-panel';
import { FridaServers } from './frida/frida-servers';
import { ApkInstaller } from './frida/apk-installer';
import { ApkPatcher } from './frida/apk-patcher';
import { findPatchTools } from './frida/patch-tools';
import { ServerFiles } from './frida/server-file';
import { gadgetFile } from './frida/gadget-file';
import { LiveSession } from './frida/live-session';
import {
  parseAttachArgs,
  parseDeviceArgs,
  parseScriptIdArgs,
  parseNamesArgs,
  parseInstallArgs,
  parsePatchArgs,
  parsePatchLookArgs,
  parseServerArgs,
  parseTalkArgs,
} from './frida/args';
import { fridaCommand } from './frida/locate';
import { noArgs } from './ipc-guards';
import { parseSettingsArgs, SettingsFile } from './settings';
import { fileFromArgv } from './project/cli';
import { checkOpenable, OPENABLE_EXTENSIONS, parseOpenArgs } from './project/open-file';
import { ProjectController } from './project/project-controller';
import { shownPath } from './project/jadx-import';
import { ProjectFiles } from './project/project-files';
import {
  parseCollectedArgs,
  parseMarksArgs,
  parseWorkArgs,
  ProjectWork,
  type WorkDialogs,
  parseEnableArgs,
  parseScriptArgs,
  parseScriptsArgs,
  parseScriptTextArgs,
  parseWriteScriptArgs,
} from './project/project-work';
import { displayFolder, RecentFiles, type RecentEntry } from './project/recents';
import { writeAtomic, writeReason } from './project/atomic-write';
import { SearchedCode, searchedFolder } from './project/searched-code';
import { characterNames, parseCharactersArgs } from './project/characters-service';
import { CodeService } from './project/code-service';
import {
  parseSearchNamesArgs,
  parseSearchStartArgs,
  parseSearchTextArgs,
  SearchService,
} from './project/search-service';
import { parseSymbolArgs, SymbolsService } from './project/symbols-service';
import {
  parseTraceArgs,
  parseTraceExpandArgs,
  parseTracePlaceArgs,
  parseTraceStartArgs,
  TraceService,
} from './project/trace-service';
import {
  CallsService,
  parseAroundArgs,
  parseCallsArgs,
  parseCallsCancelArgs,
} from './project/calls-service';
import {
  parseStringsArgs,
  parseHermesArgs,
  parseStringsCancelArgs,
  StringsService,
} from './project/strings-service';
import { ApprovedScripts } from './project/approved-scripts';
import { ScriptWatch } from './project/script-watch';
import { ScriptChannels } from '@shared/scripts';
import {
  NotesService,
  parseAnchorArgs,
  parseDescribeArgs,
  parseNotesCancelArgs,
  parsePlacesArgs,
} from './project/notes-service';
import { parseCancelRenameArgs, parseRenameArgs } from './project/rename-service';
import { parsePictureArgs, parsePictureNameArgs, PictureExport } from './project/picture-export';
import { FlowService, parseFlowArgs, parseFlowCancelArgs } from './project/flow-service';
import { exportTrace, parseTraceExportArgs } from './project/trace-export';
import { parseUsagesArgs, parseUsagesInArgs, UsagesService } from './project/usages-service';
import { parseFilterArgs, parseNodeIdArgs, TreeService } from './project/tree-service';
import { NO_SANDBOX_MESSAGE, NO_SANDBOX_TITLE, refusesToRun } from './sandbox';
import { cutNetwork, handleFromApp, hardenSession, lockDownWebContents } from './security';
import { nextZoomFactor, parseZoomArgs, windowState, zoomCommand } from './zoom';

// --color-bg-app: avoids a white flash before the renderer paints.
const BG_APP = '#16191D';

const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
/** The app's document: the dev server while developing, else the build on forja://app/. */
const appUrl = devUrl ?? APP_ENTRY;
// `npm run specimen`: the design system specimen page instead of the app (development only).
const startUrl = devUrl && process.env.FORJA_SPECIMEN === '1' ? `${devUrl}#specimen` : appUrl;

// Without Chromium's sandbox, no window and no engine (RNF-17, see sandbox.ts). The message goes
// to stderr and, with a screen to show it on, to a dialog.
const refused = refusesToRun((name) => app.commandLine.hasSwitch(name));
if (refused) {
  console.error(`${NO_SANDBOX_TITLE}\n\n${NO_SANDBOX_MESSAGE}`);
  if (app.commandLine.getSwitchValue('ozone-platform') === 'headless') app.exit(1);
  else
    void app.whenReady().then(() => {
      dialog.showErrorBox(NO_SANDBOX_TITLE, NO_SANDBOX_MESSAGE);
      app.exit(1);
    });
}

// One window and one engine: `forja app.apk` while Forja runs opens the file in that window.
// The specimen page is exempt, so it can run beside the app while developing.
const launchFile = fileFromArgv(process.argv, app.isPackaged, process.cwd());
const primary =
  !refused &&
  (process.env.FORJA_SPECIMEN === '1' || app.requestSingleInstanceLock({ file: launchFile }));
if (!primary && !refused) app.exit(0);

registerAppScheme();
cutNetwork(devUrl);
lockDownWebContents(appUrl);

// Read before the engine starts, which takes its memory from here (S3-07).
const settings = new SettingsFile(app.getPath('userData'));
const chosenHeapMb = () => heapMb(settings.current.memoryGb, totalmem());
/** What the engine was last started with: the setting may have changed since. */
let startedHeapMb: number | null = null;

const engine = new EngineProcess(
  () => {
    startedHeapMb = chosenHeapMb();
    return engineCommand({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      env: process.env,
      heapMb: startedHeapMb,
      newTempDir,
    });
  },
  {
    client: { name: 'forja', version: app.getVersion() },
    onLog: (line) => {
      console.error(`[engine] ${line}`);
    },
  },
);

const engineRuns = () => engine.status.state === 'ready' || engine.status.state === 'starting';

const engineOutdated = () => engineRuns() && startedHeapMb !== chosenHeapMb();

// The code searched, kept by the engine for the next session (S3-08).
const searched = new SearchedCode(searchedFolder(process.env, homedir()));
const searchedShown = displayFolder(join(searched.folder, 'any'), homedir());
/** Why the last clearing did not delete everything. */
let clearProblem: string | null = null;
async function clearSearched(): Promise<void> {
  try {
    await searched.clear();
    clearProblem = null;
  } catch (e) {
    clearProblem = writeReason(e);
  }
}

const recents = new RecentFiles(app.getPath('userData'), homedir());
const remember = (entry: RecentEntry) => {
  void recents.add(entry).then(() => {
    broadcast(ProjectChannels.recentsChanged);
  });
};
const project = new ProjectController({
  engine,
  checkFile: checkOpenable,
  remember,
  heapMb: () => startedHeapMb,
  engineOutdated,
  jadxOptions: () => settings.current.jadx,
  cacheDir: () => (settings.current.keepSearched ? searched.folder : undefined),
});
const tree = new TreeService({ engine: project.projectEngine, state: () => project.state });
const code = new CodeService({
  engine: project.projectEngine,
  state: () => project.state,
  onProgress: (progress) => {
    broadcast(CodeChannels.classProgress, progress);
  },
});
const usages = new UsagesService({ engine: project.projectEngine, state: () => project.state });
const symbols = new SymbolsService({ engine: project.projectEngine, state: () => project.state });
const search = new SearchService({ engine: project.projectEngine, state: () => project.state });
const trace = new TraceService({ engine: project.projectEngine, state: () => project.state });
const flow = new FlowService({ engine: project.projectEngine, state: () => project.state });
const calls = new CallsService({ engine: project.projectEngine, state: () => project.state });
const table = new StringsService({ engine: project.projectEngine, state: () => project.state });
const notes = new NotesService({ engine: project.projectEngine, state: () => project.state });

// Frida and adb (S5-03): nothing of them runs until the panel is open (RNF-16).
const fridaBridge = new FridaBridge(
  () =>
    fridaCommand({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      home: homedir(),
      env: process.env,
    }),
  {
    onLog: (line) => {
      console.error(`[frida] ${line}`);
    },
  },
);
// The server it starts in a device with root (S5-07), and the files it does it with.
const serverFiles = new ServerFiles({
  folder: join(app.getPath('userData'), 'frida-server'),
  unpack: (from, to) => fridaBridge.unpack(from, to),
});
const servers: FridaServers = new FridaServers({
  adb: () => new Adb(findAdb(process.env, homedir())),
  files: serverFiles,
  version: () => (fridaBridge.status.state === 'ready' ? fridaBridge.status.info.frida : null),
  reaches: (device) =>
    fridaBridge.device(device).then(
      ({ access }) => access === 'full',
      () => false,
    ),
  look: (device) => frida.look(device),
});
servers.onChange(() => {
  frida.tell();
});

async function chooseServer(device: string, arch: string): Promise<void> {
  if (!mainWindow || dialogOpen) return;
  dialogOpen = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: `Choose frida-server for ${arch}`,
      properties: ['openFile'],
    });
    const [path] = filePaths;
    if (!canceled && path) void servers.take(device, arch, path);
  } finally {
    dialogOpen = false;
  }
}

// Frida's gadget, put in a copy of the open APK (S5-08).
const patcher = new ApkPatcher({
  apk: () => (project.state.kind === 'open' ? project.state.path : null),
  files: new ServerFiles({
    part: 'gadget',
    folder: join(app.getPath('userData'), 'frida-gadget'),
    unpack: (from, to) => fridaBridge.unpack(from, to),
  }),
  folder: join(app.getPath('userData'), 'patch'),
  env: process.env,
  home: homedir(),
  version: () => (fridaBridge.status.state === 'ready' ? fridaBridge.status.info.frida : null),
});
patcher.onChange(() => {
  broadcast(FridaChannels.patchChanged, patcher.state);
});

async function patchAct(action: PatchAction): Promise<void> {
  if (action.do === 'cancel') return patcher.cancel();
  const { work, plan } = patcher.state;
  if (action.do === 'show') {
    if (work.state === 'done') shell.showItemInFolder(work.file);
    return;
  }
  if (action.do === 'download') return void patcher.download(action.abi);
  if (!mainWindow || dialogOpen || project.state.kind !== 'open') return;
  const { path } = project.state;
  dialogOpen = true;
  try {
    if (action.do === 'choose') {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: `Choose Frida’s gadget for ${action.abi}`,
        properties: ['openFile'],
      });
      if (!canceled && filePaths[0]) void patcher.take(action.abi, filePaths[0]);
      return;
    }
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save the patched APK as',
      defaultPath: join(dirname(path), `${(plan?.name ?? 'app').replace(/\.apk$/i, '')}-frida.apk`),
      filters: [{ name: 'Android apps (.apk)', extensions: ['apk'] }],
    });
    if (!canceled && filePath) void patcher.start(action, filePath);
  } finally {
    dialogOpen = false;
  }
}

// The patched APK, or another, in a device (S5-09).
const installer: ApkInstaller = new ApkInstaller({
  adb: () => new Adb(findAdb(process.env, homedir())),
  aapt: () => findPatchTools(process.env, homedir()).tools.aapt,
  folder: join(app.getPath('userData'), 'install'),
  env: process.env,
  look: async (device) => {
    await frida.look(device);
    return frida.state.devices.find((d) => d.id === device && d.link === 'ready');
  },
});
installer.onChange(() => {
  broadcast(FridaChannels.installChanged, installer.state);
});

/** What is deleted cannot be got back: it is asked here too, where the page cannot answer for the user. */
async function replaceApp(device: string): Promise<void> {
  const { apk } = installer.state;
  if (!apk || !installer.canReplace(device) || dialogOpen) return;
  dialogOpen = true;
  try {
    const name = frida.state.devices.find((d) => d.id === device)?.name ?? '';
    const answer = await ask(1, {
      message: `Uninstall ${apk.id} and delete its data?`,
      detail: `From ${name === '' ? device : `${shownPath(name, 100)} (${device})`}. This cannot be undone.`,
      buttons: ['Uninstall and delete its data', 'Do not uninstall'],
    });
    // Another APK may have been chosen meanwhile.
    if (answer === 0 && installer.state.apk === apk) void installer.replace(device);
  } finally {
    dialogOpen = false;
  }
}

async function installAct(action: InstallAction): Promise<void> {
  if (action.do === 'look') return installer.look(patcher.made);
  if (action.do === 'cancel') return installer.cancel();
  if (action.do === 'close') return installer.close();
  if (action.do === 'install') return void installer.install(action.device);
  if (action.do === 'replace') return replaceApp(action.device);
  if (action.do === 'open') return void installer.open(action.device);
  if (!mainWindow || dialogOpen) return;
  dialogOpen = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose the APK to install',
      properties: ['openFile'],
      filters: [{ name: 'Android apps (.apk)', extensions: ['apk'] }],
    });
    if (!canceled && filePaths[0]) void installer.look(filePaths[0]);
  } finally {
    dialogOpen = false;
  }
}

const frida = new FridaPanel({
  server: (device) => servers.of(device),
  bridge: fridaBridge,
  adb: () => new Adb(findAdb(process.env, homedir())),
  packageName: async () => {
    const summary = await project.projectEngine.request<ApkSummaryResult>(Methods.apkSummary);
    return summary.packageName ?? null;
  },
  processes: async () => {
    const summary = await project.projectEngine.request<ApkSummaryResult>(Methods.apkSummary);
    return { main: summary.mainProcess ?? null, others: summary.processes.map((p) => p.name) };
  },
  gadget: (arch) => gadgetFile(arch, process.env, homedir()),
});

// The licence texts of "About" (S3-10): where they are packaged, or in a build from source.
const electronDir = app.isPackaged
  ? dirname(app.getPath('exe'))
  : join(app.getAppPath(), 'node_modules', 'electron', 'dist');
const licences = new Licences(
  {
    licenses: app.isPackaged
      ? join(process.resourcesPath, 'licenses')
      : join(app.getAppPath(), 'build', 'licenses'),
    jreLegal: app.isPackaged
      ? join(process.resourcesPath, 'engine', 'jre', 'legal')
      : join(app.getAppPath(), '..', 'engine', 'server', 'build', 'jre', 'legal'),
    electron: electronDir,
    electronLicence: app.isPackaged ? 'LICENSE.electron.txt' : 'LICENSE',
  },
  { electron: process.versions.electron, chromium: process.versions.chrome },
);

async function aboutInfo(): Promise<AboutInfo> {
  const running = engine.status.state === 'ready' ? engine.status.engine : null;
  const open = project.state.kind === 'open' ? project.state.project.jadxVersion : null;
  return {
    forja: app.getVersion(),
    engine: running?.version ?? null,
    jadx: open ?? (await licences.engineVersion('jadx-core')),
    // Without the build suffix, as the status bar says it.
    java: running?.javaVersion.split('+')[0] ?? null,
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    system: `${type()} ${release()} ${arch()}`,
  };
}

/** The open APK, if opening it again now would change it. A stopped engine restarts with the memory of now. */
function openWithOthers(): string | null {
  const { state } = project;
  if (state.kind !== 'open') return null;
  const same = !state.options || sameJadx(state.options, settings.current.jadx);
  return same && !(state.engine === 'ready' && engineOutdated()) ? null : state.project.name;
}

const settingsView = async (): Promise<SettingsView> => ({
  settings: settings.current,
  memoryGb: memoryChoices(totalmem()),
  automaticMb: automaticMb(totalmem()),
  reopen: openWithOthers(),
  searched: { bytes: await searched.bytes(), folder: searchedShown, problem: clearProblem },
  problem: settings.problem,
});

let mainWindow: BrowserWindow | undefined;

function broadcast(channel: string, ...payload: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, ...payload);
}

// The portal's file chooser (Wayland) need not be modal: one dialog at a time.
let dialogOpen = false;

async function openWithDialog(): Promise<void> {
  if (!mainWindow || dialogOpen) return;
  dialogOpen = true;
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Open APK or DEX',
      properties: ['openFile'],
      filters: [
        { name: 'Android apps and Java archives', extensions: [...OPENABLE_EXTENSIONS] },
        { name: 'Forja projects', extensions: ['forja', 'json'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const [path] = filePaths;
    if (!canceled && path) void work.openPath(path);
  } finally {
    dialogOpen = false;
  }
}

async function saveTrace(html: string, name: string): Promise<TraceExportAnswer> {
  const win = mainWindow;
  if (!win || dialogOpen) return 'cancelled';
  dialogOpen = true;
  try {
    return await exportTrace((options) => dialog.showSaveDialog(win, options), html, name);
  } finally {
    dialogOpen = false;
  }
}

const pictures = new PictureExport();

async function choosePicture(name: string): Promise<PictureChosen | null> {
  const win = mainWindow;
  if (!win || dialogOpen) return null;
  dialogOpen = true;
  try {
    return await pictures.choose((options) => dialog.showSaveDialog(win, options), name);
  } finally {
    dialogOpen = false;
  }
}

/** The index of the button chosen; `cancel` with no window, and with Esc. */
async function ask(cancel: number, options: MessageBoxOptions): Promise<number> {
  if (!mainWindow) return cancel;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    noLink: true,
    cancelId: cancel,
    defaultId: cancel,
    ...options,
  });
  return response;
}

const workDialogs: WorkDialogs = {
  async locate(apkPath) {
    const answer = await ask(1, {
      message: 'The APK of this project is not where it was',
      detail: shownPath(apkPath),
      buttons: ['Locate…', 'Cancel'],
      defaultId: 0,
    });
    if (answer !== 0 || !mainWindow) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Locate the APK',
      properties: ['openFile'],
      filters: [
        { name: 'Android apps and Java archives', extensions: [...OPENABLE_EXTENSIONS] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return canceled ? null : (filePaths[0] ?? null);
  },
  async confirmChanged() {
    const answer = await ask(1, {
      message: 'The APK has changed since this project was saved',
      detail: 'Your work may not match its code.',
      buttons: ['Open anyway', 'Cancel'],
    });
    return answer === 0;
  },
  async conflict() {
    const answer = await ask(2, {
      message: 'The project’s file was changed outside Forja',
      detail: 'Reload it to take what the file says, or keep yours and write over it.',
      buttons: ['Reload it', 'Keep mine', 'Not now'],
    });
    return answer === 0 ? 'reload' : answer === 1 ? 'keep' : 'later';
  },
  async giveUp(reason, choice) {
    const answer = await ask(1, {
      message: 'The project could not be saved',
      detail: reason,
      buttons: [choice, 'Cancel'],
    });
    return answer === 0;
  },
  async renameWaits(choice) {
    const answer = await ask(1, {
      message: 'A rename is still waiting',
      detail:
        'It waits for a class that is being decompiled. If you go on now it will not be done. The rest of your work is saved.',
      buttons: [choice, 'Cancel'],
    });
    return answer === 0;
  },
  async oneFile({ old, now }) {
    const answer = await ask(2, {
      type: 'question',
      message: 'Make this project one file?',
      detail:
        `Until now Forja kept it in two pieces: ${old}, and a folder with its scripts. Now all of it goes in one compressed file, ${now}.\n\n` +
        'The old ones can go to the trash, or stay where they are with “.kept” at the end of their names.',
      buttons: ['Yes, and trash the old ones', 'Yes, and keep them', 'Not now'],
    });
    return answer === 0 ? 'trash' : answer === 1 ? 'keep' : 'later';
  },
  async saveAs(defaultPath) {
    if (!mainWindow || dialogOpen) return null;
    dialogOpen = true;
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Save project as',
        defaultPath,
        filters: [{ name: `Forja projects (${PROJECT_SUFFIX})`, extensions: [PROJECT_SUFFIX.slice(1)] }],
      });
      return canceled || !filePath ? null : filePath;
    } finally {
      dialogOpen = false;
    }
  },
  async failed(reason) {
    await ask(0, { message: 'The project could not be saved', detail: reason, buttons: ['OK'] });
  },
  async chooseJadx() {
    if (!mainWindow || dialogOpen) return null;
    dialogOpen = true;
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: 'Import from jadx-gui',
        properties: ['openFile'],
        filters: [
          { name: 'jadx-gui projects', extensions: ['jadx'] },
          { name: 'All files', extensions: ['*'] },
        ],
      });
      return canceled ? null : (filePaths[0] ?? null);
    } finally {
      dialogOpen = false;
    }
  },
  async confirmImport({ message, detail, list, some }) {
    const buttons = [
      ...(some ? ['Import'] : []),
      ...(list === null ? [] : ['Copy the list']),
      some ? 'Cancel' : 'Close',
    ];
    for (;;) {
      const answer = await ask(buttons.length - 1, { type: 'question', message, detail, buttons });
      if (buttons[answer] !== 'Copy the list') return buttons[answer] === 'Import';
      await clipboard.writeText(list ?? '');
    }
  },
  async importFailed(reason) {
    await ask(0, { message: 'Nothing was imported', detail: reason, buttons: ['OK'] });
  },
};

/** How long the window has to send its work before what arrived is saved. */
const COLLECT_TIMEOUT_MS = 1000;
let collected: (() => void) | undefined;

function collectWork(): Promise<void> {
  if (!mainWindow || mainWindow.webContents.isCrashed()) return Promise.resolve();
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer);
      collected = undefined;
      done();
    };
    const timer = setTimeout(finish, COLLECT_TIMEOUT_MS);
    collected?.();
    collected = finish;
    broadcast(ProjectChannels.collect);
  });
}

// Its listener before the one that tells the window, so that the work is being loaded by then.
const work = new ProjectWork({
  forget: (path) => {
    void recents.remove(path).then(() => {
      broadcast(ProjectChannels.recentsChanged);
    });
  },
  trash: (path) => shell.trashItem(path),
  approved: new ApprovedScripts(app.getPath('userData')),
  request: project.projectEngine.request,
  files: new ProjectFiles(join(app.getPath('userData'), 'projects')),
  controller: project,
  dialogs: workDialogs,
  checkFile: checkOpenable,
  collect: collectWork,
  versions: { app: app.getVersion(), protocol: formatProtocolVersion(PROTOCOL_VERSION) },
  remember,
  onFileState: (state) => {
    broadcast(ProjectChannels.fileStateChanged, state);
    followScripts();
  },
});

// The session in an app (S5-06): what it loads is asked for to the project each time.
const live = new LiveSession({
  bridge: fridaBridge,
  apps: (device) => frida.apps(device),
  scripts: (session) => work.scripts(session),
  script: (session, id) => work.script(session, id),
  leaves: (device) => frida.leaves(device),
  hasServer: (device) => frida.hasServer(device),
  uidOf: (device, app, pid) => frida.uidOf(device, app, pid),
  uidAt: (device, pid) => frida.uidAt(device, pid),
});
/** Nobody sees the panel any more: nothing of Frida is left running. */
async function closeFrida(): Promise<void> {
  const patched = Promise.all([patcher.cancel(), installer.close()]);
  live.close();
  // The bridge first: it leaves the app in order, and needs the server for it.
  await frida.close();
  await Promise.all([servers.stopAll(), patched]);
}
/**
 * The session goes first: with the server gone under it, its scripts could not be taken out, nor what
 * it stops to wait for a process let go. Not to
 * give up a download or a start: a session there goes by another way.
 */
async function stopServer(device: string): Promise<void> {
  const { session } = live.live;
  const there = session.state === 'attached' || (session.state === 'joining' && session.waiting === true);
  if (servers.runs(device) && there && session.device === device) await live.detach();
  await servers.stop(device);
}
/** The last output saved. */
let savedOutput: string | undefined;

// Another program may write the scripts while the window is beside it (S5-05).
const scriptWatch = new ScriptWatch(() => {
  void work.scriptsEdited();
  broadcast(ScriptChannels.changed);
});
function followScripts(): void {
  void scriptWatch.follow(work.scriptsFolder);
}

function zoom(win: BrowserWindow, command: ZoomCommand): void {
  win.webContents.setZoomFactor(nextZoomFactor(win.webContents.getZoomFactor(), command));
}

/** The page takes the project and its work from here when it loads, as the first time. */
async function recoverWindow(win: BrowserWindow, reason: string): Promise<void> {
  const answer = await ask(0, {
    message: 'The window stopped working',
    detail:
      'Reload it to go on: your project is still open, with its names, notes and open classes. Graphs, traces and searches have to be made again.' +
      (reason === 'oom' ? '\n\nIt ran out of memory.' : ''),
    buttons: ['Reload', 'Quit'],
  });
  if (win.isDestroyed()) return;
  if (answer === 1) {
    app.quit();
    return;
  }
  // The new page reads the work once: a rename that nobody waits for any more is not to come after.
  await work.windowLost();
  if (!win.isDestroyed()) void win.loadURL(startUrl);
}

/** With the page loaded, how long to wait for it to be drawn before showing the window. */
const SHOW_ANYWAY_MS = 1000;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: 'Forja',
    backgroundColor: BG_APP,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  let shown = false;
  const show = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    win.show();
  };
  win.once('ready-to-show', show);
  // In Wayland without a graphics card, as in many virtual machines, that never comes: a hidden
  // window draws nothing there, and Forja would run with no window (#242).
  win.webContents.once('did-finish-load', () => {
    setTimeout(show, SHOW_ANYWAY_MS);
  });
  // Nor when the page fails before it is drawn: what is said about it needs its window.
  win.webContents.once('did-fail-load', show);
  win.webContents.once('render-process-gone', show);

  // New windows, navigation and <webview> are refused for every web contents (security.ts).

  // Interface zoom (RNF-12) with Ctrl+= / Ctrl+- / Ctrl+0 and Ctrl+wheel: without the native
  // menu nobody else answers them.
  win.webContents.on('before-input-event', (event, input) => {
    const command = zoomCommand(input);
    if (command) {
      event.preventDefault();
      zoom(win, command);
    }
  });
  win.webContents.on('zoom-changed', (_event, direction) => {
    zoom(win, direction);
  });

  // A page that goes, or is loaded again, cannot close its panel.
  win.webContents.on('did-start-loading', () => {
    void closeFrida();
  });

  // Out of memory, say: without this the window stays blank, with everything else still running.
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    void closeFrida();
    if (reason !== 'clean-exit' && !quitting) void recoverWindow(win, reason);
  });

  mainWindow = win;
  // Closing quits the app, which saves the project first and may be told not to.
  win.on('close', (event) => {
    if (engineStopped) return;
    event.preventDefault();
    app.quit();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = undefined;
  });
  void win.loadURL(startUrl);
}

// IPC: only the app's own top frame, and only with the arguments each channel takes.
handleFromApp(IpcChannels.engineStatus, appUrl, noArgs, () => engine.status);
handleFromApp(IpcChannels.engineRestart, appUrl, noArgs, () => engine.restart());
// The menu bar's window actions (S2-23). Closing is the normal one: the engine shuts down.
handleFromApp(WindowChannels.state, appUrl, noArgs, () =>
  mainWindow
    ? windowState(mainWindow.webContents.getZoomFactor(), mainWindow.isFullScreen())
    : null,
);
handleFromApp(WindowChannels.zoom, appUrl, parseZoomArgs, (command) => {
  if (mainWindow) zoom(mainWindow, command);
});
handleFromApp(WindowChannels.toggleFullScreen, appUrl, noArgs, () => {
  mainWindow?.setFullScreen(!mainWindow.isFullScreen());
});
handleFromApp(WindowChannels.close, appUrl, noArgs, () => {
  mainWindow?.close();
});
handleFromApp(SettingsChannels.get, appUrl, noArgs, settingsView);
handleFromApp(SettingsChannels.set, appUrl, parseSettingsArgs, async (changed) => {
  const kept = settings.current.keepSearched;
  await settings.set(changed);
  // Turned off, what there was goes too.
  if (kept && !changed.keepSearched) await clearSearched();
  return settingsView();
});
handleFromApp(SettingsChannels.clearSearched, appUrl, noArgs, async () => {
  await clearSearched();
  return settingsView();
});
handleFromApp(AboutChannels.info, appUrl, noArgs, aboutInfo);
handleFromApp(AboutChannels.licences, appUrl, noArgs, () => licences.list());
handleFromApp(AboutChannels.licence, appUrl, parseLicenceArgs, (id) => licences.text(id));
handleFromApp(AboutChannels.showInFolder, appUrl, parseLicenceArgs, async (id) => {
  shell.showItemInFolder(await licences.shippedFile(id));
});
handleFromApp(ProjectChannels.state, appUrl, noArgs, () => project.state);
handleFromApp(ProjectChannels.openDialog, appUrl, noArgs, () => openWithDialog());
handleFromApp(ProjectChannels.open, appUrl, parseOpenArgs, (path) => {
  void work.openPath(path);
});
handleFromApp(ProjectChannels.openRecent, appUrl, parseOpenArgs, async (path) => {
  if (await recents.has(path)) void work.openPath(path);
});
handleFromApp(ProjectChannels.cancelOpen, appUrl, noArgs, () => {
  void project.cancel();
});
handleFromApp(ProjectChannels.recover, appUrl, noArgs, () => {
  void work.recover();
});
handleFromApp(ProjectChannels.reopen, appUrl, noArgs, () => {
  void work.reopen();
});
handleFromApp(ProjectChannels.recents, appUrl, noArgs, () => recents.list());
handleFromApp(ProjectChannels.work, appUrl, noArgs, () => work.work());
handleFromApp(ProjectChannels.workChanged, appUrl, parseWorkArgs, (id, ui) => {
  work.changed(id, ui);
});
handleFromApp(ProjectChannels.marksChanged, appUrl, parseMarksArgs, (id, change) => {
  work.marksChanged(id, change);
});
handleFromApp(ProjectChannels.collected, appUrl, parseCollectedArgs, (sent) => {
  if (sent) work.changed(...sent);
  collected?.();
});
handleFromApp(ProjectChannels.rename, appUrl, parseRenameArgs, (session, node, name) =>
  work.rename(session, node, name),
);
handleFromApp(ProjectChannels.cancelRename, appUrl, parseCancelRenameArgs, (session) => {
  work.cancelRename(session);
});
handleFromApp(ProjectChannels.fileState, appUrl, noArgs, () => work.fileState);
handleFromApp(ProjectChannels.save, appUrl, noArgs, () => work.save());
handleFromApp(ProjectChannels.saveAs, appUrl, noArgs, () => work.saveAs());
handleFromApp(ProjectChannels.retrySave, appUrl, noArgs, () => work.retry());
handleFromApp(ProjectChannels.importJadx, appUrl, noArgs, () => work.importJadx());
handleFromApp(ScriptChannels.list, appUrl, parseScriptsArgs, (session) => {
  followScripts(); // their folder may be there now
  return work.scripts(session);
});
handleFromApp(ScriptChannels.add, appUrl, parseScriptTextArgs, async (session, file, text) => {
  const answer = await work.addScript(session, file, text);
  followScripts(); // the first one makes the folder
  return answer;
});
handleFromApp(ScriptChannels.write, appUrl, parseWriteScriptArgs, (session, id, text, stamp) =>
  work.writeScript(session, id, text, stamp),
);
handleFromApp(ScriptChannels.rename, appUrl, parseScriptTextArgs, (session, id, file) =>
  work.renameScript(session, id, file),
);
handleFromApp(ScriptChannels.enable, appUrl, parseEnableArgs, (session, id, enabled) =>
  work.enableScript(session, id, enabled),
);
handleFromApp(ScriptChannels.approve, appUrl, parseScriptTextArgs, (session, id, text) =>
  work.approveScript(session, id, text),
);
handleFromApp(ScriptChannels.remove, appUrl, parseScriptArgs, async (session, id) => {
  const answer = await work.removeScript(session, id);
  // Nothing on screen could take it out of the app any more.
  if (answer && 'script' in answer) void live.remove(id);
  return answer;
});
handleFromApp(ScriptChannels.restore, appUrl, parseScriptArgs, (session, id) =>
  work.restoreScript(session, id),
);
handleFromApp(ScriptChannels.show, appUrl, parseScriptArgs, (session, id) => {
  const path = work.scriptPath(session, id);
  if (path !== null) shell.showItemInFolder(path);
});
handleFromApp(TreeChannels.children, appUrl, parseNodeIdArgs, (id) => tree.children(id));
handleFromApp(TreeChannels.filter, appUrl, parseFilterArgs, (query) => tree.filter(query));
handleFromApp(CodeChannels.classCode, appUrl, parseNodeIdArgs, (id) => code.classCode(id));
handleFromApp(CodeChannels.classSmali, appUrl, parseNodeIdArgs, (id) => code.classSmali(id));
handleFromApp(CodeChannels.smaliBeside, appUrl, parseNodeIdArgs, (id) => code.smaliBeside(id));
handleFromApp(CodeChannels.signature, appUrl, parseNodeIdArgs, (id) => code.signature(id));
handleFromApp(CodeChannels.resourceContent, appUrl, parseNodeIdArgs, (id) =>
  code.resourceContent(id),
);
handleFromApp(CodeChannels.usages, appUrl, parseUsagesArgs, (id, everywhere) =>
  usages.find(id, everywhere),
);
handleFromApp(CodeChannels.usagesIn, appUrl, parseUsagesInArgs, (search, id, classId) =>
  usages.usagesIn(search, id, classId),
);
handleFromApp(CodeChannels.stopUsages, appUrl, noArgs, () => {
  usages.stop();
});
handleFromApp(CodeChannels.symbols, appUrl, parseSymbolArgs, (query) => symbols.search(query));
handleFromApp(CodeChannels.searchStart, appUrl, parseSearchStartArgs, (query) =>
  search.start(query),
);
handleFromApp(CodeChannels.searchNames, appUrl, parseSearchNamesArgs, (id) => search.names(id));
handleFromApp(CodeChannels.searchText, appUrl, parseSearchTextArgs, (id, scope, from, to) =>
  search.text(id, scope, from, to),
);
handleFromApp(CodeChannels.searchStop, appUrl, noArgs, () => {
  search.stop();
});
handleFromApp(TableChannels.strings, appUrl, parseStringsArgs, (request, locale, from) =>
  table.get(request, locale, from),
);
handleFromApp(TableChannels.hermes, appUrl, parseHermesArgs, (request, nodeId, from) =>
  table.hermes(request, nodeId, from),
);
handleFromApp(TableChannels.summary, appUrl, parseStringsCancelArgs, (request) =>
  table.summary(request),
);
handleFromApp(TableChannels.cancel, appUrl, parseStringsCancelArgs, (request) => {
  table.cancel(request);
});
handleFromApp(FridaChannels.state, appUrl, noArgs, () => frida.state);
handleFromApp(FridaChannels.open, appUrl, noArgs, () => {
  frida.open();
});
handleFromApp(FridaChannels.close, appUrl, noArgs, () => {
  void closeFrida();
});
handleFromApp(FridaChannels.check, appUrl, noArgs, () => {
  frida.check();
});
handleFromApp(FridaChannels.server, appUrl, parseServerArgs, (id, action) => {
  if (action === 'stop') return stopServer(id);
  const device = frida.state.devices.find((d) => d.id === id);
  if (device?.link !== 'ready') return undefined;
  const { arch, frida: there } = device;
  if (action === 'choose') return chooseServer(id, arch);
  if (action === 'download') return void servers.download(id, arch);
  // Never over one that somebody else started.
  return there.state === 'none' ? void servers.start(id, arch) : undefined;
});
frida.onState((state) => {
  broadcast(FridaChannels.stateChanged, state);
});
handleFromApp(FridaChannels.patchState, appUrl, noArgs, () => patcher.state);
handleFromApp(FridaChannels.patchLook, appUrl, parsePatchLookArgs, (arch) => patcher.look(arch));
handleFromApp(FridaChannels.patchAct, appUrl, parsePatchArgs, patchAct);
handleFromApp(FridaChannels.installState, appUrl, noArgs, () => installer.state);
handleFromApp(FridaChannels.installAct, appUrl, parseInstallArgs, installAct);
handleFromApp(FridaChannels.apps, appUrl, parseDeviceArgs, (device) => frida.appsAndOwn(device));
handleFromApp(FridaChannels.live, appUrl, noArgs, () => live.live);
handleFromApp(FridaChannels.attach, appUrl, parseAttachArgs, (session, device, id, how) =>
  live.attach(session, device, id, how),
);
handleFromApp(FridaChannels.detach, appUrl, noArgs, () => live.detach());
handleFromApp(FridaChannels.load, appUrl, parseScriptArgs, (session, id) => live.load(session, id));
handleFromApp(FridaChannels.unload, appUrl, parseScriptIdArgs, (id) => live.unload(id));
handleFromApp(FridaChannels.output, appUrl, noArgs, () => live.take());
handleFromApp(FridaChannels.clear, appUrl, noArgs, () => {
  live.clear();
});
handleFromApp(FridaChannels.save, appUrl, noArgs, async (): Promise<SavedOutput> => {
  if (!live.saved()) return { failed: 'There is nothing to save.' };
  if (!mainWindow || dialogOpen) return null;
  // As a file can be called: 2026-12-29 14.28.31.
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString();
  const name = local.slice(0, 19).replace('T', ' ').replaceAll(':', '.');
  dialogOpen = true;
  try {
    // Never in the project, which is shared: what an app says may have passwords in it.
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save what the session said',
      defaultPath: join(work.folder ?? homedir(), `Frida ${name}.jsonl`),
      filters: [{ name: 'Lines of JSON (.jsonl)', extensions: ['jsonl'] }],
    });
    if (canceled || !filePath) return null;
    // It may have been cleared meanwhile.
    const said = live.saved();
    if (!said) return { failed: 'There is nothing to save.' };
    await writeAtomic(filePath, said, { newMode: 0o600 });
    savedOutput = filePath;
    return { file: basename(filePath) };
  } catch (e) {
    return { failed: writeReason(e) };
  } finally {
    dialogOpen = false;
  }
});
handleFromApp(FridaChannels.talk, appUrl, parseTalkArgs, (asked) => live.talk(asked));
handleFromApp(FridaChannels.giveUp, appUrl, noArgs, () => {
  live.giveUp();
});
handleFromApp(FridaChannels.functions, appUrl, noArgs, () => live.functions());
handleFromApp(FridaChannels.names, appUrl, parseNamesArgs, (script, before) => live.names(script, before));
handleFromApp(FridaChannels.showSaved, appUrl, noArgs, () => {
  if (savedOutput !== undefined) shell.showItemInFolder(savedOutput);
});
live.onLive((state) => {
  broadcast(FridaChannels.liveChanged, state);
});
live.onOutput(() => {
  broadcast(FridaChannels.outputReady);
});
handleFromApp(TraceChannels.start, appUrl, parseTraceStartArgs, (classId, nodeId, start) =>
  trace.start(classId, nodeId, start),
);
handleFromApp(TraceChannels.more, appUrl, parseTraceArgs, (id) => trace.more(id));
handleFromApp(TraceChannels.expand, appUrl, parseTraceExpandArgs, (id, nodeId, more) =>
  trace.expand(id, nodeId, more),
);
handleFromApp(TraceChannels.close, appUrl, parseTraceArgs, (id) => trace.close(id));
handleFromApp(TraceChannels.place, appUrl, parseTracePlaceArgs, (point) => trace.place(point));
handleFromApp(TraceChannels.export, appUrl, parseTraceExportArgs, saveTrace);
  handleFromApp(CallsChannels.get, appUrl, parseCallsArgs, (request, classId) =>
    calls.get(request, classId),
  );
  handleFromApp(CallsChannels.around, appUrl, parseAroundArgs, (request, params) =>
    calls.around(request, params),
  );
  handleFromApp(PictureChannels.choose, appUrl, parsePictureNameArgs, choosePicture);
  handleFromApp(PictureChannels.save, appUrl, parsePictureArgs, (file, image) =>
    pictures.save(file, image),
  );
  handleFromApp(CallsChannels.cancel, appUrl, parseCallsCancelArgs, (request) => {
    calls.cancel(request);
  });
  handleFromApp(FlowChannels.get, appUrl, parseFlowArgs, (request, methodId, view) =>
    flow.get(request, methodId, view),
  );
  handleFromApp(FlowChannels.cancel, appUrl, parseFlowCancelArgs, (request) => {
    flow.cancel(request);
  });
handleFromApp(NoteChannels.anchor, appUrl, parseAnchorArgs, (request, classId, view, position) =>
  notes.anchor(request, classId, view, position),
);
handleFromApp(NoteChannels.places, appUrl, parsePlacesArgs, (request, classId, view, anchors) =>
  notes.places(request, classId, view, anchors),
);
handleFromApp(NoteChannels.describe, appUrl, parseDescribeArgs, (request, ids) =>
  notes.describe(request, ids),
);
handleFromApp(NoteChannels.cancel, appUrl, parseNotesCancelArgs, (request) => {
  notes.cancel(request);
});
handleFromApp(CodeChannels.characters, appUrl, parseCharactersArgs, (points) =>
  characterNames(engine, points),
);
handleFromApp(ProjectChannels.removeRecent, appUrl, parseOpenArgs, async (path) => {
  await recents.remove(path);
  broadcast(ProjectChannels.recentsChanged);
});

engine.onStatus((status) => {
  broadcast(IpcChannels.engineStatusChanged, status);
});
let lastOpened: ProjectSummary | null = null;
project.onState((state) => {
  broadcast(ProjectChannels.stateChanged, state);
  if (state.kind !== 'open' || state.project === lastOpened) return;
  lastOpened = state.project;
  // It was turned off while the APK was opening.
  if (!settings.current.keepSearched) void clearSearched();
  else void searched.trim(state.project.sha256);
});

app.on('second-instance', (_event, _argv, _cwd, data) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  // The second instance worked out the path itself: Chromium may reorder its argv.
  const file = typeof data === 'object' && data !== null && 'file' in data ? data.file : null;
  if (typeof file === 'string') {
    try {
      void work.openPath(parseOpenArgs([file])[0]);
    } catch {
      // Not an absolute path: ignored.
    }
  }
});

void app.whenReady().then(() => {
  if (!primary) return;
  hardenSession(session.defaultSession, devUrl);
  if (!devUrl) serveApp(session.defaultSession, join(__dirname, '../renderer'));
  // No native menu: the design has none, and its default accelerators (reload, developer
  // tools) are not wanted in the app. Zoom, the one worth keeping, is answered in createWindow.
  Menu.setApplicationMenu(null);
  createWindow();
  void engine.start();
  if (launchFile) void work.openPath(launchFile);
});

app.on('window-all-closed', () => {
  app.quit();
});

// The project is saved, then the engine gets a chance to shut down cleanly (shutdown + exit).
let engineStopped = false;
let quitting = false;
app.on('before-quit', (event) => {
  if (engineStopped) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  void work
    .settle('Quit anyway')
    // Whatever went wrong there, the app can still be closed.
    .catch(() => true)
    .then(async (go) => {
      if (!go) {
        quitting = false;
        // There is no other way on from a window that is gone.
        if (mainWindow?.webContents.isCrashed()) void recoverWindow(mainWindow, 'crashed');
        return;
      }
      await Promise.all([engine.stop(), closeFrida(), settings.settled()]).finally(() => {
        engineStopped = true;
        app.quit();
      });
    });
});
