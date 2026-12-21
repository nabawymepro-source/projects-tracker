const { app, BrowserWindow, ipcMain, Menu, shell, safeStorage, Notification } = require("electron");
const path = require("path");
const fs = require("fs");
const Anthropic = require("@anthropic-ai/sdk");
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
  ipcMain.handle("open:url", (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle("app:info", () => ({ testMode }));

  /* ---------- API key (encrypted with the macOS keychain) ---------- */
  ipcMain.handle("key:has", () => !!readKey());
  ipcMain.handle("key:set", (_e, key) => storage.writeKey(dir(), safeStorage, key));

  ipcMain.handle("ai:ask", askClaude);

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
const readKey = () => storage.readKey(dir(), safeStorage);

/* ---------- Claude ---------- */
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer", "tasks"],
  properties: {
    answer: { type: "string" },
    tasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["project_id", "title", "due", "why"],
        properties: {
          project_id: { type: "string" },
          title: { type: "string" },
          due: { type: "string" },
          why: { type: "string" }
        }
      }
    }
  }
};
const SYSTEM = `You are the planning assistant inside a personal project manager used by one person in Egypt.
They run several side projects at once next to their main job and savings plan, and move each project from idea, to study on paper, to a small trial, to active execution, or park it.
House rules they chose: at most two active projects besides "work & savings"; every active project always has one dated next step; spend no money before a project's gate conditions are met; a weekly review asks what they did, where they got stuck, and the next step.
Answer in Egyptian Arabic, plainly and briefly, like a practical friend who knows small business and farming in Egypt. Use the numbers and notes in the data; say when a number is an estimate. Never invent facts about people, prices or laws that are not in the data; say what to check instead.
When you suggest work, put each concrete step in "tasks": a small action that can be finished in a day or two, with the project_id from the data, a due date as YYYY-MM-DD (or "" if timing is open), and one short line in "why". Suggest at most 7 tasks, none that already exist. Put everything else in "answer" as plain text with short lines, no markdown tables.`;

async function askClaude(_e, { question, context, today }) {
  const apiKey = readKey();
  if (!apiKey) return { error: "nokey" };
  const client = new Anthropic({ apiKey });
  try {
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `Today is ${today}.\n\nMy data (JSON):\n${context}\n\nMy request:\n${question}` }]
    });
    if (res.stop_reason === "refusal") return { error: "refusal" };
    const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
    try { return JSON.parse(text); } catch { return { answer: text, tasks: [] }; }
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { error: "badkey" };
    if (err instanceof Anthropic.RateLimitError) return { error: "rate" };
    if (err instanceof Anthropic.APIConnectionError) return { error: "offline" };
    return { error: "other", message: String(err && err.message || err) };
  }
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
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

function start() {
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
