// SPIKE S1-03: puente mínimo y explícito hacia el renderer (contextIsolation + sandbox).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('spike', {
  onPayload: (cb) => ipcRenderer.on('payload', (_e, s) => cb(s)),
  ack: (n) => ipcRenderer.send('ack', n),
  onShow: (cb) => ipcRenderer.on('show', (_e, data) => cb(data)),
});
