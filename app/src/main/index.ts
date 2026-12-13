import { totalmem } from 'node:os';
import { join } from 'node:path';
import { app, BrowserWindow, Menu, session } from 'electron';
import { IpcChannels } from '@shared/engine-status';
import { APP_ENTRY } from './app-files';
import { registerAppScheme, serveApp } from './app-protocol';
import { EngineProcess } from './engine/engine-process';
import { engineCommand } from './engine/locate';
import { noArgs } from './ipc-guards';
import { handleFromApp, hardenSession, lockDownWebContents } from './security';
import { nextZoomFactor, zoomCommand } from './zoom';

// --color-bg-app: avoids a white flash before the renderer paints.
const BG_APP = '#16191D';

const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
/** The app's document: the dev server while developing, else the build on forja://app/. */
const appUrl = devUrl ?? APP_ENTRY;
// `npm run specimen`: the design system specimen page instead of the app (development only).
const startUrl = devUrl && process.env.FORJA_SPECIMEN === '1' ? `${devUrl}#specimen` : appUrl;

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
  const zoom = (command: 'in' | 'out' | 'reset') => {
    win.webContents.setZoomFactor(nextZoomFactor(win.webContents.getZoomFactor(), command));
  };
  win.webContents.on('before-input-event', (event, input) => {
    const command = zoomCommand(input);
    if (command) {
      event.preventDefault();
      zoom(command);
    }
  });
  win.webContents.on('zoom-changed', (_event, direction) => {
    zoom(direction);
  });

  void win.loadURL(startUrl);
}

// IPC: only the app's own top frame, and only with the arguments each channel takes.
handleFromApp(IpcChannels.engineStatus, appUrl, noArgs, () => engine.status);
handleFromApp(IpcChannels.engineRestart, appUrl, noArgs, () => engine.restart());

engine.onStatus((status) => {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IpcChannels.engineStatusChanged, status);
  }
});

void app.whenReady().then(() => {
  hardenSession(session.defaultSession, devUrl);
  if (!devUrl) serveApp(session.defaultSession, join(__dirname, '../renderer'));
  // No native menu: the design has none, and its default accelerators (reload, developer
  // tools) are not wanted in the app. Zoom, the one worth keeping, is answered in createWindow.
  Menu.setApplicationMenu(null);
  createWindow();
  void engine.start();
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
