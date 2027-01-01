'use strict';
// Preload di-sandbox: hanya boleh require('electron'), tidak memuat
// modul lokal (pelajaran Flow Helper: preload gagal = tombol mati).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wa', {
  getState: () => ipcRenderer.invoke('get-state'),
  reload: () => ipcRenderer.invoke('reload-whatsapp'),
  clearCache: () => ipcRenderer.invoke('clear-cache'),
  togglePrivacy: () => ipcRenderer.invoke('toggle-privacy'),
  switchAccount: id => ipcRenderer.invoke('switch-account', id),
  addAccount: name => ipcRenderer.invoke('add-account', name),
  renameAccount: (id, name) => ipcRenderer.invoke('rename-account', id, name),
  removeAccount: id => ipcRenderer.invoke('remove-account', id),
  setPanelOpen: open => ipcRenderer.invoke('set-panel-open', open),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  startUpdate: () => ipcRenderer.invoke('start-update'),
  restartUpdate: () => ipcRenderer.invoke('restart-update'),
  dismissUpdate: () => ipcRenderer.invoke('dismiss-update'),
  onState: callback => ipcRenderer.on('state', (_event, state) => callback(state))
});
