import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { isAppUrl } from './navigation';

// Color de --color-bg-app: evita el destello blanco antes de pintar el renderer.
const BG_APP = '#16191D';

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
  const devUrl = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
  const appUrl = devUrl ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href;

  // La ventana con la API del preload solo muestra la propia app: ni ventanas nuevas ni
  // navegación a otra URL. El resto del endurecimiento (permisos, CSP por cabecera) es S1-07.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url, appUrl)) event.preventDefault();
  });

  void win.loadURL(appUrl);
}

void app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  app.quit();
});
