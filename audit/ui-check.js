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
      on: () => {},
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
  // The app opens on Focus. Note that, then go to Today, where most checks start.
  const openedOn = await page.locator('#nav button[aria-current="true"]').getAttribute("data-v").catch(() => null);
  if (await page.locator("#app").isVisible() && await page.locator('#nav button[data-v="today"]').isVisible()) { await page.click('#nav button[data-v="today"]'); await page.waitForTimeout(150); }
  const file = rel => { try { return fs.readFileSync(path.join(dir, rel), "utf8"); } catch { return null; } };
  return { root, dir, main, ctx, page, errors, syncCalls, file, openedOn, data: () => JSON.parse(file("data.json")) };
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
  },
  async "U7 undo never reverts later, unrelated work"() {
    const b = await boot("U7", { "data.json": JSON.stringify(good()) });
    await b.page.click('[data-ck="tA1"]'); await b.page.waitForTimeout(400);       // undoable change
    const undoShown = await b.page.locator('#toast [data-a="undo"]').count();
    if (await visible(b.page, "#ov")) await b.page.click('[data-a="closeDlg"]');
    await b.page.click('#nav button[data-v="fund"]');
    await b.page.fill("#f-m", "2026-12"); await b.page.fill("#f-a", "5000"); await b.page.click("#f-add"); await b.page.waitForTimeout(400);
    await b.page.click('#nav button[data-v="review"]');
    await b.page.keyboard.press("Control+z"); await b.page.waitForTimeout(600);   // undoes the fund entry, the latest change
    await b.page.keyboard.press("Control+z"); await b.page.waitForTimeout(600);   // only one level: nothing more
    const d = b.data();
    rec("U7", undoShown === 1 && d.fund.entries.length === 1 && d.tasks.find(t => t.id === "tA1").status === "done",
      "Cmd+Z undoes only the latest change (the fund entry); the earlier task stays done", { fund: d.fund.entries.length, tA1: d.tasks.find(t => t.id === "tA1").status });
    await b.ctx.close();
  },
  async "U8 undo reverts exactly the last change"() {
    const b = await boot("U8", { "data.json": JSON.stringify(good()) });
    await b.page.click('[data-ck="tA2"]'); await b.page.waitForTimeout(400);
    if (await visible(b.page, "#ov")) await b.page.click('[data-a="closeDlg"]');
    await b.page.click('#nav button[data-v="review"]');
    await b.page.keyboard.press("Control+z"); await b.page.waitForTimeout(600);
    const d = b.data();
    rec("U8", d.tasks.find(t => t.id === "tA2").status === "todo" && d.tasks.find(t => t.id === "tA2").doneAt === "" && JSON.stringify(d) === JSON.stringify(good()),
      "mark done then Cmd+Z: data identical to before");
    await b.ctx.close();
  },
  async "U9 deleting a project can be undone right away, with its tasks and contacts"() {
    const b = await boot("U9", { "data.json": JSON.stringify(good()) });
    await b.page.click('#nav button[data-v="projects"]'); await b.page.waitForTimeout(300);
    await b.page.click('[data-open="pA"]'); await b.page.waitForTimeout(300);
    await b.page.click('[data-a="pmenu"]'); await b.page.click('#dlg button:has-text("Delete project")'); await b.page.waitForTimeout(300);
    const askedFirst = b.data().projects.some(p => p.id === "pA") && await b.page.isVisible("#cf-ok");
    const c = await b.page.$('#dlg [name="dp-c"][value="delete"]'); if (c) await c.check();
    await b.page.click("#cf-ok"); await b.page.waitForTimeout(500);
    const deleted = askedFirst && !b.data().projects.some(p => p.id === "pA");
    await b.page.click('#toast [data-a="undo"]'); await b.page.waitForTimeout(600);
    rec("U9", deleted && JSON.stringify(b.data()) === JSON.stringify(good()), "asks first; project, its tasks and its contact all come back");
    await b.ctx.close();
  },
  async "U10 a new project is saved even when the active slots are full"() {
    const full = good(); full.projects.find(p => p.id === "pB").stage = "active";
    const b = await boot("U10", { "data.json": JSON.stringify(full) });
    await b.page.click('#nav button[data-v="projects"]'); await b.page.waitForTimeout(300);
    await b.page.click('[data-a="newProject"]'); await b.page.fill("#np-n", "Third one");
    await b.page.click('#np-st [data-st="active"]'); await b.page.click("#np-ok"); await b.page.waitForTimeout(600);
    const limitShown = (await b.page.textContent("#dlg")).includes("two active projects");
    const p = b.data().projects.find(x => x.name === "Third one");
    rec("U10", limitShown && p && p.stage === "idea", "limit dialog shown; the project is saved as Idea", { saved: !!p, stage: p && p.stage });
    await b.ctx.close();
  },
  async "U11 closing right after typing keeps the text"() {
    const b = await boot("U11", { "data.json": JSON.stringify(good()) });
    await b.page.click('.it[data-sel="tA1"]'); await b.page.waitForTimeout(300);
    await b.page.fill("#t-notes", "TYPED_JUST_BEFORE_CLOSE");
    // What the window does when it is closed: run beforeunload. Checked at once, before any timer.
    const sent = await b.page.evaluate(() => { window.dispatchEvent(new Event("beforeunload")); return window.__syncSent.map(([ch, json]) => [ch, json.includes("TYPED_JUST_BEFORE_CLOSE")]); });
    await b.page.waitForTimeout(200);
    rec("U11", sent.length === 1 && sent[0][0] === "store:save-sync" && sent[0][1] && b.file("data.json").includes("TYPED_JUST_BEFORE_CLOSE"),
      "beforeunload sends one synchronous save containing the text; it reaches data.json", { sent });
    await b.ctx.close();
  },
  async "U12 a field that saves on change is committed on close"() {
    const b = await boot("U12", { "data.json": JSON.stringify(good()) });
    await b.page.click('#nav button[data-v="contacts"]'); await b.page.waitForTimeout(300);
    await b.page.click('.it[data-sel="c1"]'); await b.page.waitForTimeout(300);
    await b.page.click("#c-ph"); await b.page.keyboard.type("0100 000 0000"); // still focused, no change event yet
    await b.page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
    await b.page.waitForTimeout(300);
    rec("U12", b.data().contacts.find(c => c.id === "c1").phone === "0100 000 0000", "phone typed without leaving the field is saved on close");
    await b.ctx.close();
  },
  async "U13 switching to another app saves at once"() {
    const b = await boot("U13", { "data.json": JSON.stringify(good()) });
    await b.page.click('.it[data-sel="tA1"]'); await b.page.waitForTimeout(300);
    await b.page.fill("#t-title", "Renamed on blur");
    await b.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await b.page.waitForTimeout(120); // well under the old 650 ms
    const title = b.data().tasks.find(t => t.id === "tA1").title;
    const listShows = (await b.page.textContent("#lp-body")).includes("Renamed on blur");
    rec("U13", title === "Renamed on blur" && listShows, "window blur writes within ~0.1 s and refreshes the list", { title });
    await b.ctx.close();
  },
  async "U14 closing with nothing pending writes nothing"() {
    const text = JSON.stringify(good(), null, 1);
    const b = await boot("U14", { "data.json": text });
    const sent = await b.page.evaluate(() => { window.dispatchEvent(new Event("beforeunload")); return window.__syncSent.length; });
    await b.page.waitForTimeout(200);
    rec("U14", sent === 0 && b.file("data.json") === text, "no pending change: no write, file byte-identical");
    await b.ctx.close();
  },
  async "U15 every screen works and every changed field still saves"() {
    const b = await boot("U15", { "data.json": JSON.stringify(good()) });
    const P = b.page, wait = ms => P.waitForTimeout(ms);
    // Today -> task details
    await P.click('.it[data-sel="tA1"]'); await wait(200);
    await P.fill("#t-title", "T title edited"); await P.fill("#t-notes", "T notes edited"); await wait(700);
    // Projects: board, table, list, project page
    await P.click('#nav button[data-v="projects"]'); await wait(200);
    await P.click('[data-a="pmode"][data-m="table"]'); await wait(150);
    await P.click('[data-a="pmode"][data-m="board"]'); await wait(150);
    await P.click('[data-open="pA"]'); await wait(200);
    await P.fill("#p-name", "Alpha edited"); await P.fill("#p-sum", "Summary edited"); await wait(700);
    // Drawer from the project page
    await P.click('.tr[data-t="tA2"] .ti'); await wait(200);
    await P.fill("#d-title", "D title edited"); await P.fill("#d-notes", "D notes edited"); await wait(900);
    await P.click('[data-a="closeDrawer"]');
    // Contacts
    await P.click('#nav button[data-v="contacts"]'); await wait(200);
    await P.click('.it[data-sel="c1"]'); await wait(200);
    await P.fill("#c-name", "Contact edited"); await P.fill("#c-notes", "C notes edited"); await wait(700);
    // Review, fund, assistant, search
    await P.click('#nav button[data-v="review"]'); await wait(150);
    await P.fill("#rv-did", "Review draft"); await wait(400);
    await P.click('#nav button[data-v="fund"]'); await wait(150);
    const noAssistant = (await P.locator('#nav button[data-v="assistant"]').count()) === 0; // removed with the API key
    // Focus, the opening screen: one card per project being executed; Done works from it
    await P.click('#nav button[data-v="focus"]'); await wait(200);
    const focusOk = b.openedOn === "focus" && (await P.locator(".fo .fc").count()) >= 1 && (await P.locator(".fo").innerText()).includes("On your stage");
    await P.keyboard.press("Control+k"); await P.keyboard.type("edited"); await wait(400);
    const found = await P.textContent("#lp-body");
    const d = b.data();
    const t1 = d.tasks.find(t => t.id === "tA1"), t2 = d.tasks.find(t => t.id === "tA2"), pA = d.projects.find(p => p.id === "pA"), c1 = d.contacts[0];
    const ok = t1.title === "T title edited" && t1.notes === "T notes edited" && pA.name === "Alpha edited" && pA.summary === "Summary edited" &&
      t2.title === "D title edited" && t2.notes === "D notes edited" && c1.name === "Contact edited" && c1.notes === "C notes edited" &&
      d.reviewDraft.did === "Review draft" && found.includes("Alpha edited") && noAssistant && focusOk && b.errors.length === 0;
    rec("U15", ok, "the app opens on Focus, every screen renders, the Assistant is gone; all 8 changed text fields save after their pause; search finds the edits; no page errors", { errors: b.errors });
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
