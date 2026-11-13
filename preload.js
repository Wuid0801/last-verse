// preload.js — 렌더러가 쓸 수 있는 것은 아래 api뿐이다.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  view: () => ipcRenderer.invoke('game:view'),
  choose: (id) => ipcRenderer.invoke('game:choose', id),
  newRun: () => ipcRenderer.invoke('game:new'),
  giveUp: () => ipcRenderer.invoke('game:giveUp'),
  useItem: (n) => ipcRenderer.invoke('game:useItem', n),
  records: () => ipcRenderer.invoke('records:list'),
  settings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  hide: () => ipcRenderer.send('win:hide'),
  close: () => ipcRenderer.send('win:close'),
  onCover: (cb) => ipcRenderer.on('ui:cover', () => cb()),
  onUncover: (cb) => ipcRenderer.on('ui:uncover', () => cb()),
  covered: () => ipcRenderer.send('ui:covered'),
});
