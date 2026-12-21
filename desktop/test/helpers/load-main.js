"use strict";
// Loads desktop/main.js in plain Node with fake `electron` and
// `@anthropic-ai/sdk` modules, so its IPC handlers and startup logic can be
// tested without a window, the Keychain or the network.
//
// The fake app's userData is the sandbox folder, and every fs write is
// confined to that folder for the whole test (see sandbox.guardWrites).

const Module = require("module");
const path = require("path");
const { assertIsolated, guardWrites } = require("./sandbox");

const DESKTOP = path.resolve(__dirname, "..", "..");
const MAIN = path.join(DESKTOP, "main.js");

function freshRequire(file) {
  for (const k of Object.keys(require.cache)) if (k.startsWith(DESKTOP + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  return require(file);
}

// Options:
//   userData    sandbox folder used as the default userData path (required)
//   writeRoot   folder all writes are confined to (default: userData)
//   env         extra environment variables visible while main.js loads
//   encryption  whether safeStorage reports encryption as available
//   lock        what app.requestSingleInstanceLock() returns
//   ready       resolve app.whenReady() so the window is created
function loadMain(t, { userData, writeRoot = userData, env = {}, encryption = true, lock = true, ready = false } = {}) {
  assertIsolated(userData);
  assertIsolated(writeRoot);
  const calls = [];
  const state = {
    calls, handlers: {}, listeners: {}, appEvents: {}, windows: [], opened: [], revealed: [],
    userData, exitCode: null, quit: false, encryption,
    // Like ipcRenderer.invoke: a handler that throws becomes a rejected promise.
    invoke: async (ch, ...args) => state.handlers[ch]({ sender: {}, senderFrame: { url: state.windows[0]?.loadedUrl || "" } }, ...args),
    sendSync: (ch, ...args) => { const e = { returnValue: undefined, sender: {} }; state.listeners[ch](e, ...args); return e.returnValue; }
  };
  let readyResolve;
  const readyPromise = new Promise(r => { readyResolve = r; });
  class FakeWindow {
    constructor(opts) {
      this.opts = opts; this.webContentsHandlers = {}; this.loadedUrl = ""; this.focused = 0; this.restored = 0;
      this.webContents = {
        setWindowOpenHandler: fn => { this.windowOpenHandler = fn; },
        on: (ev, fn) => { this.webContentsHandlers[ev] = fn; },
        send: () => {}
      };
      state.windows.push(this);
      calls.push(["BrowserWindow"]);
    }
    loadFile(p) { this.loadedUrl = "file://" + p; }
    isMinimized() { return false; }
    restore() { this.restored++; }
    focus() { this.focused++; }
    on() {}
    static getAllWindows() { return state.windows; }
  }
  const electron = {
    app: {
      getPath: k => { if (k !== "userData") throw new Error("unexpected getPath(" + k + ")"); return state.userData; },
      setPath: (k, p) => { calls.push(["setPath", k, p]); if (k === "userData") state.userData = p; },
      whenReady: () => { calls.push(["whenReady"]); return ready ? (readyResolve(), readyPromise) : new Promise(() => {}); },
      on: (ev, fn) => { calls.push(["app.on", ev]); state.appEvents[ev] = fn; },
      exit: code => { calls.push(["exit", code]); state.exitCode = code; },
      quit: () => { calls.push(["quit"]); state.quit = true; },
      requestSingleInstanceLock: () => { calls.push(["requestSingleInstanceLock"]); return lock; }
    },
    BrowserWindow: FakeWindow,
    ipcMain: {
      handle: (ch, fn) => { calls.push(["handle", ch]); state.handlers[ch] = fn; },
      on: (ch, fn) => { calls.push(["on", ch]); state.listeners[ch] = fn; }
    },
    Menu: { setApplicationMenu() {}, buildFromTemplate: x => x },
    shell: { openExternal: u => { state.opened.push(u); }, showItemInFolder: p => { state.revealed.push(p); }, openPath: async p => { state.revealed.push(p); return ""; } },
    safeStorage: {
      isEncryptionAvailable: () => state.encryption,
      // Reversible stand-in for the Keychain-backed cipher.
      encryptString: s => Buffer.concat([Buffer.from("TESTENC:"), Buffer.from(s).map(b => b ^ 0x5a)]),
      decryptString: b => { if (b.slice(0, 8).toString() !== "TESTENC:") throw new Error("Error while decrypting the ciphertext provided to safeStorage.decryptString."); return Buffer.from(b.slice(8).map(x => x ^ 0x5a)).toString(); }
    }
  };
  class FakeAnthropic {
    constructor() { throw new Error("network is disabled in tests"); }
  }
  FakeAnthropic.AuthenticationError = class extends Error {};
  FakeAnthropic.RateLimitError = class extends Error {};
  FakeAnthropic.APIConnectionError = class extends Error {};

  const restoreWrites = guardWrites(writeRoot);
  if (t && typeof t.after === "function") t.after(restoreWrites);
  const origLoad = Module._load;
  const savedEnv = {};
  for (const [k, v] of Object.entries(env)) { savedEnv[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const origLog = console.log, origErr = console.error;
  state.log = [];
  console.log = (...a) => state.log.push(["log", a.join(" ")]);
  console.error = (...a) => state.log.push(["error", a.join(" ")]);
  Module._load = function (req, parent, isMain) {
    if (req === "electron") return electron;
    if (req === "@anthropic-ai/sdk") return FakeAnthropic;
    return origLoad.apply(this, arguments);
  };
  try { freshRequire(MAIN); }
  finally {
    Module._load = origLoad;
    console.log = origLog; console.error = origErr;
    for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  state.ready = readyPromise;
  state.restoreWrites = restoreWrites;
  return state;
}

module.exports = { loadMain, DESKTOP };
