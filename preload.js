'use strict';

/*
 * Safe bridge between the renderer UI and the main-process multi-account
 * engine. The renderer only ever sees this small, explicit API.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mp', {
  getState: () => ipcRenderer.invoke('mp:getState'),
  beginLogin: (siteId) => ipcRenderer.invoke('mp:beginLogin', siteId),
  cancelLogin: (accountId) => ipcRenderer.invoke('mp:cancelLogin', accountId),
  saveAccount: (payload) => ipcRenderer.invoke('mp:saveAccount', payload),
  removeAccount: (accountId) => ipcRenderer.invoke('mp:removeAccount', accountId),
  renameAccount: (payload) => ipcRenderer.invoke('mp:renameAccount', payload),
  beginRelogin: (accountId) => ipcRenderer.invoke('mp:beginRelogin', accountId),
  useAccount: (payload) => ipcRenderer.invoke('mp:useAccount', payload),
  addSite: (site) => ipcRenderer.invoke('mp:addSite', site),
  removeSite: (siteId) => ipcRenderer.invoke('mp:removeSite', siteId),
  pushLog: (entry) => ipcRenderer.invoke('mp:pushLog', entry),
  cookieInfo: (payload) => ipcRenderer.invoke('mp:cookieInfo', payload),
  confirm: (payload) => ipcRenderer.invoke('mp:confirm', payload),
  openExternal: (url) => ipcRenderer.invoke('mp:openExternal', url),
  // Main forwards a guest page's new-window request so the renderer can open
  // it as a tab instead of a pop-up window.
  onOpenTab: (callback) => ipcRenderer.on('mp:open-tab', (_e, data) => callback(data)),
  // Menu accelerators (⌘T / ⌘W / ⌘R / …) forwarded from the app menu.
  onShortcut: (callback) => ipcRenderer.on('mp:shortcut', (_e, name) => callback(name)),
});
