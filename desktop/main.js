const { app, BrowserWindow, ipcMain, Menu, shell, Notification } = require("electron");
const path = require("path");
const fs = require("fs");
const storage = require("./storage");
const { TEST_DIR_ENV, resolveTestDataDir } = require("./paths");
const { classifyData, morningSummary } = require("./app/core.js");

const dir = () => app.getPath("userData");

/* ---------- data folder ---------- */
// The real data lives in userData (~/Library/Application Support/Projects Tracker).
// PROJECTS_TRACKER_TEST_DATA_DIR points the app at an isolated test folder
// instead (rules in paths.js). If that request is unsafe, the app does not
// start at all rather than fall back to the real folder.
let testMode = false;
function chooseDataFolder() {
  const requested = process.env[TEST_DIR_ENV];
  if (requested === undefined || requested === "") return true;
  try {
    const testDir = resolveTestDataDir(requested, app.getPath("userData"));
    app.setPath("userData", testDir);
    testMode = true;
    console.log(`[Projects Tracker] TEST MODE: data folder is ${testDir}`);
    return true;
  } catch (err) {
    console.error(`[Projects Tracker] ${err.message} Not starting, so the real data folder is not used.`);
    app.exit(78);
    return false;
  }
}

/* ---------- data file ---------- */
// Saving stays off until a load finds readable data, or a true first launch.
// If the file could not be opened safely it stays off, so nothing can
// overwrite it, until the user fixes it and restarts.
let saveAllowed = false, bootProblem = null;

function loadAtBoot() {
  const r = storage.loadForBoot(dir());
  saveAllowed = r.status === "ready" || r.status === "first-run";
  bootProblem = r.status === "blocked" ? r.problem : null;
  return r;
}
function saveIfAllowed(json) {
  if (!saveAllowed) throw new Error("Saving is turned off because the data file could not be opened safely.");
  return storage.saveData(dir(), json);
}
// Only when data.json is missing (not damaged) may the user choose to start
// with sample data; nothing existing is overwritten by that.
function startFresh() {
  if (saveAllowed || !bootProblem || bootProblem.kind !== "missing" || fs.existsSync(storage.files(dir()).data)) return false;
  saveAllowed = true; bootProblem = null;
  return true;
}
function revealDataFolder() {
  const f = storage.files(dir());
  if (fs.existsSync(f.data)) shell.showItemInFolder(f.data); else shell.openPath(f.dir);
}

function registerIpc() {
  /* ---------- data file ---------- */
  ipcMain.handle("store:load", () => loadAtBoot());
  ipcMain.handle("store:save", (_e, json) => saveIfAllowed(json));
  // The window calls this synchronously while closing; it must always answer.
  ipcMain.on("store:save-sync", (e, json) => {
    try { saveIfAllowed(json); e.returnValue = { ok: true }; }
    catch (err) { e.returnValue = { ok: false, error: String((err && err.message) || err) }; }
  });
  ipcMain.handle("store:start-fresh", () => startFresh());
  ipcMain.handle("store:reveal", () => revealDataFolder());
  ipcMain.handle("store:backups", () => storage.listBackups(dir(), 60));
  ipcMain.handle("store:restore", (_e, rel) => {
    const r = storage.restoreBackup(dir(), rel);
    saveAllowed = true; bootProblem = null;
    return r;
  });
  ipcMain.handle("open:url", (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle("app:info", () => ({ testMode }));

  /* ---------- morning reminder ---------- */
  ipcMain.handle("reminder:test", () => { const r = readReminderData(); if (!r) return { ok: false }; return { ok: showReminder(r.summary) }; });
  ipcMain.handle("app:login-item", (_e, on) => {
    if (typeof on === "boolean") app.setLoginItemSettings({ openAtLogin: on });
    return !!app.getLoginItemSettings().openAtLogin;
  });
}

/* ---------- morning reminder ---------- */
// Once a day, at the time chosen in Settings, a notification lists today's
// steps, overdue work, trials that ended and follow-ups. It only reads
// data.json; the date it last ran is kept in reminder.json. The app has to be
// running (closing the window on a Mac keeps it running); Settings can also
// make it open at login.
const pad2 = n => String(n).padStart(2, "0");
const localDay = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const count = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function readReminderData(now = new Date()) {
  let text; try { text = fs.readFileSync(storage.files(dir()).data, "utf8"); } catch { return null; }
  const c = classifyData(text); if (!c.ok) return null;
  return { settings: (c.data.settings || {}).reminder || null, summary: morningSummary(c.data, localDay(now)) };
}
function showReminder(s) {
  if (!Notification || !Notification.isSupported()) return false;
  const head = [s.today && count(s.today, "step") + " today", s.late && `${s.late} overdue`, s.trialsEnded && count(s.trialsEnded, "trial") + " to decide", s.follow && count(s.follow, "follow-up")].filter(Boolean);
  const title = s.empty ? "Nothing planned for today" : `Today: ${head.join(", ")}`;
  const body = [...(s.empty ? ["Open the Week to give your projects a step."] : s.lines), s.noNext ? `${count(s.noNext, "project")} without a next step` : ""].filter(Boolean).join("\n");
  const n = new Notification({ title, body });
  n.on("click", openToday);
  n.show();
  return true;
}
function openToday() {
  const w = BrowserWindow.getAllWindows()[0];
  if (!w) { app.whenReady().then(createWindow); return; } // a new window opens on Today
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
  w.webContents.send("nav:go", "today");
}
function reminderTick(now = new Date()) {
  try {
    const r = readReminderData(now);
    if (!r || !r.settings || !r.settings.on) return;
    const [h, m] = String(r.settings.time || "08:00").split(":").map(Number);
    const at = new Date(now); at.setHours(h || 0, m || 0, 0, 0);
    // From the chosen time until six hours later, at most once a day.
    if (now < at || now - at > 6 * 3600e3) return;
    const stateFile = path.join(dir(), "reminder.json"), day = localDay(now);
    let st = {}; try { st = JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch {}
    if (st.lastShown === day) return;
    storage.writeDurable(dir(), stateFile, JSON.stringify({ lastShown: day }));
    showReminder(r.summary);
  } catch (err) { console.error("[Projects Tracker] reminder:", err.message); }
}

/* ---------- window ---------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 760, minHeight: 560,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#f0eee9",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true }
  });
  win.loadFile(path.join(__dirname, "app", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  // Only the app's own page may load in this window. Dropping a file on the
  // window used to open that file in place of the app.
  const page = require("url").pathToFileURL(path.join(__dirname, "app", "index.html")).href;
  win.webContents.on("will-navigate", (e, url) => {
    if (url.split(/[?#]/)[0] === page) return;
    e.preventDefault();
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
}

function start() {
  // The assistant and its Anthropic API key were removed; delete a key file
  // left by an earlier version so no key stays on the Mac.
  storage.removeOldKey(dir());
  registerIpc();
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }
    ]));
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
    setTimeout(reminderTick, 10000).unref?.();
    setInterval(reminderTick, 60000).unref?.();
  });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}

// One running copy per data folder. A second copy (for example npm start
// while the installed app is open) would keep its own copy of the data in
// memory and overwrite the other's saves. Electron keeps this lock in the
// userData folder, so it is taken after the data folder is chosen: a test copy
// can run next to the real app, two copies on the same data cannot.
function takeSingleInstanceLock() {
  if (!app.requestSingleInstanceLock()) {
    console.log("[Projects Tracker] Already running with this data folder; this copy quits.");
    app.quit();
    return false;
  }
  app.on("second-instance", () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
    else app.whenReady().then(createWindow);
  });
  return true;
}

if (chooseDataFolder() && takeSingleInstanceLock()) start();
