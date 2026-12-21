const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("store", {
  load: () => ipcRenderer.invoke("store:load"),
  save: (json) => ipcRenderer.invoke("store:save", json),
  // Synchronous save, used only while the window is closing.
  saveNow: (json) => ipcRenderer.sendSync("store:save-sync", json),
  startFresh: () => ipcRenderer.invoke("store:start-fresh"),
  reveal: () => ipcRenderer.invoke("store:reveal"),
  open: (url) => ipcRenderer.invoke("open:url", url),
  hasKey: () => ipcRenderer.invoke("key:has"),
  setKey: (k) => ipcRenderer.invoke("key:set", k),
  ask: (payload) => ipcRenderer.invoke("ai:ask", payload),
  info: () => ipcRenderer.invoke("app:info"),
  reminderTest: () => ipcRenderer.invoke("reminder:test"),
  // With true/false sets "open at login"; always returns the current setting.
  loginItem: (on) => ipcRenderer.invoke("app:login-item", on),
  // The main process asks the page to show a view (e.g. a reminder was clicked).
  onNavigate: (cb) => { ipcRenderer.on("nav:go", (_e, v) => cb(v)); },
  mac: process.platform === "darwin"
});
