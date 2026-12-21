// End-to-end UI check for the Phase 2 fixes (not part of the app or npm test).
//
// Runs the real desktop/app (index.html, core.js, app.js) in headless Chromium,
// with the real desktop/preload.js wired to the real main.js IPC handlers and
// storage.js (loaded with a fake Electron, as in the unit tests). Each scenario
// gets its own folder under desktop/.test-environment/. Synthetic data only;
// every request that is not file:// is aborted.
//
//   node audit/ui-check.js            all scenarios
//   node audit/ui-check.js U3         scenarios whose id starts with U3
//   SHOTS=dir node audit/ui-check.js  also save screenshots of key screens
"use strict";
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const DESKTOP = path.resolve(__dirname, "..", "desktop");
const { makeSandbox } = require(path.join(DESKTOP, "test/helpers/sandbox"));
const { loadMain } = require(path.join(DESKTOP, "test/helpers/load-main"));
const INDEX = "file://" + path.join(DESKTOP, "app", "index.html");
const PRELOAD = fs.readFileSync(path.join(DESKTOP, "preload.js"), "utf8");
const NOW = "2026-12-21T10:00:00+02:00";

const results = [];
let blocked = 0;
const rec = (id, ok, note, extra) => { results.push({ id, ok, note }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${note}${extra ? "  " + JSON.stringify(extra) : ""}`); };
const cleanups = [];

const good = (extra = {}) => ({
  v: 3, importedAt: "synthetic",
  groups: [{ id: "g1", name: "Group One" }, { id: "personal", name: "Work & savings" }], phaseMap: {}, projMap: {},
  projects: [
    { id: "core", name: "Core work", stage: "active", core: true, group: "personal", summary: "", phases: [{ id: "core-0", name: "Savings", note: "" }] },
    { id: "pA", name: "Alpha", stage: "active", core: false, group: "g1", summary: "", phases: [{ id: "pA-0", name: "Study", note: "STUDY_NOTE" }, { id: "pA-1", name: "Steps", note: "" }] },
    { id: "pB", name: "Beta", stage: "paper", core: false, group: "g1", summary: "", phases: [{ id: "pB-0", name: "Study", note: "" }, { id: "pB-1", name: "Steps", note: "" }] }
  ],
  tasks: [
    { id: "tA1", pid: "pA", phase: "pA-1", title: "Alpha next", status: "todo", priority: "", due: "2026-12-23", notes: "", kind: "task", doneAt: "" },
    { id: "tA2", pid: "pA", phase: "pA-1", title: "Alpha second", status: "todo", priority: "", due: "2026-12-28", notes: "", kind: "task", doneAt: "" },
    { id: "tB1", pid: "pB", phase: "pB-1", title: "Beta task", status: "todo", priority: "", due: "2026-12-22", notes: "", kind: "task", doneAt: "" }
  ],
  contacts: [{ id: "c1", pid: "pA", name: "Contact One", kind: "", area: "", phone: "", address: "", map: "", status: "new", follow: "", notes: "" }],
  reviews: [], fund: { goal: 240000, entries: [{ m: "2026-11", a: 12000 }] }, ...extra
});

let browser;
// files: { "data.json": text, "backups/data-...json": text }
// With testFolder: true the sandbox holds real/ (standing in for the real data
// folder) and test/ (passed in PROJECTS_TRACKER_TEST_DATA_DIR).
async function boot(id, files = {}, { now = NOW, testFolder = false } = {}) {
  const root = makeSandbox(null, "ui-" + id);
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = testFolder ? path.join(root, "real") : root;
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); }
  const env = testFolder ? { PROJECTS_TRACKER_TEST_DATA_DIR: path.join(root, "test") } : {};
  const main = loadMain(null, { userData: dir, writeRoot: root, env });
  main.restoreWrites(); // the browser needs to write its own temp files; main.js still only uses `dir`
  const ctx = await browser.newContext({ timezoneId: "Africa/Cairo", locale: "en-GB" });
  await ctx.route("**/*", r => { if (r.request().url().startsWith("file://")) return r.continue(); blocked++; return r.abort(); });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const syncCalls = [];
  await page.exposeFunction("__ptInvoke", (ch, ...a) => main.invoke(ch, ...a));
  await page.exposeFunction("__ptSendSyncLog", (ch, ...a) => { syncCalls.push(ch); return main.sendSync(ch, ...a); });
  // Run the real preload.js with a stand-in for Electron's contextBridge/ipcRenderer.
  // sendSync cannot be truly synchronous here: the call is recorded in the page
  // at once (window.__syncSent) and forwarded to main.js right after.
  await page.addInitScript({ content: `(() => {
    window.__syncSent = [];
    const fakeIpc = {
      invoke: (ch, ...a) => window.__ptInvoke(ch, ...a),
      sendSync: (ch, ...a) => { window.__syncSent.push([ch, ...a]); window.__ptSendSyncLog(ch, ...a); return { ok: true }; }
    };
    const fakeRequire = m => { if (m !== "electron") throw new Error("preload may only require electron"); return { contextBridge: { exposeInMainWorld: (k, v) => { window[k] = Object.freeze(v); } }, ipcRenderer: fakeIpc }; };
    (function (require, process) {
      ${PRELOAD}
    })(fakeRequire, { platform: "darwin" });
  })();` });
  await page.clock.setFixedTime(now);
  await page.goto(INDEX);
  await page.waitForTimeout(500);
  const file = rel => { try { return fs.readFileSync(path.join(dir, rel), "utf8"); } catch { return null; } };
  return { root, dir, main, ctx, page, errors, syncCalls, file, data: () => JSON.parse(file("data.json")) };
}
const visible = (page, sel) => page.locator(sel).isVisible();
async function shot(page, name) {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(process.env.SHOTS, name + ".png") });
}

const scenarios = {
  async "U1 damaged file shows recovery, writes nothing"() {
    const backup = JSON.stringify(good());
    const b = await boot("U1", { "data.json": "{\"v\":3,\"projects\":[", "backups/data-2026-12-20.json": backup, "backups/data-2026-12-19.json": "{nope" });
    await b.page.waitForTimeout(1200);
    const txt = await b.page.textContent("#recovery");
    await b.page.keyboard.press("Control+k"); await b.page.keyboard.press("Control+z"); // must do nothing
    await b.page.click('[data-r="reveal"]');
    await b.page.waitForTimeout(300);
    const files = fs.readdirSync(b.dir).sort();
    await shot(b.page, "recovery-damaged");
    rec("U1", (await visible(b.page, "#recovery")) && !(await visible(b.page, "#app")) && b.file("data.json") === "{\"v\":3,\"projects\":[" &&
      txt.includes("not valid JSON") && txt.includes("data-2026-12-20.json") && txt.includes("looks valid") && txt.includes("cannot be opened") &&
      files.some(f => f.startsWith("data.unreadable-")) && b.main.revealed.length === 1 && b.errors.length === 0,
      "recovery screen, file unchanged, exact copy kept, backups listed with validity, reveal works", { files, errors: b.errors });
    await b.ctx.close();
  },
  async "U2 newer format is not opened"() {
    const b = await boot("U2", { "data.json": JSON.stringify({ ...good(), v: 4 }) });
    const txt = await b.page.textContent("#recovery");
    rec("U2", txt.includes("newer version") && b.file("data.json") === JSON.stringify({ ...good(), v: 4 }), "v4 file: recovery screen, unchanged");
    await b.ctx.close();
  },
  async "U3 missing file with backups: explicit start-fresh only"() {
    const backup = JSON.stringify(good());
    const b = await boot("U3", { "backups/data-2026-12-20.json": backup });
    await b.page.waitForTimeout(800);
    const noFileYet = b.file("data.json") === null;
    await shot(b.page, "recovery-missing");
    await b.page.click('[data-r="fresh"]');
    await b.page.click('[data-r="fresh-yes"]');
    await b.page.waitForTimeout(800);
    const d = b.data();
    rec("U3", noFileYet && (await visible(b.page, "#app")) && d.importedAt === "sample data" && b.file("backups/data-2026-12-20.json") === backup,
      "no file is created until the user confirms; then sample data, backup untouched");
    await b.ctx.close();
  },
  async "U4 true first launch writes the sample data"() {
    const b = await boot("U4", {});
    await b.page.waitForTimeout(800);
    rec("U4", (await visible(b.page, "#app")) && b.data().importedAt === "sample data", "empty folder: app opens with sample data saved");
    await b.ctx.close();
  },
  async "U5 good file opens and is not rewritten at boot"() {
    const text = JSON.stringify(good({ customField: "kept" }), null, 1);
    const b = await boot("U5", { "data.json": text });
    await b.page.waitForTimeout(1200);
    rec("U5", (await visible(b.page, "#app")) && b.file("data.json") === text && !(await visible(b.page, "#recovery")) && b.errors.length === 0, "real data opens, byte-identical after boot");
    await b.ctx.close();
  },
  async "U6 test folder is labelled"() {
    const b = await boot("U6", { "data.json": "REAL DATA" }, { testFolder: true });
    await b.page.waitForTimeout(600);
    const label = await b.page.textContent("#store");
    await shot(b.page, "test-data-label");
    rec("U6", label.includes("TEST DATA") && fs.existsSync(path.join(b.root, "test", "data.json")) && b.file("data.json") === "REAL DATA" && fs.readdirSync(b.dir).length === 1,
      "sidebar shows TEST DATA; data went to the test folder; the stand-in real folder is untouched", { label: label.replace(/\s+/g, " ") });
    await b.ctx.close();
  }
};

(async () => {
  browser = await chromium.launch();
  const only = process.argv[2];
  for (const [name, fn] of Object.entries(scenarios)) {
    if (only && !name.startsWith(only)) continue;
    try { await fn(); } catch (e) { rec(name.split(" ")[0], false, "ERROR " + e.message.split("\n")[0]); }
  }
  await browser.close();
  for (const c of cleanups) c();
  rec("NET", blocked === 0, `no request left file:// (${blocked} blocked)`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
