const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("store", {
  load: () => ipcRenderer.invoke("store:load"),
  save: (json) => ipcRenderer.invoke("store:save", json),
  startFresh: () => ipcRenderer.invoke("store:start-fresh"),
  reveal: () => ipcRenderer.invoke("store:reveal"),
  open: (url) => ipcRenderer.invoke("open:url", url),
  hasKey: () => ipcRenderer.invoke("key:has"),
  setKey: (k) => ipcRenderer.invoke("key:set", k),
  ask: (payload) => ipcRenderer.invoke("ai:ask", payload),
  info: () => ipcRenderer.invoke("app:info"),
  mac: process.platform === "darwin"
});
