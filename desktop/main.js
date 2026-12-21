const { app, BrowserWindow, ipcMain, Menu, shell, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const Anthropic = require("@anthropic-ai/sdk");

const dir = () => app.getPath("userData");
const dataFile = () => path.join(dir(), "data.json");
const keyFile = () => path.join(dir(), "key.bin");

function writeAtomic(file, data) {
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/* ---------- data file ---------- */
ipcMain.handle("store:load", () => {
  try { return fs.readFileSync(dataFile(), "utf8"); } catch { return null; }
});
ipcMain.handle("store:save", (_e, json) => {
  // keep one backup of the previous version per day
  try {
    const b = path.join(dir(), "backups");
    fs.mkdirSync(b, { recursive: true });
    const f = path.join(b, `data-${new Date().toISOString().slice(0, 10)}.json`);
    if (!fs.existsSync(f) && fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), f);
  } catch {}
  writeAtomic(dataFile(), json);
  return true;
});
ipcMain.handle("store:reveal", () => shell.showItemInFolder(dataFile()));
ipcMain.handle("open:url", (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

/* ---------- API key (encrypted with the macOS keychain) ---------- */
function readKey() {
  try {
    const buf = fs.readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString("utf8");
  } catch { return ""; }
}
ipcMain.handle("key:has", () => !!readKey());
ipcMain.handle("key:set", (_e, key) => {
  key = String(key || "").trim();
  if (!key) { try { fs.rmSync(keyFile()); } catch {} return false; }
  writeAtomic(keyFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key));
  return true;
});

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

ipcMain.handle("ai:ask", async (_e, { question, context, today }) => {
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
});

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

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }
  ]));
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
