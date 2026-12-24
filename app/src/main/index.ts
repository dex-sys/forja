import { homedir, totalmem } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, session } from 'electron';
import { IpcChannels } from '@shared/engine-status';
import { ProjectChannels } from '@shared/project';
import { CodeChannels } from '@shared/code';
import { FlowChannels } from '@shared/flow';
import { TraceChannels, type TraceExportAnswer } from '@shared/trace';
import { TreeChannels } from '@shared/tree';
import { WindowChannels, type ZoomCommand } from '@shared/window';
import { APP_ENTRY } from './app-files';
import { registerAppScheme, serveApp } from './app-protocol';
import { EngineProcess } from './engine/engine-process';
import { engineCommand } from './engine/locate';
import { noArgs } from './ipc-guards';
import { fileFromArgv } from './project/cli';
import { checkOpenable, OPENABLE_EXTENSIONS, parseOpenArgs } from './project/open-file';
import { ProjectController } from './project/project-controller';
import { RecentFiles } from './project/recents';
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
import { FlowService, parseFlowArgs, parseFlowCancelArgs } from './project/flow-service';
import { exportTrace, parseTraceExportArgs } from './project/trace-export';
import { parseUsagesArgs, parseUsagesInArgs, UsagesService } from './project/usages-service';
import { parseFilterArgs, parseNodeIdArgs, TreeService } from './project/tree-service';
import { NO_SANDBOX_MESSAGE, NO_SANDBOX_TITLE, refusesToRun } from './sandbox';
import { handleFromApp, hardenSession, lockDownWebContents } from './security';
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
lockDownWebContents(appUrl);

const engine = new EngineProcess(
  () =>
    engineCommand({
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      env: process.env,
      totalMemoryBytes: totalmem(),
    }),
  {
    client: { name: 'forja', version: app.getVersion() },
    onLog: (line) => {
      console.error(`[engine] ${line}`);
    },
  },
);

const recents = new RecentFiles(app.getPath('userData'), homedir());
const project = new ProjectController({
  engine,
  checkFile: checkOpenable,
  remember: (entry) => {
    void recents.add(entry).then(() => {
      broadcast(ProjectChannels.recentsChanged);
    });
  },
});
const tree = new TreeService({ engine, state: () => project.state });
const code = new CodeService({ engine, state: () => project.state });
const usages = new UsagesService({ engine, state: () => project.state });
const symbols = new SymbolsService({ engine, state: () => project.state });
const search = new SearchService({ engine, state: () => project.state });
const trace = new TraceService({ engine, state: () => project.state });
const flow = new FlowService({ engine, state: () => project.state });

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
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const [path] = filePaths;
    if (!canceled && path) void project.open(path);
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

function zoom(win: BrowserWindow, command: ZoomCommand): void {
  win.webContents.setZoomFactor(nextZoomFactor(win.webContents.getZoomFactor(), command));
}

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

  win.once('ready-to-show', () => {
    win.show();
  });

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

  mainWindow = win;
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
handleFromApp(ProjectChannels.state, appUrl, noArgs, () => project.state);
handleFromApp(ProjectChannels.openDialog, appUrl, noArgs, () => openWithDialog());
handleFromApp(ProjectChannels.open, appUrl, parseOpenArgs, (path) => {
  void project.open(path);
});
handleFromApp(ProjectChannels.openRecent, appUrl, parseOpenArgs, async (path) => {
  if (await recents.has(path)) void project.open(path);
});
handleFromApp(ProjectChannels.cancelOpen, appUrl, noArgs, () => {
  void project.cancel();
});
handleFromApp(ProjectChannels.recents, appUrl, noArgs, () => recents.list());
handleFromApp(TreeChannels.children, appUrl, parseNodeIdArgs, (id) => tree.children(id));
handleFromApp(TreeChannels.filter, appUrl, parseFilterArgs, (query) => tree.filter(query));
handleFromApp(CodeChannels.classCode, appUrl, parseNodeIdArgs, (id) => code.classCode(id));
handleFromApp(CodeChannels.classSmali, appUrl, parseNodeIdArgs, (id) => code.classSmali(id));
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
  handleFromApp(FlowChannels.get, appUrl, parseFlowArgs, (request, methodId, view) =>
    flow.get(request, methodId, view),
  );
  handleFromApp(FlowChannels.cancel, appUrl, parseFlowCancelArgs, (request) => {
    flow.cancel(request);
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
project.onState((state) => {
  broadcast(ProjectChannels.stateChanged, state);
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
      void project.open(parseOpenArgs([file])[0]);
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
  if (launchFile) void project.open(launchFile);
});

app.on('window-all-closed', () => {
  app.quit();
});

// Give the engine a chance to shut down cleanly (shutdown + exit) before quitting.
let engineStopped = false;
app.on('before-quit', (event) => {
  if (engineStopped) return;
  event.preventDefault();
  void engine.stop().finally(() => {
    engineStopped = true;
    app.quit();
  });
});
