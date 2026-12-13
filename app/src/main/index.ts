import { totalmem } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { IpcChannels } from '@shared/engine-status';
import { EngineProcess } from './engine/engine-process';
import { engineCommand } from './engine/locate';
import { isAppUrl } from './navigation';

// --color-bg-app: avoids a white flash before the renderer paints.
const BG_APP = '#16191D';

const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
const appUrl = devUrl ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href;
// `npm run specimen`: the design system specimen page instead of the app (development only).
const startUrl = devUrl && process.env.FORJA_SPECIMEN === '1' ? `${devUrl}#specimen` : appUrl;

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
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // The window holding the preload API only ever shows the app itself: no new windows and no
  // navigation elsewhere. The rest of the hardening (permissions, CSP header) is S1-07.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url, appUrl)) event.preventDefault();
  });

  void win.loadURL(startUrl);
}

/** IPC is only answered for the app's own page. */
function fromApp(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url;
  return url !== undefined && isAppUrl(url, appUrl);
}

ipcMain.handle(IpcChannels.engineStatus, (event) => {
  if (!fromApp(event)) throw new Error('Unexpected sender');
  return engine.status;
});
ipcMain.handle(IpcChannels.engineRestart, async (event) => {
  if (!fromApp(event)) throw new Error('Unexpected sender');
  await engine.restart();
});
engine.onStatus((status) => {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(IpcChannels.engineStatusChanged, status);
  }
});

void app.whenReady().then(() => {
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
