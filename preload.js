const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld('requestWorkflows', {
  request: input => ipcRenderer.invoke('request-workflows:request', input),
  status: () => ipcRenderer.invoke('request-workflows:status'),
  sync: () => ipcRenderer.invoke('request-workflows:sync'),
  discard: id => ipcRenderer.invoke('request-workflows:discard', id),
  onState: callback => {
    const listener = (_event,state) => callback(state);
    ipcRenderer.on('request-workflows:state', listener);
    return () => ipcRenderer.removeListener('request-workflows:state',listener);
  },
});

contextBridge.exposeInMainWorld('requestActivity', {
  status: () => ipcRenderer.invoke('request-activity:status'),
  onChange: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('request-activity:changed', listener);
    return () => ipcRenderer.removeListener('request-activity:changed', listener);
  },
  onOpenInbox: callback => {
    const listener = () => callback();
    ipcRenderer.on('request-activity:open-inbox', listener);
    return () => ipcRenderer.removeListener('request-activity:open-inbox', listener);
  },
});


contextBridge.exposeInMainWorld("ipcRenderer", {
  send: (channel, data) => ipcRenderer.send(channel, data),
  sendSync: (channel, data) => ipcRenderer.sendSync(channel, data), // 👈 ADD THIS
  on: (channel, func) =>
    ipcRenderer.on(channel, (event, ...args) => func(...args)),
  once: (channel, func) =>
    ipcRenderer.once(channel, (event, ...args) => func(...args)),
  invoke: (channel, data) => ipcRenderer.invoke(channel, data),
});

contextBridge.exposeInMainWorld("electronAPI", {
  getUpdateState: () => ipcRenderer.invoke("updater:get-state"),
  openUpdates: () => ipcRenderer.invoke("updater:open"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  downloadUpdate: () => ipcRenderer.invoke("updater:download"),
  quitAndInstall: () => ipcRenderer.invoke("updater:install"),
  closeUpdates: () => ipcRenderer.invoke("updater:close"),
  onUpdateState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("updater:state", listener);
    return () => ipcRenderer.removeListener("updater:state", listener);
  },
});
