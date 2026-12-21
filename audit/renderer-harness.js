// Isolated renderer harness: loads desktop/app/index.html in headless Chromium
// with a mock window.store that keeps "data.json" in this Node process' memory.
// Synthetic data only. All non-file:// network requests are aborted.
"use strict";
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const APP = path.resolve(process.argv[2]);
const INDEX = "file://" + path.join(APP, "index.html");
const OUT = path.join(__dirname, "renderer-results.json");
const NOW = "2026-12-21T10:00:00+02:00"; // fixed "now" in Africa/Cairo
const results = [];
const blocked = [];
const rec = (id, ok, note, extra) => { results.push({ id, ok, note, ...(extra ? { extra } : {}) }); console.log((ok ? "OBSERVED     " : "NOT OBSERVED ") + id + " - " + note + (extra ? "  " + JSON.stringify(extra) : "")); };

function baseData() {
  const ph = (pid, n, note = "") => ({ id: `${pid}-${n}`, name: n === 0 ? "Study" : "Steps", note });
  const task = (id, pid, phase, title, o = {}) => ({ id, pid, phase, title, status: "todo", priority: "", due: "", notes: "", kind: "task", doneAt: "", ...o });
  return {
    v: 3,
    groups: [{ id: "g1", name: "Group One" }, { id: "g2", name: "Group Two" }, { id: "personal", name: "Work & savings" }],
    phaseMap: {}, projMap: {},
    projects: [
      { id: "core", name: "Core work", stage: "active", core: true, group: "personal", summary: "", phases: [ph("core", 0)] },
      { id: "pA", name: "Alpha", stage: "active", core: false, group: "g1", summary: "SUMMARY_MK", customField: "UNKNOWN_FIELD_MK", phases: [ph("pA", 0, "STUDY_MK " + "x".repeat(2500)), ph("pA", 1)] },
      { id: "pB", name: "Beta", stage: "active", core: false, group: "g1", summary: "", phases: [ph("pB", 0, "B_STUDY_NOTE_ONLY_MK long feasibility notes"), ph("pB", 1)] },
      { id: "pC", name: "Gamma", stage: "paper", core: false, group: "g2", summary: "", phases: [ph("pC", 0), ph("pC", 1)] },
      { id: "pD", name: "Delta", stage: "parked", core: false, group: "g2", summary: "", phases: [ph("pD", 0), ph("pD", 1)] }
    ],
    tasks: [
      task("tCore", "core", "core-0", "Transfer", { due: "2026-12-21" }),
      task("tA1", "pA", "pA-1", "Alpha next", { due: "2026-12-23", notes: "TASK_NOTE_MK" }),
      task("tA2", "pA", "pA-1", "Alpha undated"),
      task("tB1", "pB", "pB-1", "Beta next", { due: "2026-12-22" }),
      task("tBg", "pB", "pB-1", "Beta gate", { kind: "gate" }),
      task("tC1", "pC", "pC-1", "Gamma task", { due: "2026-12-10" }),
      task("tCg", "pC", "pC-1", "Gamma gate: net must exceed X", { kind: "gate" }),
      task("tD1", "pD", "pD-1", "Delta overdue", { due: "2026-12-01" }),
      task("tDone7", "pA", "pA-1", "Done 7 days ago", { status: "done", doneAt: "2026-12-14" }),
      task("tDone8", "pA", "pA-1", "Done 8 days ago", { status: "done", doneAt: "2026-12-13" })
    ],
    contacts: [
      { id: "c1", pid: "pA", name: "CONTACT_NAME_MK", kind: "Supplier", area: "Area1", phone: "PHONE_MK", address: "ADDRESS_MK", map: "", status: "prices", follow: "2026-12-20", notes: "CONTACT_NOTE_MK" },
      { id: "c2", pid: "pB", name: "أحمد", kind: "", area: "", phone: "", address: "", map: "", status: "new", follow: "", notes: "" },
      { id: "c3", pid: "pA", name: "Other contact", kind: "", area: "Area1", phone: "", address: "", map: "", status: "visit", follow: "2026-12-28", notes: "" }
    ],
    reviews: [{ date: "2026-12-14", did: "REVIEW_MK", stuck: "", next: "" }],
    fund: { goal: 240000, entries: [{ m: "2026-10", a: 10000 }, { m: "2026-11", a: 12000 }] },
    importedAt: "synthetic"
  };
}

let browser;
async function boot(raw, o = {}) {
  const ctx = await browser.newContext({ timezoneId: "Africa/Cairo", locale: "en-GB" });
  await ctx.route("**/*", r => { const u = r.request().url(); if (u.startsWith("file://")) return r.continue(); blocked.push(u); return r.abort(); });
  const page = await ctx.newPage();
  const st = { raw, saves: [], asks: [], hasKey: true, askReply: { answer: "ok", tasks: [] }, loadThrows: !!o.loadThrows, errors: [], csp: [] };
  await page.exposeFunction("__ptLoad", () => { if (st.loadThrows) throw new Error("EIO synthetic read failure"); return st.raw; });
  await page.exposeFunction("__ptSave", j => { st.saves.push(j); st.raw = j; return true; });
  await page.exposeFunction("__ptAsk", p => { st.asks.push(p); return st.askReply; });
  await page.exposeFunction("__ptHasKey", () => st.hasKey);
  await page.exposeFunction("__ptCsp", d => { st.csp.push(d); });
  await page.addInitScript(() => {
    window.store = { load: () => window.__ptLoad(), save: j => window.__ptSave(j), reveal: async () => {}, open: async () => {}, hasKey: () => window.__ptHasKey(), setKey: async () => true, ask: p => window.__ptAsk(p), mac: true };
    document.addEventListener("securitypolicyviolation", e => window.__ptCsp(e.violatedDirective + " " + e.blockedURI));
  });
  await page.clock.setFixedTime(o.now || NOW);
  page.on("pageerror", e => st.errors.push(e.message));
  await page.goto(INDEX);
  await page.waitForTimeout(o.wait ?? 600);
  return { ctx, page, st, last: () => JSON.parse(st.raw) };
}
const nav = (page, v) => page.click(`#nav button[data-v="${v}"]`);
const settle = page => page.waitForTimeout(700);

const scenarios = {
  async S1_corrupt_json() {
    const { ctx, st, last } = await boot("{\"v\":3,\"projects\":[{\"id\":\"pA\",\"name\":\"USER_PROJECT_MK\"");
    const s = last();
    rec("S1", st.saves.length >= 1 && !st.raw.includes("USER_PROJECT_MK") && s.projects.some(p => p.name === "Weekend bakery stall"),
      "corrupt data.json -> app replaces it with seed data and saves it, with no error shown", { savesAtBoot: st.saves.length });
    await ctx.close();
  },
  async S2_empty_file() {
    const { ctx, st, last } = await boot("");
    rec("S2", st.saves.length >= 1 && last().importedAt === "sample data", "empty data.json -> seed written over it");
    await ctx.close();
  },
  async S3_load_throws() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()), { loadThrows: true });
    const label = await page.textContent("#store");
    rec("S3", st.saves.length >= 1 && last().importedAt === "sample data" && !label.includes("Couldn't"),
      "load failure -> error text is immediately replaced and seed is SAVED over the real file", { sidebarLabel: label.replace(/\s+/g, " ") });
    await ctx.close();
  },
  async S4_future_version() {
    const d = baseData(); d.v = 4;
    const { ctx, st, last } = await boot(JSON.stringify(d));
    const s = last();
    rec("S4a", st.saves.length >= 1 && !s.projects.some(p => p.id === "pA") && !JSON.stringify(s.contacts).includes("CONTACT_NAME_MK") && s.fund.entries.length === 2 && s.reviews.length === 1,
      "data with v:4 (e.g. after a downgrade) -> user projects/tasks/contacts replaced by seed; only reviews + fund entries kept", { projects: s.projects.map(p => p.id) });
    await ctx.close();
    const d2 = baseData(); d2.v = "3";
    const r2 = await boot(JSON.stringify(d2));
    rec("S4b", r2.st.saves.length >= 1 && !r2.last().projects.some(p => p.id === "pA"), "v:\"3\" (string) -> same data loss");
    await r2.ctx.close();
  },
  async S5_valid_control() {
    const raw = JSON.stringify(baseData());
    const { ctx, page, st } = await boot(raw);
    rec("S5", st.saves.length === 0 && st.raw === raw && st.errors.length === 0, "valid v3 file loads without being rewritten (control case)");
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pA"]'); await page.waitForTimeout(300);
    await page.click('[data-a="addPhase"]'); await page.fill("#x-v", "New step"); await page.click("#x-ok"); await settle(page);
    rec("S5b", JSON.parse(st.raw).projects.find(p => p.id === "pA").customField === "UNKNOWN_FIELD_MK", "unknown fields on records survive a normal save");
    await ctx.close();
  },
  async S6_undo_reverts_unrelated() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    await page.click('[data-ck="tA1"]'); await settle(page);            // snapshot taken here
    if (!(await page.locator("#ov").isHidden())) await page.click('[data-a="closeDlg"]');
    await nav(page, "fund"); await page.fill("#f-m", "2026-12"); await page.fill("#f-a", "5000"); await page.click("#f-add"); await settle(page);
    await nav(page, "today"); await page.click('[data-a="newTask"]'); await page.fill("#nt-t", "NEW_TASK_MK"); await page.click("#nt-ok"); await settle(page);
    const before = last();
    await nav(page, "review"); await page.waitForTimeout(200);
    await page.keyboard.press("Control+z"); await settle(page);
    const after = last();
    rec("S6", before.fund.entries.length === 3 && after.fund.entries.length === 2 && !after.tasks.some(t => t.title === "NEW_TASK_MK") && after.tasks.find(t => t.id === "tA1").status === "todo",
      "one Cmd+Z after unrelated work silently reverts a fund entry and a new task too (whole-state snapshot) and saves that",
      { fundBefore: before.fund.entries.length, fundAfter: after.fund.entries.length });
    await ctx.close();
  },
  async S7_pending_edit_lost() {
    const { ctx, page, st } = await boot(JSON.stringify(baseData()));
    await page.click('.it[data-sel="tA1"]'); await page.waitForTimeout(200);
    await page.fill("#t-notes", "PENDING_EDIT_MK");
    const immediately = st.raw.includes("PENDING_EDIT_MK");
    await ctx.close(); // like closing the window right after typing
    rec("S7", !immediately && !st.raw.includes("PENDING_EDIT_MK"), "edit typed less than ~650 ms before the window closes is never saved (no flush on close)");
    const r = await boot(JSON.stringify(baseData()));
    await r.page.click('.it[data-sel="tA1"]'); await r.page.waitForTimeout(200);
    await r.page.fill("#t-notes", "PENDING_EDIT_MK"); await r.page.waitForTimeout(900);
    rec("S7b", r.st.raw.includes("PENDING_EDIT_MK"), "control: same edit is saved if the window stays open ~1 s");
    await r.ctx.close();
  },
  async S8_delete_step_loses_study() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pB"]'); await page.waitForTimeout(300);
    await page.click('[data-a="delPhase"][data-f="pB-0"]'); await settle(page);
    const gone = !st.raw.includes("B_STUDY_NOTE_ONLY_MK");
    await page.click("#nav button[data-v=review]"); await page.keyboard.press("Control+z"); await settle(page);
    rec("S8", gone && !st.raw.includes("B_STUDY_NOTE_ONLY_MK"), "one click on a step's Delete removes its study notes: no confirmation, no undo");
    await ctx.close();
  },
  async S9_business_rules() {
    let { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pC"]'); await page.waitForTimeout(300);
    await page.selectOption("#dk-st", "active"); await page.waitForTimeout(400);
    const dlg = await page.textContent("#dlg");
    rec("S9a", dlg.includes("two active projects") && (st.raw ? JSON.parse(st.raw) : baseData()).projects.find(p => p.id === "pC").stage === "paper", "third active project is blocked in the UI path (setStage)");
    await ctx.close();
    const d = baseData(); d.projects.find(p => p.id === "pC").stage = "active";
    ({ ctx, page, st } = await boot(JSON.stringify(d)));
    await nav(page, "projects"); await page.waitForTimeout(300);
    const lim = await page.textContent(".lim");
    rec("S9b", lim.includes("3/2") && st.saves.length === 0, "a file with 3 active projects is accepted as-is (no validation at load)", { slotLabel: lim });
    await ctx.close();
    ({ ctx, page, st, last } = await boot(JSON.stringify(baseData())));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pA"]'); await page.waitForTimeout(300);
    await page.click('.tr[data-t="tA1"] .ti'); await page.waitForTimeout(300);
    await page.fill("#d-due", ""); await page.dispatchEvent("#d-due", "change"); await settle(page);
    const promptShown = !(await page.locator("#ov").isHidden());
    rec("S9c", !promptShown && last().tasks.find(t => t.id === "tA1").due === "", "clearing the only dated next step of an active project is allowed with no prompt");
    await ctx.close();
    const d3 = baseData(); d3.projects.find(p => p.id === "pB").stage = "parked";
    ({ ctx, page, st, last } = await boot(JSON.stringify(d3)));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pC"]'); await page.waitForTimeout(300);
    await page.selectOption("#dk-st", "active"); await settle(page);
    rec("S9d", last().projects.find(p => p.id === "pC").stage === "active", "Study -> Active directly, with an open gate task, is allowed (no stage order, no gate check)");
    await ctx.close();
  },
  async S10_assistant() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    st.askReply = { answer: "ok", tasks: [
      { project_id: "pA", title: "Valid one", due: "2027-01-05", why: "w" },
      { project_id: "pA", title: "Bad date", due: "2027-13-45", why: "w" },
      { project_id: "pA", title: "", due: "", why: "w" },
      { project_id: "pA", title: "Alpha next", due: "2026-12-23", why: "dup" },
      { project_id: "pD", title: "For parked", due: "", why: "w" },
      { project_id: "nope", title: "Unknown project", due: "", why: "w" },
      ...[1, 2, 3, 4].map(i => ({ project_id: "pB", title: "Extra " + i, due: "", why: "w" }))
    ] };
    await nav(page, "assistant"); await page.waitForTimeout(300);
    await page.fill("#ai-q", "q"); await page.press("#ai-q", "Enter"); await page.press("#ai-q", "Enter");
    await page.waitForSelector(".sug"); await page.waitForTimeout(300);
    const ctx0 = st.asks[0].context;
    const has = k => ctx0.includes(k);
    rec("S10a", st.asks.length === 2, "pressing Enter twice sends two paid requests (busy flag not checked on Enter)", { requests: st.asks.length });
    rec("S10b", true, "context sent for 'All my projects'", { contactName: has("CONTACT_NAME_MK"), phone: has("PHONE_MK"), contactNotes: has("CONTACT_NOTE_MK"), taskNotes: has("TASK_NOTE_MK"), summary: has("SUMMARY_MK"), studyNotes: has("STUDY_MK"), reviews: has("REVIEW_MK"), fundTotal: has("\"saved_egp\":22000"), parkedProject: has("Delta"), bytes: ctx0.length });
    const savesBefore = st.saves.length;
    const shown = await page.locator(".sug").count();
    rec("S10c", savesBefore === 0, "suggestions are not saved until the user clicks", { suggestionsShown: shown });
    await page.click('[data-a="addAllSug"]'); await settle(page);
    const t = last().tasks, added = t.filter(x => x.notes && x.notes.startsWith("From Claude"));
    rec("S10d", true, "after 'Add all'", { added: added.length, invalidDateKept: added.some(x => x.due === "2027-13-45"), emptyTitleAdded: added.some(x => x.title === ""), duplicateAdded: t.filter(x => x.title === "Alpha next").length, parkedTargetAdded: added.some(x => x.pid === "pD"), unknownProjectDropped: !t.some(x => x.title === "Unknown project") });
    await page.selectOption("#ai-p", "pA"); await page.fill("#ai-q", "q2"); await page.press("#ai-q", "Enter"); await page.waitForTimeout(500);
    const c1 = st.asks[st.asks.length - 1].context;
    rec("S10e", true, "context sent for one project", { taskNotes: c1.includes("TASK_NOTE_MK"), reviews: c1.includes("REVIEW_MK"), fund: c1.includes("saved_egp"), otherProjects: c1.includes("Beta"), studyCharsSent: (c1.match(/STUDY_MK x+/) || [""])[0].length });
    await ctx.close();
  },
  async S11_search_arabic() {
    const { ctx, page } = await boot(JSON.stringify(baseData()));
    await page.keyboard.press("Control+k"); await page.fill("#q", "احمد"); await page.waitForTimeout(400);
    const noHamza = (await page.textContent("#lp-body")).includes("أحمد");
    await page.fill("#q", "أحمد"); await page.waitForTimeout(400);
    const exact = (await page.textContent("#lp-body")).includes("أحمد");
    rec("S11", exact && !noHamza, "search 'احمد' does not find 'أحمد' (no Arabic normalization); exact spelling works");
    await ctx.close();
  },
  async S12_dates() {
    const mk = (dues) => { const d = baseData(); d.tasks = dues.map((due, i) => ({ id: "d" + i, pid: "pA", phase: "pA-1", title: "Due " + due, status: "todo", priority: "", due, notes: "", kind: "task", doneAt: "" })); d.contacts = []; return d; };
    const counts = async page => page.$$eval("#lp-body .sec-h", hs => Object.fromEntries(hs.map(h => { const t = h.textContent.replace(/[\u200e\u200f]/g, "").replace(/\s+/g, " ").trim(); const m = t.match(/^(.*?)\s*·\s*(\d+)/); return m ? [m[1].trim(), +m[2]] : [t, null]; })));
    const cases = [
      ["DST start eve (Cairo)", "2026-04-23T23:30:00+02:00", ["2026-04-22", "2026-04-23", "2026-04-24", "2026-04-30", "2026-05-01"], { Overdue: 1, Today: 1, "Next 7 days": 2 }],
      ["DST end night (Cairo)", "2026-10-29T23:30:00+03:00", ["2026-10-28", "2026-10-29", "2026-10-30", "2026-11-05", "2026-11-06"], { Overdue: 1, Today: 1, "Next 7 days": 2 }],
      ["year boundary", "2026-12-31T23:30:00+02:00", ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-07", "2027-01-08"], { Overdue: 1, Today: 1, "Next 7 days": 2 }],
      ["just after midnight local (22:30Z)", "2026-12-22T00:30:00+02:00", ["2026-12-21", "2026-12-22", "2026-12-23"], { Overdue: 1, Today: 1, "Next 7 days": 1 }]
    ];
    for (const [name, now, dues, exp] of cases) {
      const { ctx, page } = await boot(JSON.stringify(mk(dues)), { now });
      const c = await counts(page);
      const tomorrow = await page.$$eval("#lp-body .it .tm", els => els.map(e => e.textContent));
      const ok = Object.entries(exp).every(([k, v]) => c[k] === v);
      rec("S12 " + name, ok, "Today buckets match local calendar dates", { counts: c, chips: tomorrow });
      await ctx.close();
    }
    const { ctx, page } = await boot(JSON.stringify(mk(["2026-12-22"])), { now: "2026-12-21T23:59:50+02:00" });
    const h0 = await page.textContent("main h1");
    await page.clock.setFixedTime("2026-12-22T00:00:40+02:00"); await page.waitForTimeout(1200);
    const h1 = await page.textContent("main h1");
    rec("S12 midnight", h0 === h1, "an open window keeps showing yesterday's Today view after midnight until the next click", { before: h0, after: h1 });
    await ctx.close();
  },
  async S13_fund() {
    const d = baseData(); d.fund.entries = [{ m: "2026-10", a: "5000" }, { m: "2026-11", a: 3000 }];
    let { ctx, page } = await boot(JSON.stringify(d));
    await nav(page, "fund"); await page.waitForTimeout(300);
    const big = await page.textContent(".big");
    rec("S13a", !big.startsWith("8,000"), "an amount stored as a string (external edit/import) breaks the total by string concatenation", { shownTotal: big });
    await ctx.close();
    let r = await boot(JSON.stringify(baseData()));
    await nav(r.page, "fund"); await r.page.fill("#f-m", "2026-11"); await r.page.fill("#f-a", "1"); await r.page.click("#f-add"); await settle(r.page);
    await r.page.keyboard.press("Control+z"); await settle(r.page);
    rec("S13b", r.last().fund.entries.find(e => e.m === "2026-11").a === 1, "re-logging an existing month overwrites the amount with no confirmation and no undo");
    await r.ctx.close();
  },
  async S14_xss_csp() {
    const d = baseData();
    const pB = d.projects.find(p => p.id === "pB");
    pB.name = '<img src=x onerror="window.__xss=1">';
    const evilId = 'x" onmouseover="window.__xss=2" data-z="';
    pB.id = evilId; d.tasks.filter(t => t.pid === "pB").forEach(t => t.pid = evilId);
    const { ctx, page, st } = await boot(JSON.stringify(d));
    const injectedAttr = await page.evaluate(() => !!document.querySelector("#side-active [onmouseover]"));
    const imgTag = await page.evaluate(() => !!document.querySelector("#side-active img"));
    if (injectedAttr) await page.hover("#side-active [onmouseover]");
    await page.waitForTimeout(300);
    const xss = await page.evaluate(() => window.__xss);
    rec("S14", injectedAttr && !imgTag && xss === undefined, "names are escaped; an id containing a quote DOES inject an attribute, but CSP blocks the inline handler", { attributeInjected: injectedAttr, cspViolations: st.csp.length, executed: xss ?? null });
    await ctx.close();
  },
  async S16_review_window() {
    const { ctx, page } = await boot(JSON.stringify(baseData()));
    await nav(page, "review"); await page.waitForTimeout(300);
    const txt = await page.textContent("main");
    rec("S16", txt.includes("Done 8 days ago") === false && txt.includes("Done 7 days ago"), "'Done in the last 7 days' covers today plus the 7 previous days (8 calendar days)");
    await ctx.close();
  },
  async S17_new_project_unsaved() {
    const { ctx, page, st } = await boot(JSON.stringify(baseData()));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-a="newProject"]'); await page.fill("#np-n", "NEWPROJ_MK"); await page.click('#np-st [data-st="active"]'); await page.click("#np-ok"); await settle(page);
    const visible = (await page.textContent("body")).includes("NEWPROJ_MK");
    rec("S17", visible && !(st.raw || "").includes("NEWPROJ_MK"), "new project created as Active while slots are full is shown but NOT saved until some later edit");
    await ctx.close();
  },
  async S19_contact_status() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    const before = baseData();
    await nav(page, "contacts"); await page.waitForTimeout(300);
    await page.click('.it[data-sel="c1"]'); await page.waitForTimeout(300);
    await page.selectOption("#dk-st", "signed"); await settle(page);
    const s = last();
    const strip = x => JSON.stringify({ ...x, contacts: x.contacts.filter(c => c.id !== "c1") });
    rec("S19", s.contacts.find(c => c.id === "c1").follow === "" && strip(s) === strip(before), "status -> Signed clears the follow-up date; no other record changes", { follow: s.contacts.find(c => c.id === "c1").follow });
    await ctx.close();
  },
  async S20_delete_project_cascade() {
    const { ctx, page, st, last } = await boot(JSON.stringify(baseData()));
    await nav(page, "projects"); await page.waitForTimeout(300);
    await page.click('[data-open="pA"]'); await page.waitForTimeout(300);
    await page.click('[data-a="pmenu"]'); await page.click('#dlg button:has-text("Delete project")'); await settle(page);
    const s1 = last();
    await page.click('[data-ck="tB1"]'); await settle(page);
    if (!(await page.locator("#ov").isHidden())) await page.click('[data-a="closeDlg"]');
    await nav(page, "review"); await page.keyboard.press("Control+z"); await settle(page);
    const s2 = last();
    rec("S20", !s1.projects.some(p => p.id === "pA") && !s1.contacts.some(c => c.pid === "pA") && !s2.projects.some(p => p.id === "pA"),
      "Delete project removes its tasks AND contacts in one click (no confirmation); after any later done-toggle it can no longer be undone",
      { contactsRemoved: 2, tasksRemoved: baseData().tasks.filter(t => t.pid === "pA").length });
    await ctx.close();
  },
  async S22_partial_structure() {
    const { ctx, page, st } = await boot(JSON.stringify({ v: 3, projects: [], groups: [] }));
    rec("S22", st.errors.length > 0 && st.saves.length === 0, "v3 file missing arrays -> app crashes on boot (blank UI) but does not overwrite the file", { error: st.errors[0] });
    await ctx.close();
  },
  async S15_performance() {
    const d = baseData();
    const P = 80, T = 6000, C = 1500;
    d.projects = d.projects.slice(0, 1).concat(Array.from({ length: P }, (_, i) => ({ id: "p" + i, name: "مشروع تجريبي " + i, stage: i < 2 ? "active" : ["idea", "paper", "trial", "parked"][i % 4], core: false, group: i % 2 ? "g1" : "g2", summary: "وصف ".repeat(40), phases: [{ id: `p${i}-0`, name: "الدراسة", note: "ملاحظة ".repeat(300) }, { id: `p${i}-1`, name: "الخطوات", note: "" }] })));
    d.tasks = Array.from({ length: T }, (_, i) => ({ id: "t" + i, pid: "p" + (i % P), phase: `p${i % P}-1`, title: "مهمة رقم " + i, status: i % 3 ? "todo" : "done", priority: "", due: i % 2 ? `2026-12-${String(1 + (i % 28)).padStart(2, "0")}` : "", notes: "نص ".repeat(30), kind: "task", doneAt: i % 3 ? "" : "2026-12-01" }));
    d.contacts = Array.from({ length: C }, (_, i) => ({ id: "c" + i, pid: "p" + (i % P), name: "جهة " + i, kind: "", area: "منطقة " + (i % 5), phone: "", address: "", map: "", status: "new", follow: "", notes: "" }));
    const raw = JSON.stringify(d);
    const t0 = Date.now();
    const { ctx, page, st } = await boot(raw, { wait: 0 });
    await page.waitForSelector("#lp-body .it"); const bootMs = Date.now() - t0;
    const toggleMs = await page.evaluate(() => { const el = document.querySelector("#lp-body [data-ck]"); const s = performance.now(); el.click(); return performance.now() - s; });
    await nav(page, "projects"); const boardMs = await page.evaluate(() => { const s = performance.now(); document.querySelector('#nav button[data-v="projects"]').click(); return performance.now() - s; });
    const searchMs = await page.evaluate(async () => { const q = document.getElementById("q"); document.getElementById("lp-q").hidden = false; const s = performance.now(); q.value = "مهمة رقم 59"; q.dispatchEvent(new Event("input")); await new Promise(r => setTimeout(r, 200)); return performance.now() - s - 150; });
    const stringifyMs = await page.evaluate(r => { const o = JSON.parse(r); const s = performance.now(); JSON.stringify(o, null, 1); return performance.now() - s; }, raw);
    rec("S15", true, "synthetic large dataset timings (headless Chromium, this container)", { projects: P, tasks: T, contacts: C, fileKB: Math.round(raw.length / 1024), bootToListMs: bootMs, toggleRenderMs: Math.round(toggleMs), boardRenderMs: Math.round(boardMs), searchMs: Math.round(searchMs), stringifyMs: Math.round(stringifyMs) });
    await ctx.close();
  }
};

(async () => {
  browser = await chromium.launch();
  const only = process.argv[3];
  for (const [name, fn] of Object.entries(scenarios)) {
    if (only && !name.startsWith(only)) continue;
    try { await fn(); } catch (e) { rec(name, false, "HARNESS ERROR: " + e.message.split("\n")[0]); }
  }
  await browser.close();
  rec("NET", blocked.length === 0, "no network request left file:// during the run", { blocked: blocked.length });
  fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
})();
