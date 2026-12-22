"use strict";
{
/* ================= helpers ================= */
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => iso(new Date());
const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d || 1); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
const days = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const fd = s => s ? pd(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: pd(s).getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) : "";
const fdl = s => pd(s).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fm = s => pd(s).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const num = n => Math.round(n).toLocaleString("en-US");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const N = s => `<bdi dir="auto">${esc(s)}</bdi>`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const plural = (n, w) => num(n) + " " + w + (n === 1 ? "" : "s");
const I = (id, cls = "") => `<svg class="${cls}"><use href="#${id}"/></svg>`;

const STAGES = [["idea", "Idea"], ["paper", "Study"], ["trial", "Small trial"], ["active", "Active"], ["parked", "Parked"]];
const SN = Object.fromEntries(STAGES);
const STATUSES = [["todo", "To do"], ["doing", "In progress"], ["blocked", "Blocked"], ["onhold", "On hold"], ["done", "Done"]];
const STN = Object.fromEntries(STATUSES);
const STC = { todo: "c-idea", doing: "c-trial", blocked: "c-late", onhold: "c-parked", done: "c-green" };
const PRIS = [["", "No priority"], ["urgent", "Urgent"], ["high", "High"], ["normal", "Normal"], ["low", "Low"]];
const CST = [["new", "Not called"], ["noanswer", "No answer"], ["prices", "Got prices"], ["visit", "Interested – visit"], ["agreed", "Agreed in principle"], ["signed", "Signed"], ["declined", "Declined"]];
const CSN = Object.fromEntries(CST);
const CSC = { new: "c-idea", noanswer: "c-paper", prices: "c-trial", visit: "c-trial", agreed: "c-active", signed: "c-green", declined: "c-parked" };
const GICON = { agri: "i-leaf", tech: "i-code", personal: "i-brief" };
const MAX = 2;

/* ================= state ================= */
let S = null, fileOn = false, wt;
let dirty = false; // changes not yet handed to the main process
function save() {
  if (undoSlot.noteChange()) hideUndoToast(); // a newer change: the older one can no longer be undone
  if (!window.store) { try { localStorage.setItem("pt-v2", JSON.stringify(S)); } catch {} return; }
  if (!fileOn) return;
  dirty = true;
  clearTimeout(wt);
  wt = setTimeout(writeNow, 250);
}
// A failed save stays visible (bar at the top, red status in the sidebar)
// and is retried every few seconds until one succeeds. Each save carries the
// whole data, so only the result of the latest one matters.
let saveErr = null, savedAt = null, saveSeq = 0, inflight = 0, retryT;
function writeNow() {
  clearTimeout(wt); wt = null;
  if (!dirty || !fileOn || !window.store) return;
  dirty = false;
  const n = ++saveSeq; inflight++;
  window.store.save(JSON.stringify(S, null, 1)).then(() => {
    inflight--;
    if (n === saveSeq) { savedAt = new Date(); setSaveError(null); }
  }, e => {
    inflight--; dirty = true;
    if (n === saveSeq) setSaveError(saveReason(e));
  });
}
// Turns the error from the main process into a sentence for the user.
function saveReason(e) {
  const m = String((e && e.message) || e || "").replace(/^Error invoking remote method '[^']*': /, "").replace(/^(Error: )+/, "");
  const code = (/\b(ENOSPC|EDQUOT|EACCES|EPERM|EROFS|EIO|EBUSY|ENOENT)\b/.exec(m) || [])[1];
  return ({ ENOSPC: "The disk is full", EDQUOT: "The disk is full", EACCES: "The app is not allowed to write to its data folder", EPERM: "The app is not allowed to write to its data folder",
    EROFS: "The disk is read-only", EIO: "The disk could not be written to", EBUSY: "The data file is busy", ENOENT: "The data folder could not be found" })[code] || m.replace(/\.$/, "") || "The data file could not be written";
}
function setSaveError(msg) {
  const was = saveErr; saveErr = msg;
  clearTimeout(retryT);
  if (msg) retryT = setTimeout(() => { if (saveErr) { dirty = true; writeNow(); } }, 8000);
  if (was !== msg || !msg) renderSaveState();
  if (was && !msg) toast("Saved. Your changes are on this Mac again.");
}
function renderSaveState() {
  const bar = $("savebar");
  bar.hidden = !saveErr;
  if (saveErr) bar.innerHTML = `<div><b>Your latest changes are not saved.</b> ${esc(saveErr)}. The app keeps trying; leave it open.</div>
    <div class="row"><button class="pill sm" data-a="saveRetry">Try again now</button><button class="b" data-a="reveal">Show data file</button></div>`;
  setStoreLabel(storeInfo);
}
// Fields wait ~0.4 s before applying what was typed (see createDeferredEdits).
const edits = PTCore.createDeferredEdits();
// When the window closes: commit the focused field, apply waiting edits and
// write synchronously, so closing right after typing loses nothing.
// Returns false only when there are changes that could not be written.
function saveBeforeClose() {
  if (!S || !fileOn || !window.store || !window.store.saveNow) return true;
  const el = document.activeElement;
  if (el && el !== document.body && typeof el.blur === "function") el.blur(); // fires "change" on edited inputs
  edits.flush();
  if (!dirty && !inflight && !saveErr) return true;
  clearTimeout(wt); wt = null;
  const r = window.store.saveNow(JSON.stringify(S, null, 1));
  if (r && r.ok) { dirty = false; saveSeq++; savedAt = new Date(); if (saveErr) setSaveError(null); return true; }
  dirty = true; setSaveError(saveReason(r && r.error));
  return false;
}
// While changes cannot be written, closing the window (or quitting) is held
// back and the user is asked; "Close without saving" lets it go.
let closeAnyway = false;
addEventListener("beforeunload", e => {
  if (saveBeforeClose() || closeAnyway) return;
  e.preventDefault(); e.returnValue = false; // keeps the window open
  setTimeout(closeBlockedDlg, 0);
});
addEventListener("pagehide", saveBeforeClose);
// A new day (after midnight, or after the Mac wakes up): redraw so Today,
// Week and every "late" label use the new date. Waits while something is
// being typed, so a field is never redrawn under the cursor.
let shownDay = today();
function checkNewDay() {
  if (!S || today() === shownDay) return;
  const el = document.activeElement;
  if (!$("ov").hidden || (el && el.matches && el.matches("input, textarea, select, [contenteditable]"))) return; // try again in a minute
  shownDay = today(); render();
}
setInterval(checkNewDay, 60000);
addEventListener("focus", checkNewDay);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkNewDay(); });
// Files dragged onto the window are ignored (the app has nothing to drop
// them into); the main process also refuses to open them in the window.
for (const ev of ["dragover", "drop"]) addEventListener(ev, e => { if (e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files")) { e.preventDefault(); if (ev === "drop") toast("Files can't be added to Projects Tracker."); } });
function closeBlockedDlg() {
  dlg(`<h3>Your latest changes could not be saved</h3>
    <p>${esc(saveErr || "The data file could not be written")}. The window stays open so they are not lost.</p>
    <p class="small muted">${savedAt ? `Everything up to ${savedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} is saved. ` : ""}Free some disk space or check the data folder, then try again. Closing without saving loses only the changes since the last save.</p>
    <div class="row"><button class="pill" id="cb-retry">Try saving again</button><button class="b" data-a="closeDlg">Keep the window open</button><button class="b danger" id="cb-close">Close without saving</button></div>`);
  $("cb-retry").onclick = () => { if (saveBeforeClose()) { closeDlg(); toast("Saved. You can close the window now."); } else closeBlockedDlg(); };
  $("cb-close").onclick = () => { closeAnyway = true; closeDlg(); window.close(); };
}
// Switching to another app: apply waiting edits and write now.
addEventListener("blur", () => { if (S) { edits.flush({ refresh: true }); writeNow(); } });
document.addEventListener("visibilitychange", () => { if (document.hidden && S) { edits.flush({ refresh: true }); writeNow(); } });
// Undo reverts only the most recent modification. snap() runs right before
// an undoable change (done/undone, deletions); any later save empties it.
const undoSlot = PTCore.createUndoSlot();
function snap(what) { edits.flush(); undoSlot.take(S, what); }
function undo() {
  edits.flush(); // a waiting edit is newer than the undoable change, so it empties the slot
  const prev = undoSlot.restore(); if (!prev) return;
  S = prev; save(); render(); closeDrawer(); hideToast();
}

const P = id => S.projects.find(p => p.id === id);
const T = id => S.tasks.find(t => t.id === id);
const C = id => S.contacts.find(c => c.id === id);
const G = id => (S.groups || []).find(g => g.id === id);
const grp = p => p.group || "personal";
const stg = p => p.core ? "active" : p.stage;
const openT = () => S.tasks.filter(t => t.status !== "done");
const isLive = p => !!p && (p.core || p.stage === "active");
const actives = () => S.projects.filter(p => p.stage === "active" && !p.core);
const notParked = id => P(id)?.stage !== "parked";
const pr = t => ({ urgent: 0, high: 1, normal: 2, low: 3 }[t.priority] ?? 4);
// The step that moves a project forward: its earliest dated open task that is
// not blocked or on hold.
function nextStep(p) {
  return S.tasks.filter(t => t.pid === p.id && t.due && !["done", "blocked", "onhold"].includes(t.status)).sort((a, b) => a.due.localeCompare(b.due))[0] || null;
}
// Projects being executed: active ones (including work & savings) and small trials.
const inMotion = p => isLive(p) || p?.stage === "trial";
// Latest sign of progress: a task done, or the project changing stage.
function lastProgress(p) {
  let last = p.stageAt || "";
  for (const t of S.tasks) if (t.pid === p.id) {
    if (t.doneAt && t.doneAt > last) last = t.doneAt;
    for (const x of t.checklist || []) if (x.doneAt && x.doneAt > last) last = x.doneAt;
  }
  for (const r of (p.trial && p.trial.results) || []) if (r.date > last) last = r.date;
  return last || null;
}
// A small trial: what is tested, the number that means success, the most to
// spend, and its dates. p.trial = { goal, target, unit, budget, start, end,
// results: [{ date, value, spent, note }] }. Finished trials move to
// p.trialHistory with the decision taken.
function trialStats(p) {
  const tr = p && p.trial; if (!tr) return null;
  const res = tr.results || [];
  const got = res.reduce((n, r) => n + (Number(r.value) || 0), 0), spent = res.reduce((n, r) => n + (Number(r.spent) || 0), 0);
  const left = tr.end ? days(today(), tr.end) : null;
  return { tr, got, spent, left, ended: left !== null && left < 0, pct: tr.target ? Math.min(100, got / tr.target * 100) : 0,
    reached: tr.target ? got >= tr.target : null, over: tr.budget ? spent > tr.budget : false, bpct: tr.budget ? Math.min(100, spent / tr.budget * 100) : 0 };
}
// One line of trial numbers, as HTML. Each part is isolated so an Arabic unit
// never reorders the numbers around it.
function trialLine(p) {
  const x = trialStats(p); if (!x) return "";
  const { tr } = x, unit = tr.unit ? ` ${N(tr.unit)}` : "";
  const parts = [tr.target ? `${num(x.got)} of ${num(tr.target)}${unit}` : `${num(x.got)}${unit}`,
    tr.budget ? `${num(x.spent)} of ${num(tr.budget)} EGP spent` : x.spent ? `${num(x.spent)} EGP spent` : "",
    x.left === null ? "" : x.left > 1 ? `${plural(x.left, "day")} left` : x.left === 1 ? "ends tomorrow" : x.left === 0 ? "ends today" : `ended ${plural(-x.left, "day")} ago`];
  return parts.filter(Boolean).map(t => `<bdi dir="ltr">${t}</bdi>`).join(" · ");
}
// Moves the current trial into the project's history with its outcome.
function archiveTrial(p, outcome) {
  const { decisionNote, ...tr } = p.trial;
  const x = trialStats(p);
  p.trialHistory = [...(p.trialHistory || []), { ...tr, got: x.got, spent: x.spent, outcome, note: decisionNote || "", decidedAt: today() }];
  p.trial = null;
}
const OUTCOME = { scale: "Scaled up to active", adjust: "Adjusted, new trial", stop: "Stopped and parked", moved: "Stage changed", merged: "Moved into another project" };

// Money per project: p.money = { estimate, spend: [{ id, date, amount, note, override }] }.
// Money spent in small trials counts too, so nothing is entered twice.
function projectMoney(p) {
  const own = (p.money?.spend || []).reduce((n, x) => n + (Number(x.amount) || 0), 0);
  const trial = (trialStats(p)?.spent || 0) + (p.trialHistory || []).reduce((n, h) => n + (Number(h.spent) || 0), 0);
  const est = p.money?.estimate ?? null, spent = own + trial;
  return { est, spent, own, trial, left: est !== null ? est - spent : null, pct: est ? Math.min(100, spent / est * 100) : 0, over: est !== null && spent > est };
}
const openGates = p => S.tasks.filter(t => t.pid === p.id && t.kind === "gate" && t.status !== "done");
function moneyCard(p) {
  if (p.core || p.stage === "parked" && !p.money) return "";
  const m = projectMoney(p), list = (p.money?.spend || []).slice(-3).reverse(), gates = openGates(p);
  if (m.est === null && !m.spent && p.stage === "idea") return "";
  return `<div class="trc mc"><div class="trc-h"><b>Money</b>${m.over ? `<span class="chip late">Over the estimate</span>` : gates.length ? `<span class="chip gate">${plural(gates.length, "open gate")}</span>` : ""}</div>
    <div class="trm"><span>${m.est !== null ? `${num(m.spent)} of ${num(m.est)} EGP spent` : `${num(m.spent)} EGP spent`}</span>${m.est ? `<span class="meter ${m.over ? "over" : ""}"><i style="width:${m.pct}%"></i></span>` : ""}</div>
    <p class="small muted">${m.est === null ? "No estimated cost yet." : m.left >= 0 ? `${num(m.left)} EGP left of the estimate.` : `${num(-m.left)} EGP over the estimate.`}${m.trial ? ` Includes ${num(m.trial)} EGP spent in small trials.` : ""}</p>
    ${list.length ? `<ul class="trl">${list.map(x => `<li dir="auto"><span class="muted">${esc(fd(x.date))}</span> <bdi dir="ltr">${num(x.amount)} EGP</bdi>${x.note ? ` · ${esc(x.note)}` : ""}${x.override ? ` · <span class="c-late">spent before the gates: ${esc(x.override)}</span>` : ""}</li>`).join("")}</ul>` : ""}
    <div class="xa"><button class="pill sm" data-a="spendLog" data-pid="${esc(p.id)}">Log spending</button><button class="b sm g" data-a="spendEst" data-pid="${esc(p.id)}">${m.est === null ? "Set the estimated cost" : "Edit the estimate"}</button></div></div>`;
}
function estimateDlg(p) {
  dlg(`<h3>Estimated cost</h3><p class="muted">${N(p.name)}</p>
    <label for="me-v">What the project will need before it pays for itself (EGP)</label><input id="me-v" type="number" min="0" step="500" value="${esc(p.money?.estimate ?? "")}">
    <p class="small muted">Leave it empty to remove the estimate. The study notes are a good place for the breakdown.</p>
    <div class="row"><button class="pill" id="me-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("me-ok").onclick = () => {
    const v = $("me-v").value, n = v === "" ? null : Number(v);
    if (n !== null && !(n >= 0)) return;
    p.money = { spend: [], ...(p.money || {}), estimate: n }; save(); closeDlg(); render();
  };
}
// Spending is the moment the "no money before the gates" rule matters, so open
// gates are shown and spending anyway needs a ticked box and a reason.
function spendDlg(p) {
  const gates = openGates(p);
  dlg(`<h3>Log spending</h3><p class="muted">${N(p.name)}</p>
    ${gates.length ? `<div class="warn">Your rule is to spend no money before a project's gates are passed. ${N(p.name)} still has ${plural(gates.length, "open gate")}:<ul class="gl">${gates.map(g => `<li dir="auto">${esc(g.title)}</li>`).join("")}</ul></div>` : ""}
    <div class="fields" style="grid-template-columns:1fr 1fr">
      <div><label for="ms-a">Amount (EGP)</label><input id="ms-a" type="number" min="0" step="any"></div>
      <div><label for="ms-d">Date</label><input id="ms-d" type="date" value="${today()}"></div>
      <div style="grid-column:span 2"><label for="ms-n">What for</label><input id="ms-n" dir="auto" placeholder="مثلا: عربون المكان، أول دفعة كتاكيت"></div></div>
    ${gates.length ? `<label class="pl"><input type="checkbox" id="ms-ok-gates">I decided to spend before the gates are passed</label><input id="ms-why" dir="auto" placeholder="Why, in one line" style="width:100%;margin-top:6px">` : ""}
    <div class="warn" id="ms-err" hidden></div>
    <div class="row"><button class="pill" id="ms-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("ms-ok").onclick = () => {
    const amount = Number($("ms-a").value), note = $("ms-n").value.trim(), date = $("ms-d").value || today();
    const err = m => { $("ms-err").hidden = false; $("ms-err").textContent = m; };
    if (!(amount > 0)) return err("Enter the amount you spent.");
    let override = "";
    if (gates.length) {
      if (!$("ms-ok-gates").checked) return err("Tick the box if you decided to spend before the gates are passed.");
      override = $("ms-why").value.trim();
      if (!override) return err("Write why you are spending before the gates.");
    }
    snap("log spending");
    p.money = { estimate: null, spend: [], ...(p.money || {}) };
    p.money.spend = [...p.money.spend, { id: uid(), date, amount, note, ...(override ? { override } : {}) }];
    save(); closeDlg(); render();
    const m = projectMoney(p);
    toast(m.over ? `Over the estimate: ${num(m.spent)} of ${num(m.est)} EGP` : `${num(amount)} EGP logged`, true);
  };
}

// Days since the last sign of progress, or null if none is recorded.
function idleDays(p) { const last = lastProgress(p); return last ? days(last, today()) : null; }
// Ideas and studies waiting for a decision: nothing planned, or untouched for 30+ days.
function needsDecision() {
  const out = [];
  for (const p of S.projects) {
    if (p.core || p.stage === "parked" || inMotion(p)) continue;
    const idle = idleDays(p), open = S.tasks.some(x => x.pid === p.id && x.status !== "done");
    if (!open || (idle !== null && idle >= 30)) out.push({ p, idle, open });
  }
  return out.sort((a, b) => (b.idle ?? 1e6) - (a.idle ?? 1e6));
}
function firstOpen(p) {
  for (const f of p.phases) { const t = S.tasks.find(t => t.pid === p.id && t.phase === f.id && t.status !== "done"); if (t) return t; }
  return null;
}
// Small steps inside a task: t.checklist = [{ id, text, done, doneAt }].
const clCount = t => { const c = t.checklist || []; return { n: c.length, done: c.filter(x => x.done).length }; };
const clNext = t => (t.checklist || []).find(x => !x.done) || null;
function checklistHtml(t) {
  const c = t.checklist || [], { n, done } = clCount(t);
  const rtl = /[\u0600-\u06FF]/.test(t.title + c.map(x => x.text).join("")) ? "rtl" : "ltr";
  return `<div class="cl" data-clt="${esc(t.id)}" dir="${rtl}"><div class="cl-h" dir="ltr">Small steps${n ? ` <span class="n">${num(done)}/${num(n)}</span>` : ""}</div>
    ${c.map(x => `<div class="cl-i ${x.done ? "done" : ""}"><label><input type="checkbox" data-cli="${esc(x.id)}" ${x.done ? "checked" : ""}><span dir="auto">${esc(x.text)}</span></label><button class="cl-x" data-clx="${esc(x.id)}" title="Remove this small step" aria-label="Remove">✕</button></div>`).join("")}
    <input class="cl-add" data-cladd="${esc(t.id)}" dir="auto" placeholder="${n ? "Add another small step" : "Break it into small steps you can finish in an hour"} (Enter)">
    ${n && done === n && t.status !== "done" ? `<div class="cl-all">All small steps are done. <button class="pill sm" data-a="doneT" data-id="${esc(t.id)}">Mark the task done</button></div>` : ""}</div>`;
}
// Redraws whichever view shows the task, keeping focus in the add field.
function clRefresh(t, focusAdd) {
  render(); if (drawerId === t.id) openDrawer(t.id);
  if (focusAdd) document.querySelector(`[data-cladd="${CSS.escape(t.id)}"]`)?.focus();
}
document.addEventListener("change", e => {
  if (!S) return;
  const c = e.target.closest?.("[data-cli]"); if (!c) return;
  const t = T(c.closest("[data-clt]").dataset.clt), x = (t?.checklist || []).find(i => i.id === c.dataset.cli); if (!x) return;
  x.done = c.checked; x.doneAt = c.checked ? today() : ""; save(); clRefresh(t);
});
document.addEventListener("click", e => {
  if (!S) return;
  const b = e.target.closest?.("[data-clx]"); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const t = T(b.closest("[data-clt]").dataset.clt); if (!t) return;
  snap("remove small step"); t.checklist = (t.checklist || []).filter(i => i.id !== b.dataset.clx); save(); clRefresh(t); toast("Small step removed", true);
});
document.addEventListener("keydown", e => {
  if (!S || e.key !== "Enter") return;
  const a = e.target.closest?.("[data-cladd]"); if (!a || !a.value.trim()) return;
  e.preventDefault();
  const t = T(a.dataset.cladd); if (!t) return;
  t.checklist = [...(t.checklist || []), { id: uid(), text: a.value.trim(), done: false, doneAt: "" }]; save(); clRefresh(t, true);
});
function dueInfo(due) {
  if (!due) return null;
  const n = days(today(), due);
  if (n < 0) return { c: "late", t: plural(-n, "day") + " late", s: `${-n}d late` };
  if (n === 0) return { c: "today", t: "Today", s: "Today" };
  if (n === 1) return { c: "", t: "Tomorrow", s: "Tomorrow" };
  if (n < 7) return { c: "", t: pd(due).toLocaleDateString("en-GB", { weekday: "long" }) + ", " + fd(due), s: pd(due).toLocaleDateString("en-GB", { weekday: "short" }) };
  return { c: "", t: fd(due), s: fd(due) };
}
function autosize(el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; }

/* ================= routing ================= */
const LIST = ["today", "projects", "contacts", "search"];
let view = "focus", sel = { today: null, projects: null, contacts: null, search: null };
let pTab = "all", pGroup = "", tTab = "all", cTab = "all", cProj = "", order = [];
let fold = { parked: true, nodate: true }, expanded = {}, earlier = {}, showDone = {};
function go(v, s) { view = v; if (s !== undefined) sel[v] = s; closeDrawer(); render(); $("main").scrollTop = 0; }
function openProject(pid) { go("projects", pid); }
function rList() { ({ today: lToday, projects: lProjects, contacts: lContacts, search: lSearch })[view](); }
function render() {
  const lv = LIST.includes(view) && !overviewOn();
  document.body.classList.toggle("nolist", !lv);
  for (const b of document.querySelectorAll(".nav button")) b.setAttribute("aria-current", b.dataset.v === view);
  $("dock").hidden = true; $("dock").innerHTML = ""; $("bar").outerHTML = `<div class="bar" id="bar"></div>`;
  if (overviewOn()) rOverview();
  else if (lv) { rList(); rDetail(); }
  else ({ focus: rFocus, week: rWeek, review: rReview, fund: rFund })[view]();
  rSide();
  for (const el of document.querySelectorAll("textarea.eh")) autosize(el);
}
function setBar(html) { $("bar").outerHTML = `<div class="bar" id="bar">${html}</div>`; }
function rDetail() {
  const s = sel[view];
  if (view === "projects") { const p = P(s) || P(order[0]); if (p) { sel.projects = p.id; return dProject(p); } }
  if (view === "today") { const t = T(s); if (t) return dTask(t); return dOverview(); }
  if (view === "contacts") { const c = C(s) || C(order[0]); if (c) { sel.contacts = c.id; return dContact(c); } }
  if (view === "search" && s) { const [k, id] = s.split(":"); if (k === "p" && P(id)) return dProject(P(id)); if (k === "t" && T(id)) return dTask(T(id)); if (k === "c" && C(id)) return dContact(C(id)); }
  $("main").innerHTML = `<div class="empty" style="padding-top:60px;text-align:center">Pick something on the left.</div>`;
}
function navBar(extra = "") {
  const i = order.indexOf(sel[view]);
  setBar(`${extra}${order.length ? `<span class="pos">${i >= 0 ? num(i + 1) : "–"} of ${num(order.length)}</span><button class="ib" data-a="prev" title="Previous">${I("i-left")}</button><button class="ib" data-a="next" title="Next">${I("i-chev")}</button>` : ""}`);
}
function step(d) {
  if (!order.length) return;
  const i = order.indexOf(sel[view]);
  sel[view] = order[Math.max(0, Math.min(order.length - 1, (i < 0 ? 0 : i + d)))];
  closeDrawer(); render();
  document.querySelector(`.it[aria-current=true]`)?.scrollIntoView({ block: "nearest" });
}

/* ================= sidebar ================= */
function rSide() {
  const t = today(), live = openT().filter(x => notParked(x.pid)), late = live.filter(x => x.due && x.due <= t).length;
  $("c-today").textContent = late || ""; $("c-today").className = "cnt" + (live.some(x => x.due && x.due < t) ? " late" : "");
  const fu = S.contacts.filter(c => c.follow && c.follow <= t && notParked(c.pid) && !["signed", "declined"].includes(c.status)).length;
  $("c-contacts").textContent = fu || "";
  $("side-groups").innerHTML = (S.groups || []).map(g => `<button class="si" data-g="${g.id}" aria-current="${view === "projects" && pGroup === g.id}">${I(GICON[g.id] || "i-brief")}<span class="t">${N(g.name)}</span><span class="k">${num(S.projects.filter(p => grp(p) === g.id).length)}</span></button>`).join("");
  $("side-active").innerHTML = S.projects.filter(isLive).map(p => {
    const ns = nextStep(p), d = ns && dueInfo(ns.due);
    return `<button class="si" data-go="${p.id}" aria-current="${view === "projects" && sel.projects === p.id && !pGroup}"><span class="ring ${p.core ? "dot c-active" : "spin"}" style="margin:0 2px"></span><span class="tt"><span class="t">${N(p.name)}</span><span class="sub ${!ns || d.c === "late" ? "late" : ""}">${ns ? esc(d.t) : "Needs a next step"}</span></span></button>`;
  }).join("");
}
$("side").addEventListener("click", e => {
  const g = e.target.closest("[data-g]"); if (g) { pGroup = pGroup === g.dataset.g && view === "projects" ? "" : g.dataset.g; sel.projects = null; if (pMode === "list") pMode = lastOverview; return go("projects"); }
  const a = e.target.closest("[data-go]"); if (a) { pGroup = ""; if (pMode !== "list") { lastOverview = pMode; pMode = "list"; } return openProject(a.dataset.go); }
  const n = e.target.closest(".nav button"); if (n) { if (n.dataset.v === "projects") { pGroup = ""; pMode = lastOverview; } go(n.dataset.v, n.dataset.v === "today" ? null : undefined); }
});

/* ================= list items ================= */
const sec = (key, title, n, body, collapsible = true) => {
  const f = collapsible && fold[key];
  return `<div class="sec"><button class="sec-h" data-fold="${esc(key)}"><bdi dir="auto">${esc(title)}</bdi>&lrm; <span class="n">· ${num(n)}</span>${collapsible ? I(f ? "i-chev" : "i-down") : ""}</button>${f ? "" : body}</div>`;
};
function pItem(p, k = "p") {
  const ns = nextStep(p) || firstOpen(p), d = ns && dueInfo(ns.due), st = stg(p), id = k === "p" ? p.id : "p:" + p.id;
  return `<div class="it" data-sel="${esc(id)}" aria-current="${sel[view] === id}"><span class="ring c-${st} ${isLive(p) ? "dot" : ""}"></span><div class="bd">
    <div class="l1"><span class="ti" dir="auto">${esc(p.name)}</span>${d ? `<span class="tm ${d.c === "late" ? "late" : ""}">${esc(d.s)}</span>` : ""}</div>
    <div class="l2"><span class="c-${st}">${p.core ? "Core" : SN[st]}</span><span>·</span><span class="x">${ns ? N(ns.title) : "No open tasks"}</span></div></div></div>`;
}
function tItem(t, k = "t") {
  const d = dueInfo(t.due), p = P(t.pid), id = k === "t" ? t.id : "t:" + t.id;
  return `<div class="it" data-sel="${esc(id)}" aria-current="${sel[view] === id}"><input type="checkbox" class="ck" data-ck="${esc(t.id)}" ${t.status === "done" ? "checked" : ""} aria-label="Done"><div class="bd">
    <div class="l1"><span class="ti" dir="auto">${esc(t.title)}</span>${d ? `<span class="tm ${d.c === "late" ? "late" : ""}">${esc(d.s)}</span>` : ""}</div>
    <div class="l2"><span class="x c-${p ? stg(p) : "idea"}">${N(p ? p.name : "")}</span>${t.kind === "gate" ? `<span class="chip gate">Gate</span>` : ""}${t.status !== "todo" && t.status !== "done" ? `<span class="${STC[t.status]}">${STN[t.status]}</span>` : ""}${clCount(t).n ? `<span>${num(clCount(t).done)}/${num(clCount(t).n)}</span>` : ""}</div></div></div>`;
}
// Signed and Declined contacts keep their follow-up date, but it is no longer due.
const openFollow = c => c.follow && !["signed", "declined"].includes(c.status) ? c.follow : "";
function cItem(c, k = "c") {
  const id = k === "c" ? c.id : "c:" + c.id, late = c.follow && c.follow < today() && !["signed", "declined"].includes(c.status);
  return `<div class="it" data-sel="${esc(id)}" aria-current="${sel[view] === id}"><span class="ring ${CSC[c.status]} ${c.status === "signed" ? "dot" : ""}"></span><div class="bd">
    <div class="l1"><span class="ti" dir="auto">${esc(c.name)}</span>${openFollow(c) ? `<span class="tm ${late ? "late" : ""}">${esc(fd(c.follow))}</span>` : ""}</div>
    <div class="l2"><span class="${CSC[c.status]}">${CSN[c.status]}</span>${c.kind ? `<span>·</span><span class="x">${N(c.kind)}</span>` : ""}</div></div></div>`;
}
function lHead(icon, title) { $("lp-ic").setAttribute("href", "#" + icon); $("lp-t").textContent = title; }
const tabs = (cur, act, list, extra = "") => `<div class="tabs">${list.map(([k, n]) => `<button data-a="${act}" data-k="${k}" aria-pressed="${cur === k}">${n}</button>`).join("")}${extra}</div>`;

$("lp-body").addEventListener("click", e => {
  if (e.target.closest("[data-ck],select")) return;
  const f = e.target.closest("[data-fold]"); if (f) { fold[f.dataset.fold] = !fold[f.dataset.fold]; render(); return; }
  const it = e.target.closest("[data-sel]"); if (it) { sel[view] = it.dataset.sel; closeDrawer(); render(); $("main").scrollTop = 0; }
});

/* ================= PROJECTS OVERVIEW (board / table) ================= */
let pMode = "board", lastOverview = "board";
const overviewOn = () => view === "projects" && pMode !== "list";
function pStats(p) {
  const ts = S.tasks.filter(t => t.pid === p.id), dn = ts.filter(t => t.status === "done").length;
  return { ts, dn, pc: ts.length ? Math.round(dn / ts.length * 100) : 0, late: ts.filter(t => t.status !== "done" && t.due && t.due < today()).length,
    gates: ts.filter(t => t.kind === "gate" && t.status !== "done").length, ns: nextStep(p) || firstOpen(p) };
}
function ovBar() {
  setBar(`<div class="tl"><div><h1>Projects</h1><p>${plural(S.projects.filter(p => !pGroup || grp(p) === pGroup).length, "project")} · from idea to execution</p></div></div>
    <span class="seg"><button data-a="pmode" data-m="board" aria-pressed="${pMode === "board"}">Board</button><button data-a="pmode" data-m="table" aria-pressed="${pMode === "table"}">Table</button><button data-a="pmode" data-m="list" aria-pressed="${pMode === "list"}">List</button></span>
    <button class="pill" data-a="newProject" style="padding:7px 14px;font-size:14px">New project</button>`);
}
function gFilter() {
  return `<div class="gfilter"><button data-a="setG" data-g="" aria-pressed="${!pGroup}">All groups</button>${(S.groups || []).map(g => `<button data-a="setG" data-g="${g.id}" aria-pressed="${pGroup === g.id}">${I(GICON[g.id] || "i-brief")}<bdi>${esc(g.name)}</bdi></button>`).join("")}</div>`;
}
function bCard(p) {
  const s = pStats(p), d = s.ns && dueInfo(s.ns.due), st = stg(p);
  return `<div class="bc" dir="${/[\u0600-\u06FF]/.test(p.name) ? "rtl" : "ltr"}" draggable="${p.core ? "false" : "true"}" data-open="${p.id}" data-drag="${p.id}">
    <div class="bc-h"><span class="ring c-${st} ${isLive(p) ? "dot" : ""}"></span><b dir="auto">${esc(p.name)}</b></div>
    ${pGroup ? "" : `<div class="bc-g">${I(GICON[grp(p)] || "i-brief")}<bdi>${esc(G(grp(p))?.name || "")}</bdi></div>`}
    ${s.ns ? `<div class="bc-n"><span class="lbl">Next</span><span dir="auto">${esc(s.ns.title)}</span></div>` : `<div class="bc-n muted">No open tasks</div>`}
    <div class="bc-f">${s.ts.length ? `<span class="bc-p"><span class="meter"><i style="width:${s.pc}%"></i></span>${num(s.dn)}/${num(s.ts.length)}</span>` : ""}
      ${d ? `<span class="chip ${d.c}">${esc(d.s)}</span>` : ""}${s.late ? `<span class="chip late">${num(s.late)} late</span>` : ""}${s.gates ? `<span class="chip gate">${num(s.gates)} gate${s.gates > 1 ? "s" : ""}</span>` : ""}</div></div>`;
}
function rBoard() {
  const cols = ["idea", "paper", "trial", "active", "parked"], ok = p => !pGroup || grp(p) === pGroup;
  const rank = (a, b) => (b.core - a.core) || a.name.localeCompare(b.name, "ar", { numeric: true });
  $("main").innerHTML = gFilter() + `<div class="board2">${cols.map(st => {
    const ps = S.projects.filter(p => stg(p) === st && ok(p)).sort(rank);
    return `<div class="bcol" data-drop="${st}"><div class="bcol-h"><span class="ring c-${st} ${st === "active" ? "dot" : ""}"></span>${SN[st]}<span class="n">${num(ps.length)}</span>${st === "active" ? `<span class="lim">${num(actives().length)}/${num(MAX)} slots</span>` : ""}</div>
      <div class="bcol-b">${ps.map(bCard).join("") || `<div class="bempty">Drop a project here</div>`}</div></div>`;
  }).join("")}</div>`;
  for (const c of document.querySelectorAll("[data-drag]")) c.ondragstart = e => { e.dataTransfer.setData("text/plain", c.dataset.drag); c.classList.add("dragging"); };
  for (const col of document.querySelectorAll("[data-drop]")) {
    col.ondragover = e => { e.preventDefault(); col.classList.add("over"); };
    col.ondragleave = () => col.classList.remove("over");
    col.ondrop = e => { e.preventDefault(); col.classList.remove("over"); const p = P(e.dataTransfer.getData("text/plain")); if (p && !p.core && p.stage !== col.dataset.drop) setStage(p, col.dataset.drop); };
  }
}
function rTable() {
  const order2 = ["active", "trial", "paper", "idea", "parked"];
  const srt = (a, b) => (b.core - a.core) || order2.indexOf(stg(a)) - order2.indexOf(stg(b)) || a.name.localeCompare(b.name, "ar", { numeric: true });
  const row = p => {
    const s = pStats(p), d = s.ns && dueInfo(s.ns.due), st = stg(p);
    return `<tr data-open="${p.id}"><td><div class="tn"><span class="ring c-${st} ${isLive(p) ? "dot" : ""}"></span><span><b>${N(p.name)}</b>${p.summary ? `<small>${N(p.summary.split("\n")[0])}</small>` : ""}</span></div></td>
      <td><span class="stg s-${st}">${p.core ? "Core" : SN[st]}</span></td>
      <td>${s.ts.length ? `<span class="bc-p"><span class="meter"><i style="width:${s.pc}%"></i></span>${num(s.dn)}/${num(s.ts.length)}</span>` : `<span class="muted">—</span>`}</td>
      <td class="tx" dir="auto">${s.ns ? esc(s.ns.title) : `<span class="muted">—</span>`}</td>
      <td>${d ? `<span class="chip ${d.c}">${esc(d.s)}</span>` : `<span class="muted">—</span>`}</td>
      <td>${s.late ? `<span class="chip late">${num(s.late)} late</span>` : ""}${s.gates ? ` <span class="chip gate">${num(s.gates)} gate${s.gates > 1 ? "s" : ""}</span>` : ""}</td></tr>`;
  };
  $("main").innerHTML = gFilter() + (S.groups || []).filter(g => !pGroup || g.id === pGroup).map(g => {
    const ps = S.projects.filter(p => grp(p) === g.id).sort(srt);
    if (!ps.length) return "";
    return `<section class="tgrp"><h2 class="tg-h">${I(GICON[g.id] || "i-brief")}<bdi>${esc(g.name)}</bdi><span class="n">${num(ps.length)}</span></h2>
      <div class="list"><table class="ptable"><thead><tr><th>Project</th><th>Stage</th><th>Progress</th><th>Next step</th><th>Due</th><th></th></tr></thead><tbody>${ps.map(row).join("")}</tbody></table></div></section>`;
  }).join("");
}
function rOverview() { ovBar(); (pMode === "table" ? rTable : rBoard)(); }
$("main").addEventListener("click", e => { const o = e.target.closest("[data-open]"); if (o && overviewOn()) { lastOverview = pMode; pMode = "list"; openProject(o.dataset.open); } });

/* ================= PROJECTS ================= */
function lProjects() {
  lHead("i-proj", "Projects");
  const ok = p => !pGroup || grp(p) === pGroup;
  const tabF = { all: () => true, live: p => isLive(p) || p.stage === "trial", paper: p => p.stage === "paper", idea: p => p.stage === "idea" };
  const rank = ["active", "trial", "paper", "idea"];
  const srt = (a, b) => (b.core - a.core) || rank.indexOf(stg(a)) - rank.indexOf(stg(b)) || a.name.localeCompare(b.name, "ar", { numeric: true });
  let h = tabs(pTab, "ptab", [["all", "All"], ["live", "Active"], ["paper", "Study"], ["idea", "Ideas"]], `<button class="b sm g" data-a="backOv" style="margin-left:auto">Board / Table</button>`);
  if (pGroup) h += `<div class="filt">${N(G(pGroup)?.name)}&lrm; <button data-a="clearG">✕ Show all groups</button></div>`;
  h += `<button class="addl" data-a="newProject">${I("i-plus")}Add a project</button>`;
  order = [];
  for (const g of S.groups || []) {
    if (pGroup && g.id !== pGroup) continue;
    const ps = S.projects.filter(p => grp(p) === g.id && p.stage !== "parked" && tabF[pTab](p)).sort(srt);
    if (!ps.length) continue;
    if (!fold["g-" + g.id]) order.push(...ps.map(p => p.id));
    h += sec("g-" + g.id, g.name, ps.length, ps.map(p => pItem(p)).join(""));
  }
  const parked = S.projects.filter(p => p.stage === "parked" && ok(p) && pTab === "all");
  if (parked.length) { if (!fold.parked) order.push(...parked.map(p => p.id)); h += sec("parked", "Parked", parked.length, parked.map(p => pItem(p)).join("")); }
  $("lp-body").innerHTML = h;
}
function studyHtml(txt) {
  return txt.split("\n").map(l => {
    if (!l.trim()) return `<div class="sp"></div>`;
    const u = l.match(/^(.*?)(https:\/\/\S+)(.*)$/);
    if (u) return `<p dir="auto">${esc(u[1])}<a href="${esc(u[2])}" target="_blank" dir="ltr">${esc(u[2].length > 50 ? u[2].slice(0, 50) + "…" : u[2])}</a>${esc(u[3])}</p>`;
    const m = l.match(/^([^:،.]{2,40}):\s*(.+)$/);
    if (m) return `<p dir="auto"><b>${esc(m[1])}:</b> ${esc(m[2])}</p>`;
    if (l.length < 60 && !/[.،:]$/.test(l.trim()) && !/^\d/.test(l)) return `<h4 dir="auto">${esc(l)}</h4>`;
    return `<p dir="auto">${esc(l)}</p>`;
  }).join("");
}
const newTask = (pid, phase, title, due = "") => ({ id: uid(), pid, phase, title, status: "todo", priority: "", due, notes: "", kind: "task", doneAt: "" });
function dProject(p) {
  const ts = S.tasks.filter(t => t.pid === p.id), dn = ts.filter(t => t.status === "done").length;
  const cs = S.contacts.filter(c => c.pid === p.id), ns = nextStep(p), st = stg(p), nsT = ns || firstOpen(p);
  navBar(`${view === "projects" ? `<button class="b g" data-a="backOv" style="margin-right:auto">${I("i-left")}All projects</button>` : ""}${STAGE_PLAN[p.stage] && !p.core ? `<button class="b g" data-a="stagePlan" data-pid="${p.id}">${I("i-plus")}Plan this stage</button>` : ""}<button class="ib" data-a="pmenu" data-pid="${p.id}" title="More">${I("i-more")}</button>`);
  const phases = p.phases.map(f => {
    const fts = ts.filter(t => t.phase === f.id), fdn = fts.filter(t => t.status === "done").length;
    return { f, fts, fdn, state: fts.length && fdn === fts.length ? "done" : (nsT && fts.some(t => t.id === nsT.id)) || (fts.length && fdn) ? "open" : "todo" };
  });
  let lead = 0; while (lead < phases.length - 1 && phases[lead].state === "done") lead++;
  const showE = earlier[p.id];
  const stepHtml = ({ f, fts, fdn, state }) => {
    const vis = fts.filter(t => showDone[p.id] || t.status !== "done").sort((a, b) => (a.status === "done") - (b.status === "done") || (a.due || "9").localeCompare(b.due || "9") || pr(a) - pr(b));
    const long = (f.note || "").length > 380 && fts.length && !expanded[f.id];
    const hidden = fts.length - vis.length;
    return `<div class="stp"><div class="stp-h"><span class="ic2 ${state}">${state === "done" ? I("i-check") : ""}</span>
      <h3 dir="auto">${esc(f.name)}</h3><span class="k">${fts.length ? `${num(fdn)}/${num(fts.length)}` : ""}</span>
      <span class="tools"><button data-a="editNote" data-pid="${p.id}" data-f="${f.id}">${f.note ? "Edit study" : "Add study"}</button><button data-a="renamePhase" data-pid="${p.id}" data-f="${f.id}">Rename</button>${fts.length || p.phases.length < 2 ? "" : `<button data-a="delPhase" data-pid="${p.id}" data-f="${f.id}">Delete</button>`}</span></div>
      ${f.note ? `<div class="bubble ${long ? "fold" : ""}" ${long ? `data-a="expand" data-f="${f.id}"` : ""}>${studyHtml(f.note)}</div>${long ? `<button class="more" data-a="expand" data-f="${f.id}">Show the whole study</button>` : ""}` : ""}
      <div class="tasks">${vis.map(taskRow).join("")}${hidden ? `<button class="more" data-a="toggleDone" data-pid="${p.id}" style="padding:4px 8px">${plural(hidden, "done task")} hidden · show</button>` : ""}<div class="addt">${I("i-plus")}<input data-add="${p.id}|${f.id}" dir="auto" placeholder="Add a task"></div></div></div>`;
  };
  $("main").innerHTML = `<div class="doc-h">
      <textarea class="eh t1" id="p-name" dir="auto" rows="1">${esc(p.name)}</textarea>
      <textarea class="eh d1" id="p-sum" dir="auto" rows="1" placeholder="Add a description: goal, budget, what has to be true before you spend money">${esc(p.summary || "")}</textarea></div>
    <div class="status"><span class="st c-${st}">${p.core ? "Core · always active" : SN[st]}</span><span class="sep">·</span>
      <span>${ts.length ? `${num(dn)} of ${plural(ts.length, "task")} done` : "No tasks yet"}</span><span class="sep">·</span>
      <button class="lnk" data-a="filterG" data-g="${grp(p)}">${N(G(grp(p))?.name)}</button>
      ${cs.length ? `<span class="sep">·</span><button class="lnk" data-a="toContacts" data-pid="${p.id}">${plural(cs.length, "contact")}</button>` : ""}
      ${dn && showDone[p.id] ? `<span class="sep">·</span><button class="lnk" data-a="toggleDone" data-pid="${p.id}">Hide done</button>` : ""}</div>
    ${trialCard(p)}${moneyCard(p)}
    <div class="steps" dir="${/[\u0600-\u06FF]/.test(p.phases.map(f => f.name).join("")) ? "rtl" : "ltr"}">${lead && !showE ? `<button class="earlier" data-a="earlier" data-pid="${p.id}">${I("i-chev")}${plural(lead, "earlier step")}</button>` : ""}
      ${phases.filter((ph, i) => showE || i >= lead).map(stepHtml).join("")}
      <button class="earlier" data-a="addPhase" data-pid="${p.id}" style="color:var(--mute)">${I("i-plus")}Add a step</button></div>`;
  const d = $("dock"); d.hidden = false;
  d.innerHTML = `<div class="dock-st c-${st}"><span class="dot"></span>
      ${p.core ? `<span style="font-size:15.5px;padding:6px 2px">Core · always active</span>` : `<select id="dk-st" aria-label="Stage">${STAGES.map(([k, n]) => `<option value="${k}" ${p.stage === k ? "selected" : ""}>${n}</option>`).join("")}</select>`}
      <span class="info">${ns ? `Next: ${N(ns.title)} · ${esc(dueInfo(ns.due).t)}` : isLive(p) ? "No dated next step" : ""}</span>
      ${ns ? `<button class="pill" data-a="doneNext" data-pid="${p.id}">Mark next step done</button>` : `<button class="pill" data-a="nextFor" data-pid="${p.id}">Set next step</button>`}</div>
    <div class="reply"><span class="ib">${I("i-plus")}</span><input id="dk-in" dir="auto" placeholder="Add a task to this project"><button class="ib send" id="dk-go" title="Add">${I("i-up")}</button></div>`;
  if ($("dk-st")) $("dk-st").onchange = e => setStage(p, e.target.value);
  const addIt = () => { const v = $("dk-in").value.trim(); if (!v) return; const f = nsT ? nsT.phase : p.phases[p.phases.length - 1].id; S.tasks.push(newTask(p.id, f, v)); save(); render(); $("dk-in").focus(); toast("Task added"); };
  $("dk-go").onclick = addIt; $("dk-in").onkeydown = e => { if (e.key === "Enter") addIt(); };
  $("p-name").oninput = e => { autosize(e.target); const v = e.target.value.trim(); edits.defer("p-name:" + p.id, () => { if (v) { p.name = v; save(); } }, 400, () => { rList(); rSide(); }); };
  $("p-sum").oninput = e => { autosize(e.target); const v = e.target.value; edits.defer("p-sum:" + p.id, () => { p.summary = v; save(); }, 400); };
}
function taskRow(t) {
  const d = dueInfo(t.due), chips = [];
  if (d && t.status !== "done") chips.push(`<span class="chip ${d.c}">${esc(d.t)}</span>`);
  if (t.kind === "gate") chips.push(`<span class="chip gate">Gate</span>`);
  if (["doing", "blocked", "onhold"].includes(t.status)) chips.push(`<span class="chip ${t.status}">${STN[t.status]}</span>`);
  if (t.status === "blocked" && t.blockedBy) chips.push(`<span dir="auto">${esc(t.blockedBy)}</span>`);
  if (t.priority === "urgent" || t.priority === "high") chips.push(`<span class="chip ${t.priority === "urgent" ? "late" : ""}">${t.priority === "urgent" ? "Urgent" : "High"}</span>`);
  { const c = clCount(t); if (c.n) chips.push(`<span class="chip ${c.done === c.n ? "ok" : ""}">${num(c.done)}/${num(c.n)} small steps</span>`); }
  if (t.notes) chips.push(`<span>Notes</span>`);
  return `<div class="tr${t.status === "done" ? " done" : ""}" data-t="${esc(t.id)}"><input type="checkbox" class="ck" data-ck="${esc(t.id)}" ${t.status === "done" ? "checked" : ""} aria-label="Done">
    <span class="tt"><span class="ti" dir="auto" style="display:block">${esc(t.title)}</span>${chips.length ? `<span class="meta">${chips.join("")}</span>` : ""}</span></div>`;
}

/* ================= TODAY ================= */
function todayLists() {
  const t = today(), wk = addDays(t, 7), o = openT().filter(x => notParked(x.pid));
  const sd = (a, b) => (a.due || "9").localeCompare(b.due || "9") || pr(a) - pr(b);
  return {
    late: o.filter(x => x.due && x.due < t).sort(sd),
    now: o.filter(x => x.due === t).sort(sd),
    week: o.filter(x => x.due && x.due > t && x.due <= wk).sort(sd),
    later: o.filter(x => x.due && x.due > wk && x.due <= addDays(t, 31)).sort(sd),
    nodate: o.filter(x => !x.due && isLive(P(x.pid))).sort((a, b) => pr(a) - pr(b)),
    fu: S.contacts.filter(c => c.follow && c.follow <= wk && notParked(c.pid) && !["signed", "declined"].includes(c.status)).sort((a, b) => a.follow.localeCompare(b.follow))
  };
}
function lToday() {
  lHead("i-today", "Today");
  const L = todayLists();
  let h = tabs(tTab, "ttab", [["all", "All"], ["late", `Overdue${L.late.length ? " " + L.late.length : ""}`], ["week", "This week"]]);
  h += `<button class="addl" data-a="newTask">${I("i-plus")}Add a task</button>`;
  order = [];
  const put = (key, title, arr, coll = false) => { if (!arr.length) return ""; if (!(coll && fold[key])) order.push(...arr.map(x => x.id)); return sec(key, title, arr.length, arr.map(x => tItem(x)).join(""), coll); };
  if (tTab !== "week") h += put("late", "Overdue", L.late);
  if (tTab !== "late") h += put("now", "Today", L.now) + put("week", "Next 7 days", L.week);
  if (tTab === "all") {
    h += put("later", "Later this month", L.later, true) + put("nodate", "Active projects · no date", L.nodate, true);
    if (L.fu.length) h += sec("fu", "Contacts to follow up", L.fu.length, L.fu.map(c => `<div class="it" data-a="toContact" data-id="${esc(c.id)}"><span class="ring ${CSC[c.status]}"></span><div class="bd"><div class="l1"><span class="ti" dir="auto">${esc(c.name)}</span><span class="tm">${esc(fd(c.follow))}</span></div><div class="l2"><span class="x">${N(P(c.pid)?.name)}</span></div></div></div>`).join(""), true);
  }
  if (!order.length && tTab !== "all") h += `<div class="empty">Nothing here.</div>`;
  $("lp-body").innerHTML = h;
}
function dOverview() {
  const L = todayLists(), t = today();
  const doneWk = S.tasks.filter(x => x.status === "done" && x.doneAt && days(x.doneAt, t) <= 7).length, tot = S.fund.entries.reduce((s, e) => s + e.a, 0);
  const rtl = s => /[\u0600-\u06FF]/.test(s) ? "rtl" : "ltr";
  // One card per project being executed: its next step, with one-click actions.
  const moving = S.projects.filter(p => inMotion(p) && !(p.stage === "trial" && trialStats(p)?.ended)).map(p => {
    const ns = nextStep(p), stuck = S.tasks.find(x => x.pid === p.id && x.status === "blocked");
    return { p, ns, stuck, key: ns ? ns.due : stuck ? "8" : "9" };
  }).sort((a, b) => a.key.localeCompare(b.key) || (b.p.core - a.p.core));
  const head = p => { const st = stg(p); return `<div class="xh"><span class="ring c-${st} ${isLive(p) ? "dot" : ""}"></span><button class="xn" data-a="openP" data-pid="${esc(p.id)}" dir="auto">${esc(p.name)}</button><span class="stg s-${st}">${p.core ? "Core" : SN[st]}</span>`; };
  // Work in progress with nothing done for a week gets a note and a way to park it.
  const stall = p => { const n = p.core ? null : idleDays(p); return n !== null && n >= 7 ? n : null; };
  const stallNote = p => stall(p) !== null ? `<span class="xs">No progress for ${plural(stall(p), "day")}</span>` : "";
  const parkBtn = p => stall(p) !== null ? `<button class="b sm g" data-a="xPark" data-pid="${esc(p.id)}">Park it</button>` : "";
  const trialRow = p => { const l = trialLine(p); return l ? `<div class="xtr ${trialStats(p).over ? "over" : ""}" dir="ltr"><b>Trial:</b> ${l}</div>` : p.stage === "trial" ? `<div class="xtr"><button class="lnk" data-a="trialSet" data-pid="${esc(p.id)}">Set the trial goal</button></div>` : ""; };
  const card = ({ p, ns, stuck }) => {
    if (ns) {
      const d = dueInfo(ns.due);
      return `<div class="xcard" dir="${rtl(p.name)}">${head(p)}${stallNote(p)}<span class="chip ${d.c}">${esc(d.t)}</span></div>${trialRow(p)}
        <div class="xt" dir="auto">${esc(ns.title)}</div>${clNext(ns) ? `<div class="xcl" dir="auto"><span class="muted">${num(clCount(ns).done)}/${num(clCount(ns).n)} ·</span> ${esc(clNext(ns).text)}</div>` : ""}
        <div class="xa"><button class="pill sm" data-a="xDone" data-id="${esc(ns.id)}">${I("i-check")}Done</button>
          <button class="b sm" data-a="xLater" data-id="${esc(ns.id)}" data-n="1">Tomorrow</button><button class="b sm" data-a="xLater" data-id="${esc(ns.id)}" data-n="3">In 3 days</button><button class="b sm" data-a="xLater" data-id="${esc(ns.id)}" data-n="7">Next week</button>
          <button class="b sm g" data-a="xStuck" data-id="${esc(ns.id)}"><bdi dir="ltr">I'm stuck…</bdi></button>${parkBtn(p)}</div></div>`;
    }
    if (stuck) return `<div class="xcard" dir="${rtl(p.name)}">${head(p)}${stallNote(p)}<span class="chip late">Stuck</span></div>${trialRow(p)}
        <div class="xt" dir="auto">${esc(stuck.title)}</div>${stuck.blockedBy ? `<div class="xw" dir="auto">${esc(stuck.blockedBy)}</div>` : ""}
        <div class="xa"><button class="pill sm" data-a="nextFor" data-pid="${esc(p.id)}">Plan a step to unblock it</button><button class="b sm" data-a="xUnstuck" data-id="${esc(stuck.id)}">It's moving again</button>${parkBtn(p)}</div></div>`;
    return `<div class="xcard" dir="${rtl(p.name)}">${head(p)}${stallNote(p)}<span class="chip late">No next step</span></div>${trialRow(p)}
        <div class="xa"><button class="pill sm" data-a="nextFor" data-pid="${esc(p.id)}">Set the next step</button>${parkBtn(p)}</div></div>`;
  };
  // Ideas and studies waiting for a decision: move forward or park.
  const att = needsDecision(), NEXT = { idea: "paper", paper: "trial" };
  const attCard = ({ p, idle, open }) => {
    const why = !open ? "Nothing planned" : `${SN[p.stage]} for ${plural(idle, "day")}`;
    return `<div class="xcard att" dir="${rtl(p.name)}">${head(p)}<span class="chip gate">${esc(why)}</span></div>
      <div class="xa"><button class="b sm" data-a="stagePlan" data-pid="${esc(p.id)}">Plan this stage</button><button class="b sm" data-a="xAdvance" data-pid="${esc(p.id)}">Move to ${SN[NEXT[p.stage]]}</button><button class="b sm g" data-a="xPark" data-pid="${esc(p.id)}">Park it</button></div></div>`;
  };
  const ended = S.projects.filter(p => p.stage === "trial" && trialStats(p)?.ended);
  setBar("");
  $("main").innerHTML = `<div class="doc-h"><h1>${esc(fdl(t))}</h1><p class="desc">${L.late.length ? `${plural(L.late.length, "task")} overdue. ` : ""}${L.now.length + L.week.length ? `${plural(L.now.length + L.week.length, "task")} due in the next 7 days.` : "Nothing due this week."}</p></div>
    ${ended.length ? `<section style="margin-top:18px"><h2>Trials that ended <span class="n">${num(ended.length)}</span></h2><div class="xlist">${ended.map(p => `<div class="xcard trend" dir="${rtl(p.name)}">${head(p)}<span class="chip late">Decision needed</span></div>
      <div class="xtr" dir="ltr"><b>Trial:</b> ${trialLine(p)}</div><div class="xt" dir="auto">${esc(p.trial.goal)}</div>
      <div class="xa"><button class="pill sm" data-a="trialEnd" data-pid="${esc(p.id)}">Decide: scale, adjust or stop</button><button class="b sm g" data-a="trialLog" data-pid="${esc(p.id)}">Log a late result</button></div></div>`).join("")}</div></section>` : ""}
    <section style="margin-top:18px"><h2>Next step for each project <span class="n">${num(moving.length)}</span></h2>
      <div class="xlist">${moving.map(card).join("") || `<p class="muted">No project is active or in a small trial yet.</p>`}</div></section>
    ${att.length ? `<section><h2>Ideas waiting for a decision <span class="n">${num(att.length)}</span></h2><div class="xlist">${att.slice(0, 6).map(attCard).join("")}</div>${att.length > 6 ? `<p class="small muted">and ${plural(att.length - 6, "more project")}</p>` : ""}</section>` : ""}
    <section><div class="overview">
      <div class="ovc ${L.late.length ? "late" : ""}"><b>${num(L.late.length)}</b><span>overdue</span></div>
      <div class="ovc"><b>${num(doneWk)}</b><span>done in the last 7 days</span></div>
      <div class="ovc"><b>${num(actives().length)} of ${num(MAX)}</b><span>active slots, besides work & savings</span></div>
      <div class="ovc"><b>${num(Math.min(100, tot / S.fund.goal * 100))}%</b><span>of the ${num(S.fund.goal)} EGP fund</span></div></div></section>`;
}
function trialDlg(p, { thenPlan = false } = {}) {
  const tr = p.trial || {};
  dlg(`<h3>${p.trial ? "Edit the trial" : "Set up the small trial"}</h3><p class="muted">${N(p.name)}</p>
    <p class="small muted">A small trial answers one question with real numbers before you spend more.</p>
    <label for="tr-g">What are you testing?</label><input id="tr-g" dir="auto" value="${esc(tr.goal || "")}" placeholder="هل الناس هتشتري ده بالسعر ده؟">
    <div class="fields" style="grid-template-columns:1fr 1fr">
      <div><label for="tr-t">Success means at least</label><input id="tr-t" type="number" min="0" step="1" value="${esc(tr.target ?? "")}" placeholder="10"></div>
      <div><label for="tr-u">of what</label><input id="tr-u" dir="auto" value="${esc(tr.unit || "")}" placeholder="طلبات، عملاء، كيلو…"></div>
      <div><label for="tr-b">The most you will spend (EGP)</label><input id="tr-b" type="number" min="0" step="100" value="${esc(tr.budget ?? "")}"></div>
      <div></div>
      <div><label for="tr-s">From</label><input id="tr-s" type="date" value="${esc(tr.start || today())}"></div>
      <div><label for="tr-e">Until</label><input id="tr-e" type="date" value="${esc(tr.end || addDays(today(), 30))}"></div></div>
    <div class="warn" id="tr-err" hidden></div>
    <div class="row"><button class="pill" id="tr-ok">Save</button><button class="b g" id="tr-skip">${p.trial ? "Cancel" : "Later"}</button></div>`);
  const err = m => { $("tr-err").hidden = false; $("tr-err").textContent = m; };
  $("tr-skip").onclick = () => { closeDlg(); if (thenPlan) stagePlanDlg(p, "trial"); };
  $("tr-ok").onclick = () => {
    const goal = $("tr-g").value.trim(), target = $("tr-t").value === "" ? null : Number($("tr-t").value), budget = $("tr-b").value === "" ? null : Number($("tr-b").value);
    const start = $("tr-s").value, end = $("tr-e").value;
    if (!goal) return err("Write what you are testing.");
    if (!end || (start && end < start)) return err("Give the trial an end date after its start.");
    if ((target !== null && !(target >= 0)) || (budget !== null && !(budget >= 0))) return err("Numbers must be zero or more.");
    p.trial = { ...(p.trial || { results: [] }), goal, target, unit: $("tr-u").value.trim(), budget, start: start || today(), end };
    save(); closeDlg(); render(); toast(thenPlan || !tr.goal ? "Trial set up" : "Trial updated");
    if (thenPlan) stagePlanDlg(p, "trial");
  };
}
function trialLogDlg(p) {
  const tr = p.trial; if (!tr) return;
  dlg(`<h3>Log a trial result</h3><p class="muted">${N(p.name)} · ${N(tr.goal)}</p>
    <div class="fields" style="grid-template-columns:1fr 1fr">
      <div><label for="tl-v">How many ${esc(tr.unit || "results")} since the last entry?</label><input id="tl-v" type="number" step="any" placeholder="0"></div>
      <div><label for="tl-s">Money spent on it (EGP)</label><input id="tl-s" type="number" min="0" step="any" placeholder="0"></div>
      <div style="grid-column:span 2"><label for="tl-n">What happened</label><input id="tl-n" dir="auto" placeholder="مثلا: اتباع 3 من أول إعلان، الناس سألت على التوصيل"></div>
      <div><label for="tl-d">Date</label><input id="tl-d" type="date" value="${today()}"></div></div>
    <div class="warn" id="tl-err" hidden></div>
    <div class="row"><button class="pill" id="tl-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("tl-ok").onclick = () => {
    const value = Number($("tl-v").value || 0), spent = Number($("tl-s").value || 0), note = $("tl-n").value.trim(), date = $("tl-d").value || today();
    if (!value && !spent && !note) { $("tl-err").hidden = false; $("tl-err").textContent = "Enter a number, an amount or a note."; return; }
    if (!(spent >= 0)) { $("tl-err").hidden = false; $("tl-err").textContent = "Money spent cannot be negative."; return; }
    snap("log trial result");
    tr.results = [...(tr.results || []), { date, value, spent, note }];
    save(); closeDlg(); render();
    const x = trialStats(p);
    toast(x.over ? `Over the trial budget: ${num(x.spent)} of ${num(tr.budget)} EGP` : "Result logged", true);
  };
}
// The end of a trial is a decision: scale up, adjust and try again, or stop.
function trialEndDlg(p) {
  const x = trialStats(p); if (!x) return;
  const { tr } = x;
  dlg(`<h3>Trial result</h3><p class="muted">${N(p.name)}</p>
    <div class="trsum"><p dir="auto"><b>Tested:</b> ${esc(tr.goal)}</p><p dir="ltr">${trialLine(p)}</p>
      ${x.reached === null ? "" : `<p class="${x.reached ? "c-green" : "c-late"}"><b>${x.reached ? "The target was reached." : "The target was not reached."}</b></p>`}
      ${x.over ? `<p class="c-late">Spending went over the limit.</p>` : ""}</div>
    <label for="te-n">Why this decision, in one line</label><input id="te-n" dir="auto" value="${esc(tr.decisionNote || "")}">
    <div class="pick"><button class="b" data-te="scale">Scale up: make it an active project</button>
      <button class="b" data-te="adjust">Adjust and run another trial</button>
      <button class="b" data-te="stop">Stop: park the project</button></div>
    <div class="row"><button class="b g" data-a="closeDlg">Decide later</button></div>`);
  for (const b of $("dlg").querySelectorAll("[data-te]")) b.onclick = () => {
    const k = b.dataset.te;
    tr.decisionNote = $("te-n").value.trim();
    closeDlg();
    if (k === "adjust") {
      archiveTrial(p, "adjust");
      p.trial = { goal: tr.goal, target: tr.target, unit: tr.unit, budget: tr.budget, start: today(), end: addDays(today(), 30), results: [] };
      save(); render(); trialDlg(p);
    } else {
      setStage(p, k === "scale" ? "active" : "parked"); // the trial is archived when the stage changes
      if (p.stage !== "trial") toast(k === "scale" ? `${p.name} is now active` : `${p.name} is parked`);
    }
  };
}
// Trial card on the project page: progress, money, days left, and history.
function trialCard(p) {
  const x = trialStats(p), hist = p.trialHistory || [];
  const histHtml = hist.length ? `<details class="trh"><summary>${plural(hist.length, "earlier trial")}</summary>${hist.slice().reverse().map(h => `<div class="trhi"><p dir="auto">${esc(h.goal)}</p>
      <p class="small" dir="ltr"><bdi dir="ltr">${esc(fd(h.start))} – ${esc(fd(h.end))}</bdi> · <bdi dir="ltr">${num(h.got || 0)}${h.target ? " of " + num(h.target) : ""}${h.unit ? " " + N(h.unit) : ""}</bdi> · <bdi dir="ltr">${num(h.spent || 0)} EGP</bdi> · <b>${esc(OUTCOME[h.outcome] || h.outcome)}</b></p>
      ${h.note ? `<p class="small muted" dir="auto">${esc(h.note)}</p>` : ""}</div>`).join("")}</details>` : "";
  if (!x) return p.stage === "trial" ? `<div class="trc"><div class="trc-h"><b>Small trial</b><span class="chip late">No goal yet</span></div><p class="small muted">Set what you are testing, the number that means success, the most you will spend and the end date.</p><div class="xa"><button class="pill sm" data-a="trialSet" data-pid="${esc(p.id)}">Set up the trial</button></div>${histHtml}</div>` : histHtml ? `<div class="trc">${histHtml}</div>` : "";
  const { tr } = x, last = (tr.results || []).slice(-3).reverse();
  return `<div class="trc ${x.ended ? "ended" : ""}"><div class="trc-h"><b>Small trial</b><span class="chip ${x.ended ? "late" : x.left !== null && x.left <= 3 ? "today" : ""}">${esc(x.left === null ? "" : x.ended ? `ended ${plural(-x.left, "day")} ago` : x.left === 0 ? "ends today" : `${plural(x.left, "day")} left`)}</span></div>
    <p class="trg" dir="auto">${esc(tr.goal)}</p>
    <div class="trm"><span>${tr.target ? `${num(x.got)} of ${num(tr.target)} ${esc(tr.unit || "")}` : `${num(x.got)} ${esc(tr.unit || "")}`}</span>${tr.target ? `<span class="meter"><i style="width:${x.pct}%"></i></span>` : ""}</div>
    ${tr.budget || x.spent ? `<div class="trm ${x.over ? "over" : ""}"><span>${num(x.spent)}${tr.budget ? ` of ${num(tr.budget)}` : ""} EGP spent</span>${tr.budget ? `<span class="meter"><i style="width:${x.bpct}%"></i></span>` : ""}</div>` : ""}
    ${last.length ? `<ul class="trl">${last.map(r => `<li dir="auto"><span class="muted">${esc(fd(r.date))}</span> ${r.value ? `+${num(r.value)}` : ""}${r.spent ? ` · ${num(r.spent)} EGP` : ""}${r.note ? ` · ${esc(r.note)}` : ""}</li>`).join("")}</ul>` : ""}
    <div class="xa">${x.ended ? `<button class="pill sm" data-a="trialEnd" data-pid="${esc(p.id)}">Decide: scale, adjust or stop</button>` : `<button class="pill sm" data-a="trialLog" data-pid="${esc(p.id)}">Log a result</button>`}
      ${x.ended ? `<button class="b sm" data-a="trialLog" data-pid="${esc(p.id)}">Log a late result</button>` : `<button class="b sm g" data-a="trialEnd" data-pid="${esc(p.id)}">End it early</button>`}
      <button class="b sm g" data-a="trialSet" data-pid="${esc(p.id)}">Edit</button></div>${histHtml}</div>`;
}
function stuckDlg(t) {
  const p = P(t.pid);
  dlg(`<h3>What's blocking it?</h3><p class="muted">${N(p?.name)} · ${N(t.title)}</p>
    <label for="s-r">What is in the way</label><input id="s-r" dir="auto" placeholder="Waiting for prices, need money, need a decision…">
    <label for="s-n">One small step that would move it (optional)</label><input id="s-n" dir="auto" placeholder="Call the supplier again, ask someone who knows…">
    <label for="s-d">When</label><input id="s-d" type="date" value="${addDays(today(), 1)}">
    <div class="warn" id="s-err" hidden></div>
    <div class="row"><button class="pill" id="s-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("s-ok").onclick = () => {
    const why = $("s-r").value.trim(), step = $("s-n").value.trim(), d = $("s-d").value;
    if (!why) { $("s-err").hidden = false; $("s-err").textContent = "Write what is in the way."; return; }
    if (step && !d) { $("s-err").hidden = false; $("s-err").textContent = "Give the step a date."; return; }
    snap("mark stuck");
    t.status = "blocked"; t.blockedBy = why;
    t.notes = (t.notes ? t.notes.replace(/\s+$/, "") + "\n\n" : "") + `${fd(today())}: Stuck: ${why}`;
    if (step) S.tasks.push(newTask(t.pid, t.phase, step, d));
    save(); closeDlg(); render(); toast(step ? "Marked as stuck, with a step to move it" : "Marked as stuck", true);
  };
}
function dTask(t) {
  const p = P(t.pid), f = p?.phases.find(x => x.id === t.phase), d = dueInfo(t.due);
  navBar(`${view === "today" ? `<button class="b g" data-a="todayPlan" style="margin-right:auto">${I("i-left")}Today's plan</button>` : ""}<button class="b g" data-a="openP" data-pid="${t.pid}">Open project</button><button class="ib" data-a="tmenu" data-id="${esc(t.id)}" title="More">${I("i-more")}</button>`);
  $("main").innerHTML = `<div class="doc-h"><textarea class="eh t1" id="t-title" dir="auto" rows="1">${esc(t.title)}</textarea></div>
    <div class="status"><span class="st ${STC[t.status]}">${STN[t.status]}</span>${d && t.status !== "done" ? `<span class="sep">·</span><span class="chip ${d.c}">${esc(d.t)}</span>` : ""}${t.kind === "gate" ? `<span class="sep">·</span><span class="chip gate">Gate · decision</span>` : ""}
      <span class="sep">·</span><button class="lnk" data-a="openP" data-pid="${t.pid}">${N(p?.name)}</button>${f ? `<span class="sep">·</span><span>${N(f.name)}</span>` : ""}${t.doneAt ? `<span class="sep">·</span><span>Done ${esc(fd(t.doneAt))}</span>` : ""}</div>
    ${checklistHtml(t)}
    <div class="bubble" style="padding:12px 16px"><textarea class="eh" id="t-notes" dir="auto" style="min-height:120px;font-size:15px;line-height:1.75;margin:0;width:100%" placeholder="Notes, numbers, what you learned…">${esc(t.notes)}</textarea></div>
    <div class="fields">
      <div><label for="t-due">Due</label><input type="date" id="t-due" value="${esc(t.due)}"></div>
      <div><label for="t-pri">Priority</label><select id="t-pri">${PRIS.map(([k, n]) => `<option value="${k}" ${t.priority === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div><label for="t-kind">Type</label><select id="t-kind"><option value="task">Task</option><option value="gate" ${t.kind === "gate" ? "selected" : ""}>Gate (decision)</option></select></div>
      <div style="grid-column:span 2"><label for="t-ph">Project and step</label><select id="t-ph">${S.projects.map(pp => `<optgroup label="${esc(pp.name)}">${pp.phases.map(x => `<option value="${pp.id}|${x.id}" ${t.phase === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</optgroup>`).join("")}</select></div></div>`;
  const dk = $("dock"); dk.hidden = false;
  dk.innerHTML = `<div class="dock-st ${STC[t.status]}"><span class="dot"></span><select id="dk-st" aria-label="Status">${STATUSES.map(([k, n]) => `<option value="${k}" ${t.status === k ? "selected" : ""}>${n}</option>`).join("")}</select><span class="info"></span>
      ${t.status === "done" ? `<button class="pill" data-a="reopenT" data-id="${esc(t.id)}">Reopen</button>` : `<button class="pill" data-a="doneT" data-id="${esc(t.id)}">Mark as Done</button>`}</div>
    <div class="reply"><span class="ib">${I("i-plus")}</span><input id="dk-in" dir="auto" placeholder="Add a note to this task"><button class="ib send" id="dk-go" title="Add note">${I("i-up")}</button></div>`;
  const upd = (k, v) => { t[k] = v; save(); render(); };
  $("t-title").oninput = e => { autosize(e.target); const v = e.target.value.trim(); edits.defer("t-title:" + t.id, () => { if (v) { t.title = v; save(); } }, 400, () => rList()); };
  $("t-notes").oninput = e => { autosize(e.target); const v = e.target.value; edits.defer("t-notes:" + t.id, () => { t.notes = v; save(); }, 400); };
  $("t-due").onchange = e => upd("due", e.target.value);
  $("t-pri").onchange = e => upd("priority", e.target.value);
  $("t-kind").onchange = e => upd("kind", e.target.value);
  $("t-ph").onchange = e => { const [pid, ph] = e.target.value.split("|"); t.pid = pid; t.phase = ph; save(); render(); };
  $("dk-st").onchange = e => { const v = e.target.value; if (v === "done") toggleDone(t, true); else { t.doneAt = ""; upd("status", v); } };
  const addNote = () => { const v = $("dk-in").value.trim(); if (!v) return; t.notes = (t.notes ? t.notes.replace(/\s+$/, "") + "\n\n" : "") + `${fd(today())}: ${v}`; save(); render(); };
  $("dk-go").onclick = addNote; $("dk-in").onkeydown = e => { if (e.key === "Enter") addNote(); };
}

/* ================= CONTACTS ================= */
function lContacts() {
  lHead("i-people", "Contacts");
  const t = today(), projs = S.projects.filter(p => S.contacts.some(c => c.pid === p.id));
  const tf = { all: () => true, call: c => ["new", "noanswer"].includes(c.status), fu: c => c.follow && c.follow <= addDays(t, 7) && !["signed", "declined"].includes(c.status), closed: c => ["signed", "declined"].includes(c.status) };
  let h = tabs(cTab, "ctab", [["all", "All"], ["call", "To call"], ["fu", "Follow up"], ["closed", "Closed"]],
    `<select id="c-proj" aria-label="Project"><option value="">All projects</option>${projs.map(p => `<option value="${p.id}" ${cProj === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>`);
  h += `<button class="addl" data-a="newContact">${I("i-plus")}Add a contact</button>`;
  order = [];
  for (const p of projs) {
    if (cProj && p.id !== cProj) continue;
    const cs = S.contacts.filter(c => c.pid === p.id && tf[cTab](c)).sort((a, b) => (openFollow(a) || "9").localeCompare(openFollow(b) || "9") || a.name.localeCompare(b.name, "ar"));
    if (!cs.length) continue;
    const areas = [...new Set(cs.map(c => c.area || ""))];
    if (areas.length > 1) for (const a of areas) { const ca = cs.filter(c => (c.area || "") === a), k = "c-" + p.id + a; if (!fold[k]) order.push(...ca.map(c => c.id)); h += sec(k, `${p.name} · ${a || "Other"}`, ca.length, ca.map(c => cItem(c)).join("")); }
    else { const k = "c-" + p.id; if (!fold[k]) order.push(...cs.map(c => c.id)); h += sec(k, p.name, cs.length, cs.map(c => cItem(c)).join("")); }
  }
  if (!order.length) h += `<div class="empty">No contacts here.</div>`;
  $("lp-body").innerHTML = h;
  $("c-proj").onchange = e => { cProj = e.target.value; sel.contacts = null; render(); };
}
function dContact(c) {
  const p = P(c.pid), phones = (c.phone || "").split("/").map(x => x.trim()).filter(Boolean);
  navBar(`<button class="b g" data-a="openP" data-pid="${c.pid}">Open project</button><button class="ib" data-a="cmenu" data-id="${esc(c.id)}" title="More">${I("i-more")}</button>`);
  $("main").innerHTML = `<div class="doc-h"><textarea class="eh t1" id="c-name" dir="auto" rows="1">${esc(c.name)}</textarea></div>
    <div class="status"><span class="st ${CSC[c.status]}">${CSN[c.status]}</span><span class="sep">·</span><button class="lnk" data-a="openP" data-pid="${c.pid}">${N(p?.name)}</button>${c.kind ? `<span class="sep">·</span>${N(c.kind)}` : ""}${c.area ? `<span class="sep">·</span>${N(c.area)}` : ""}${openFollow(c) ? `<span class="sep">·</span><span class="chip ${c.follow < today() ? "late" : ""}">Follow up ${esc(fd(c.follow))}</span>` : ""}</div>
    ${phones.length ? `<section style="margin-top:20px">${phones.map(ph => `<div class="row" style="margin-top:6px"><span class="big-phone" dir="ltr">${esc(ph)}</span><button class="b sm" data-a="copy" data-v="${esc(ph)}">Copy</button></div>`).join("")}</section>` : ""}
    ${c.address || c.map ? `<p dir="auto" style="font-size:15px;margin:14px 0 0">${esc(c.address)} ${c.map ? `<button class="lnk" data-a="map" data-v="${esc(c.map)}">Open map</button>` : ""}</p>` : ""}
    <div class="bubble" style="padding:12px 16px;margin-top:18px"><textarea class="eh" id="c-notes" dir="auto" style="min-height:110px;font-size:15px;line-height:1.75;margin:0;width:100%" placeholder="Prices, who you talked to, what they said…">${esc(c.notes)}</textarea></div>
    <div class="fields">
      <div><label for="c-fu">Follow up on</label><input type="date" id="c-fu" value="${esc(c.follow)}">${c.follow && ["signed", "declined"].includes(c.status) ? `<span class="small muted">Not shown as due while ${c.status === "signed" ? "Signed" : "Declined"}.</span>` : ""}</div>
      <div><label for="c-ph">Phone</label><input id="c-ph" dir="ltr" value="${esc(c.phone)}"></div>
      <div><label for="c-k">Type</label><input id="c-k" dir="auto" value="${esc(c.kind)}"></div>
      <div><label for="c-a">Area</label><input id="c-a" dir="auto" value="${esc(c.area)}"></div>
      <div style="grid-column:span 2"><label for="c-ad">Address</label><input id="c-ad" dir="auto" value="${esc(c.address)}"></div>
      <div><label for="c-p">Project</label><select id="c-p">${S.projects.map(pp => `<option value="${pp.id}" ${c.pid === pp.id ? "selected" : ""}>${esc(pp.name)}</option>`).join("")}</select></div></div>`;
  const dk = $("dock"); dk.hidden = false;
  dk.innerHTML = `<div class="dock-st ${CSC[c.status]}"><span class="dot"></span><select id="dk-st" aria-label="Status">${CST.map(([k, n]) => `<option value="${k}" ${c.status === k ? "selected" : ""}>${n}</option>`).join("")}</select><span class="info"></span>
      <button class="pill" data-a="fu3" data-id="${esc(c.id)}">Follow up in 3 days</button></div>
    <div class="reply"><span class="ib">${I("i-plus")}</span><input id="dk-in" dir="auto" placeholder="Log a call or add a note"><button class="ib send" id="dk-go" title="Add note">${I("i-up")}</button></div>`;
  const upd = (k, v, rr = true) => { c[k] = v; save(); if (rr) render(); };
  $("c-name").oninput = e => { autosize(e.target); const v = e.target.value.trim(); edits.defer("c-name:" + c.id, () => { if (v) { c.name = v; save(); } }, 400, () => rList()); };
  $("c-notes").oninput = e => { autosize(e.target); const v = e.target.value; edits.defer("c-notes:" + c.id, () => upd("notes", v, false), 400); };
  $("c-fu").onchange = e => upd("follow", e.target.value);
  for (const [id, k] of [["c-ph", "phone"], ["c-k", "kind"], ["c-a", "area"], ["c-ad", "address"]]) $(id).onchange = e => upd(k, e.target.value.trim());
  $("c-p").onchange = e => upd("pid", e.target.value);
  // The follow-up date is kept (it is simply not shown as due while Signed
  // or Declined), so changing the status back by mistake loses nothing.
  $("dk-st").onchange = e => { snap("change status"); const was = c.status; c.status = e.target.value; save(); render();
    toast(`${CST.find(x => x[0] === was)?.[1] || was} → ${CST.find(x => x[0] === c.status)?.[1] || c.status}`, true); };
  const addNote = () => { const v = $("dk-in").value.trim(); if (!v) return; c.notes = (c.notes ? c.notes.replace(/\s+$/, "") + "\n\n" : "") + `${fd(today())}: ${v}`; save(); render(); };
  $("dk-go").onclick = addNote; $("dk-in").onkeydown = e => { if (e.key === "Enter") addNote(); };
}

/* ================= SEARCH ================= */
let q = "";
// Folds the differences people do not type consistently: case, Arabic
// diacritics and tatweel, the forms of alef, yaa/alef maqsura, taa marbuta/haa,
// hamza on waw/yaa, and Arabic-Indic digits. "احمد" then finds "أحمد".
function searchNorm(s) {
  return String(s || "").normalize("NFKC").toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0649/g, "\u064A").replace(/\u0629/g, "\u0647")
    .replace(/\u0624/g, "\u0648").replace(/\u0626/g, "\u064A")
    .replace(/[\u0660-\u0669]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\s+/g, " ");
}
function lSearch() {
  lHead("i-search", "Search");
  const nq = searchNorm(q), dq = nq.replace(/\D/g, "");
  const m = s => !!s && searchNorm(s).includes(nq);
  const mPhone = s => m(s) || (dq.length >= 3 && searchNorm(s).replace(/\D/g, "").includes(dq));
  const ps = S.projects.filter(p => m(p.name) || m(p.summary) || p.phases.some(f => m(f.name) || m(f.note)) || m(p.trial && p.trial.goal));
  const tsAll = S.tasks.filter(t => m(t.title) || m(t.notes) || (t.checklist || []).some(x => m(x.text))), ts = tsAll.slice(0, 80);
  const csAll = S.contacts.filter(c => m(c.name) || mPhone(c.phone) || m(c.address) || m(c.notes) || m(c.area) || m(c.kind)), cs = csAll.slice(0, 60);
  order = [...ps.map(p => "p:" + p.id), ...ts.map(t => "t:" + t.id), ...cs.map(c => "c:" + c.id)];
  const more = (all, shown) => all.length > shown.length ? `<div class="empty small">Showing the first ${num(shown.length)} of ${num(all.length)}. Type more to narrow it down.</div>` : "";
  $("lp-body").innerHTML = (q ? "" : `<div class="empty">Type to search.</div>`) +
    (ps.length ? sec("sp", "Projects", ps.length, ps.map(p => pItem(p, "s")).join(""), false) : "") +
    (ts.length ? sec("st", "Tasks", tsAll.length, ts.map(t => tItem(t, "s")).join("") + more(tsAll, ts), false) : "") +
    (cs.length ? sec("sc", "Contacts", csAll.length, cs.map(c => cItem(c, "s")).join("") + more(csAll, cs), false) : "") +
    (q && !order.length ? `<div class="empty">Nothing matches “${esc(q)}”.</div>` : "");
}
function openSearch() { $("lp-q").hidden = false; if (!LIST.includes(view)) go("today"); $("q").focus(); $("q").select(); }
$("lp-search").onclick = () => { if ($("lp-q").hidden) openSearch(); else { $("lp-q").hidden = true; $("q").value = ""; q = ""; if (view === "search") go("today"); } };
let sq; $("q").addEventListener("input", e => { clearTimeout(sq); sq = setTimeout(() => { q = e.target.value.trim(); if (q) { view = "search"; sel.search = null; render(); } else go("today"); }, 150); });

/* ================= done / next step ================= */
function toggleDone(t, done) {
  if (!t) return;
  snap(done ? "mark done" : "reopen");
  t.status = done ? "done" : "todo"; t.doneAt = done ? today() : "";
  save(); render();
  if (done) {
    toast(`Done: ${t.title.slice(0, 50)}`, true);
    const p = P(t.pid);
    if (p && inMotion(p) && !nextStep(p)) setTimeout(() => nextDlg(p, t.title), 150);
  }
}
document.addEventListener("click", e => {
  if (!S) return;
  const ck = e.target.closest("[data-ck]");
  if (ck) { e.stopPropagation(); toggleDone(T(ck.dataset.ck), ck.checked); return; }
  const tr = e.target.closest("[data-t]"); if (tr && !e.target.closest("button,input,select,a")) { openDrawer(tr.dataset.t); return; }
  const a = e.target.closest("[data-a]"); if (a) { actions[a.dataset.a]?.(a.dataset, a); }
});
document.addEventListener("keydown", e => {
  if (!S) return;
  const inp = e.target.closest?.("[data-add]");
  if (inp && e.key === "Enter" && inp.value.trim()) {
    const [pid, f] = inp.dataset.add.split("|");
    S.tasks.push(newTask(pid, f, inp.value.trim()));
    save(); const v = inp.dataset.add; render();
    document.querySelector(`[data-add="${CSS.escape(v)}"]`)?.focus();
  }
});

/* ================= drawer (task inside a project) ================= */
let drawerId = null;
function openDrawer(id) {
  const t = T(id); if (!t) return;
  drawerId = id;
  const p = P(t.pid), dr = $("drawer");
  dr.innerHTML = `<button class="ib x" data-a="closeDrawer" aria-label="Close">✕</button>
    <div class="small muted">${N(p.name)}</div>
    <textarea class="eh t1" id="d-title" dir="auto" rows="1" style="font-size:20px;margin-top:6px">${esc(t.title)}</textarea>
    <div class="fields" style="margin-top:12px">
      <div><label for="d-st">Status</label><select id="d-st">${STATUSES.map(([k, n]) => `<option value="${k}" ${t.status === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div><label for="d-due">Due</label><input type="date" id="d-due" value="${esc(t.due)}"></div>
      <div><label for="d-pri">Priority</label><select id="d-pri">${PRIS.map(([k, n]) => `<option value="${k}" ${t.priority === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      <div><label for="d-kind">Type</label><select id="d-kind"><option value="task">Task</option><option value="gate" ${t.kind === "gate" ? "selected" : ""}>Gate (decision)</option></select></div></div>
    ${checklistHtml(t)}
    <div class="bubble" style="padding:12px 16px"><textarea class="eh" id="d-notes" dir="auto" style="min-height:200px;font-size:15px;line-height:1.75;margin:0;width:100%" placeholder="Notes…">${esc(t.notes)}</textarea></div>
    <div class="row">${t.status === "done" ? `<button class="pill" data-a="reopenT" data-id="${esc(t.id)}">Reopen</button>` : `<button class="pill" data-a="doneT" data-id="${esc(t.id)}">Mark as Done</button>`}<button class="b g" data-a="delTask" data-id="${esc(t.id)}" style="margin-left:auto">Delete</button></div>`;
  dr.hidden = false;
  autosize($("d-title")); autosize($("d-notes"));
  const upd = (k, v) => { t[k] = v; save(); render(); openDrawer(t.id); };
  $("d-title").oninput = e => { autosize(e.target); const v = e.target.value.trim(); edits.defer("d-title:" + t.id, () => { if (v) { t.title = v; save(); } }, 500, () => render()); };
  $("d-notes").oninput = e => { autosize(e.target); const v = e.target.value; edits.defer("d-notes:" + t.id, () => { t.notes = v; save(); }, 400); };
  $("d-st").onchange = e => { if (e.target.value === "done") { closeDrawer(); toggleDone(t, true); } else { t.doneAt = ""; upd("status", e.target.value); } };
  $("d-due").onchange = e => upd("due", e.target.value);
  $("d-pri").onchange = e => upd("priority", e.target.value);
  $("d-kind").onchange = e => upd("kind", e.target.value);
}
function closeDrawer() { const d = $("drawer"); if (d) d.hidden = true; drawerId = null; }

/* ================= dialogs ================= */
function dlg(h) { $("dlg").innerHTML = h; $("ov").hidden = false; setTimeout(() => $("dlg").querySelector("input,textarea,select,button")?.focus(), 30); }
function closeDlg() { $("ov").hidden = true; $("dlg").innerHTML = ""; }
$("ov").addEventListener("mousedown", e => { if (e.target.id === "ov") closeDlg(); });
function nextDlg(p, finished) {
  const cand = S.tasks.filter(t => t.pid === p.id && t.status !== "done" && !t.due).slice(0, 8);
  dlg(`<h3>${finished ? "Nice. What's next?" : "Next step"}</h3><p class="muted">${N(p.name)}</p>
    ${finished ? `<p>Finished: <b>${N(finished)}</b></p>` : ""}
    <p class="small muted">A project you are working on always has one dated next step.</p>
    ${cand.length ? `<label>Pick an existing task</label><div class="pick">${cand.map(t => `<button class="b" data-pick="${esc(t.id)}" dir="auto">${esc(t.title)}</button>`).join("")}</div><label for="n-t">…or write a new one</label>` : `<label for="n-t">Step</label>`}
    <input id="n-t" dir="auto" placeholder="One small, clear step">
    <label for="n-d">Date</label><input id="n-d" type="date" value="${addDays(today(), 3)}">
    <div class="warn" id="n-err" hidden></div>
    <div class="row"><button class="pill" id="n-ok">Save</button><button class="b g" data-a="closeDlg">Later</button></div>`);
  let picked = null;
  for (const b of $("dlg").querySelectorAll("[data-pick]")) b.onclick = () => { picked = b.dataset.pick; for (const c of $("dlg").querySelectorAll("[data-pick]")) c.classList.toggle("p", c === b); $("n-t").value = ""; };
  $("n-ok").onclick = () => {
    const tt = $("n-t").value.trim(), d = $("n-d").value;
    if (!d || (!tt && !picked)) { $("n-err").hidden = false; $("n-err").textContent = "Pick or write a step, and give it a date."; return; }
    if (tt) S.tasks.push(newTask(p.id, (firstOpen(p) && firstOpen(p).phase) || p.phases[p.phases.length - 1].id, tt, d)); else T(picked).due = d;
    save(); closeDlg(); render();
  };
}
// Suggested steps for each stage, so every project gets a concrete plan the
// moment it enters a stage. The user picks, edits and adds; nothing is added
// without clicking. [title, isGate]
const STAGE_PLAN = {
  idea: [
    ["اكتب الفكرة في سطرين: مين العميل، وإيه المشكلة اللي بتحلها", false],
    ["اسأل شخص واحد شغال في المجال ده عن رأيه", false],
    ["قدّر بشكل مبدئي: محتاجة فلوس قد إيه، وهتجيب قد إيه", false],
    ["بوابة: أدرسها بجد ولا أركنها", true]
  ],
  paper: [
    ["اعرف السوق: مين هيشتري، ومنين، وبكام", false],
    ["احسب تكلفة البداية بالتفصيل", false],
    ["احسب المصاريف الشهرية والصافي المتوقع", false],
    ["اسأل 3 ناس عملوا نفس المشروع عن تجربتهم", false],
    ["حدد أكبر 3 مخاطر وإزاي تقللها", false],
    ["بوابة: أبدأ تجربة صغيرة ولا لأ، وبأي شروط", true]
  ],
  trial: [
    ["جهّز كل اللي محتاجه عشان تبدأ التجربة", false],
    ["ابدأ فعلا: أول عميل أو أول دفعة", false],
    ["سجّل النتيجة كل أسبوع في كارت التجربة", false],
    ["في نص المدة: راجع الأرقام، ماشي ولا محتاج تعديل؟", false]
  ],
  active: [
    ["اكتب خطة التشغيل لأول شهر", false],
    ["ثبّت الموردين والعملاء الأساسيين", false],
    ["حدد رقم شهري تتابعه (مبيعات أو صافي)", false],
    ["حدد ميعاد مراجعة شهرية للأرقام", false]
  ]
};
// User templates: S.settings.stagePlans[groupId or "*"][stage] = [[title, gate], ...].
// A group's own plan wins over the plan for all groups, which wins over the
// suggested one.
const PLAN_STAGES = ["idea", "paper", "trial", "active"];
const isGateLine = l => /^(gate\s*:|بوابة)/i.test(l.trim());
function planSource(g, st) {
  const sp = S.settings?.stagePlans || {};
  if (g !== "*" && sp[g]?.[st]) return { plan: sp[g][st], from: "group" };
  if (sp["*"]?.[st]) return { plan: sp["*"][st], from: "all" };
  return { plan: STAGE_PLAN[st] || [], from: "suggested" };
}
const planFor = (p, st) => planSource(grp(p), st).plan;
function planEditorDlg(g = "*", st = "paper") {
  const src = planSource(g, st), text = src.plan.map(([t, gate]) => gate && !isGateLine(t) ? "بوابة: " + t : t).join("\n");
  const own = g === "*" ? src.from === "all" : src.from === "group";
  const fromText = { group: "your plan for this group", all: g === "*" ? "your plan" : "your plan for all groups", suggested: "the suggested steps" }[src.from];
  dlg(`<h3>Stage plans</h3>
    <p class="small muted">The steps suggested when a project enters a stage. One step per line. A line that starts with "بوابة" or "Gate:" becomes a decision gate.</p>
    <div class="fields" style="grid-template-columns:1fr 2fr"><div><label for="pe-g">For</label><select id="pe-g"><option value="*">All groups</option>${(S.groups || []).map(x => `<option value="${esc(x.id)}" ${x.id === g ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
      <div><label>Stage</label><div class="stages" id="pe-st">${PLAN_STAGES.map(k => `<button data-st="${k}" aria-pressed="${k === st}">${SN[k]}</button>`).join("")}</div></div></div>
    <textarea id="pe-t" dir="auto" style="min-height:220px;margin-top:10px">${esc(text)}</textarea>
    <p class="small muted">Showing ${esc(fromText)}.</p>
    <div class="row"><button class="pill" id="pe-ok">Save</button>${own ? `<button class="b g" id="pe-reset">Use the ${g !== "*" && planSource("*", st).from === "all" ? "plan for all groups" : "suggested steps"} again</button>` : ""}<button class="b g" data-a="closeDlg">Close</button></div>`);
  const store = () => {
    const lines = $("pe-t").value.split("\n").map(l => l.trim()).filter(Boolean);
    if ($("pe-t").value === text) return false;
    const sp = { ...(S.settings?.stagePlans || {}) };
    sp[g] = { ...(sp[g] || {}), [st]: lines.map(l => [l, isGateLine(l)]) };
    S.settings = { ...(S.settings || {}), stagePlans: sp }; save();
    return true;
  };
  const go2 = (g2, st2) => { const changed = store(); planEditorDlg(g2, st2); if (changed) toast("Plan saved"); };
  $("pe-g").onchange = e => go2(e.target.value, st);
  for (const b of $("pe-st").querySelectorAll("button")) b.onclick = () => go2(g, b.dataset.st);
  $("pe-ok").onclick = () => { store(); closeDlg(); toast(`Plan for ${SN[st]} saved`); };
  if ($("pe-reset")) $("pe-reset").onclick = () => {
    const sp = { ...(S.settings?.stagePlans || {}) }, mine = { ...(sp[g] || {}) };
    delete mine[st]; sp[g] = mine;
    S.settings = { ...(S.settings || {}), stagePlans: sp }; save(); planEditorDlg(g, st);
  };
}
function stagePlanDlg(p, st = p.stage) {
  const plan = planFor(p, st);
  if (!STAGE_PLAN[st]) return;
  if (!plan.length) { if (inMotion(p) && !nextStep(p)) nextDlg(p); return; }
  const have = new Set(S.tasks.filter(t => t.pid === p.id && t.status !== "done").map(t => t.title.trim()));
  const hint = { paper: /دراس|study/i, trial: /تجرب|trial/i, active: /تنفيذ|تشغيل|خطوات|active|steps/i, idea: /فكر|دراس|idea/i }[st];
  const target = p.phases.find(f => hint && hint.test(f.name)) || p.phases[p.phases.length - 1];
  dlg(`<h3>Plan for ${SN[st]}</h3><p class="muted">${N(p.name)}</p>
    <p class="small muted">Pick the steps that fit this project and edit them as you like. The first one gets a date and becomes the next step.</p>
    <div class="plan">${plan.map(([title, gate], i) => `<label class="pl"><input type="checkbox" data-pi="${i}" ${have.has(title) ? "disabled" : "checked"}><input class="pl-t" data-pt="${i}" dir="auto" value="${esc(title)}" ${have.has(title) ? "disabled" : ""}>${gate ? `<span class="chip gate">Gate</span>` : ""}${have.has(title) ? `<span class="small muted">already there</span>` : ""}</label>`).join("")}
      <label class="pl"><input type="checkbox" data-pi="x"><input class="pl-t" data-pt="x" dir="auto" placeholder="Another step of your own"></label></div>
    <div class="fields" style="grid-template-columns:1fr 1fr"><div><label for="pl-ph">Add to step</label><select id="pl-ph">${p.phases.map(f => `<option value="${esc(f.id)}" ${f.id === target.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></div>
      <div><label for="pl-d">Date of the first step</label><input id="pl-d" type="date" value="${addDays(today(), 2)}"></div></div>
    <p class="small"><button class="lnk" data-a="planEdit" data-g="${esc(grp(p))}" data-st="${st}">Edit these suggestions</button></p>
    <div class="row"><button class="pill" id="pl-ok">Add the steps</button><button class="b g" id="pl-skip">Skip</button></div>`);
  const box = $("dlg");
  box.querySelector('[data-pt="x"]').oninput = e => { box.querySelector('[data-pi="x"]').checked = !!e.target.value.trim(); };
  $("pl-skip").onclick = () => { closeDlg(); if (inMotion(p) && !nextStep(p)) nextDlg(p); };
  $("pl-ok").onclick = () => {
    const picked = [...box.querySelectorAll("[data-pi]")].filter(c => c.checked && !c.disabled).map(c => {
      const k = c.dataset.pi, title = box.querySelector(`[data-pt="${k}"]`).value.trim();
      return title ? { title, gate: k !== "x" && plan[+k][1] } : null;
    }).filter(Boolean);
    if (!picked.length) { closeDlg(); return; }
    const phase = $("pl-ph").value, first = $("pl-d").value;
    picked.forEach((x, i) => { const t = newTask(p.id, phase, x.title, i === 0 && !x.gate ? first : ""); if (x.gate) t.kind = "gate"; S.tasks.push(t); });
    save(); closeDlg(); render(); toast(`${plural(picked.length, "step")} added to ${p.name}`);
    if (inMotion(p) && !nextStep(p)) nextDlg(p);
  };
}
function setStage(p, st) {
  if (st === "active" && p.stage !== "active" && !p.core) {
    const a = actives();
    if (a.length >= MAX) {
      dlg(`<h3>You already have two active projects</h3>
        <div class="warn">The limit is ${num(MAX)} active projects besides work & savings: <b>${a.map(x => N(x.name)).join("</b> and <b>")}</b>. A third one splits your focus.</div>
        <p>If <b>${N(p.name)}</b> really has to start now, park one first:</p>
        <div class="pick">${a.map(x => `<button class="b" data-park="${x.id}">Park ${N(x.name)}</button>`).join("")}</div><div class="row"><button class="pill" data-a="closeDlg">Keep things as they are</button></div>`);
      for (const b of $("dlg").querySelectorAll("[data-park]")) b.onclick = () => { const x = P(b.dataset.park); x.stage = "parked"; x.stageAt = today(); closeDlg(); setStage(p, "active"); };
      render(); return;
    }
  }
  if (p.stage !== st) p.stageAt = today();
  if (p.stage === "trial" && st !== "trial" && p.trial) archiveTrial(p, st === "active" ? "scale" : st === "parked" ? "stop" : "moved");
  p.stage = st; save(); render();
  if (st === "trial" && !p.trial) trialDlg(p, { thenPlan: true });
  else if (STAGE_PLAN[st]) stagePlanDlg(p, st);
  else if (inMotion(p) && !nextStep(p)) nextDlg(p);
}
// Asks before a destructive action. `body` is HTML built by the caller.
// `collect(dialog)` can read the dialog's fields before it closes.
function confirmDlg(title, body, okLabel, onOk, collect) {
  dlg(`<h3>${esc(title)}</h3>${body}<div class="row"><button class="pill danger" id="cf-ok">${esc(okLabel)}</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("cf-ok").onclick = () => { const v = collect ? collect($("dlg")) : undefined; closeDlg(); onOk(v); };
}
// Deleting a project removes its tasks; its contacts are kept by default
// (moved to another project) unless the user chooses to delete them.
function deleteProjectDlg(p) {
  const ts = S.tasks.filter(t => t.pid === p.id), cs = S.contacts.filter(c => c.pid === p.id), others = S.projects.filter(x => x.id !== p.id);
  const done = ts.filter(t => t.status === "done").length, spent = projectMoney(p).spent, trials = (p.trialHistory || []).length + (p.trial ? 1 : 0);
  const what = [ts.length && `${plural(ts.length, "task")}${done ? ` (${num(done)} done)` : ""}`, p.phases.some(f => (f.note || "").trim()) && "its study notes", trials && plural(trials, "trial"), spent && `${num(spent)} EGP of spending records`].filter(Boolean);
  const body = `<p>${what.length ? `This deletes the project with ${what.join(", ")}.` : "This deletes the project."}</p>
    ${cs.length ? `<label>Its ${plural(cs.length, "contact")}</label>
      <label class="pl"><input type="radio" name="dp-c" value="keep" checked>Keep ${cs.length === 1 ? "it, move it" : "them, move them"} to <select id="dp-to">${others.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select></label>
      <label class="pl"><input type="radio" name="dp-c" value="delete">Delete ${cs.length === 1 ? "it" : "them"} too</label>` : ""}
    <p class="small muted">You can undo right after.</p>`;
  confirmDlg(`Delete "${p.name}"?`, body, "Delete the project", v => {
    snap("delete project");
    S.tasks = S.tasks.filter(t => t.pid !== p.id);
    if (v.keep && v.to) for (const c of S.contacts) { if (c.pid === p.id) c.pid = v.to; }
    else S.contacts = S.contacts.filter(c => c.pid !== p.id);
    S.projects = S.projects.filter(x => x !== p); sel.projects = null; save(); render();
    toast(cs.length && v.keep ? `Project deleted; ${plural(cs.length, "contact")} moved to ${P(v.to)?.name || ""}` : "Project deleted", true);
  }, box => ({ keep: !cs.length || box.querySelector('[name="dp-c"]:checked')?.value === "keep", to: box.querySelector("#dp-to")?.value }));
}
// Moving a whole project into another one, for when several "projects" are
// really parts of one. Nothing is deleted: its tasks, study notes, contacts,
// spending and trials go with it, and it becomes steps of the other project.
// If its tasks sit in at most one of its steps, it becomes ONE step named
// after the project (notes joined); otherwise each of its steps is kept,
// named "<project> · <step>".
function mergePlan(p) {
  const ts = S.tasks.filter(t => t.pid === p.id);
  const one = p.phases.filter(f => ts.some(t => t.phase === f.id)).length <= 1;
  const kept = one ? [] : p.phases.filter(f => (f.note || "").trim() || ts.some(t => t.phase === f.id));
  return { ts, one, kept, names: one ? [p.name] : kept.map(f => `${p.name} · ${f.name}`) };
}
function mergeProjectDlg(p) {
  const others = S.projects.filter(x => x.id !== p.id);
  if (!others.length) return toast("There is no other project to move it into.");
  const plan = mergePlan(p), cs = S.contacts.filter(c => c.pid === p.id);
  const notes = p.phases.some(f => (f.note || "").trim()) || (p.summary || "").trim();
  const spend = (p.money?.spend || []).length, est = p.money?.estimate, trials = (p.trialHistory || []).length + (p.trial ? 1 : 0);
  const moves = [plan.ts.length && plural(plan.ts.length, "task"), notes && "its study notes", cs.length && plural(cs.length, "contact"),
    spend && plural(spend, "spending record"), trials && plural(trials, "trial")].filter(Boolean);
  const def = others.find(x => x.stage === "active" && !x.core && grp(x) === grp(p)) || others.find(x => !x.core && grp(x) === grp(p)) || others[0];
  dlg(`<h3>Move "${esc(p.name)}" into another project</h3>
    <p>For a project that is really a part of a bigger one. It becomes ${plan.names.length === 1 ? "one step" : plural(plan.names.length, "step")} there:</p>
    <ul class="mg-steps">${plan.names.map(n => `<li dir="auto">${esc(n)}</li>`).join("")}</ul>
    <label for="mg-to">Move it into</label><select id="mg-to" dir="auto">${others.map(x => `<option value="${esc(x.id)}" ${x === def ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
    <p class="small muted" style="margin-top:12px">${moves.length ? `Goes with it: ${moves.join(", ")}. ` : ""}Nothing is deleted.${est != null ? ` Its estimated cost (${num(est)} EGP) is added to the other project's.` : ""} It will no longer be a project of its own. You can undo right after.</p>
    <div class="row"><button class="pill" id="mg-ok">Move it</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("mg-ok").onclick = () => { const to = P($("mg-to").value); if (!to || to === p) return; closeDlg(); mergeProject(p, to); };
}
function mergeProject(p, to) {
  snap("move project");
  const n = moveProjectInto(p, to);
  save(); go("projects", to.id);
  toast(`Moved into ${to.name} as ${n === 1 ? "a step" : plural(n, "step")}`, true);
}
// The move itself, with no undo point, save or redraw. Returns how many steps were added.
function moveProjectInto(p, to) {
  const plan = mergePlan(p), sum = (p.summary || "").trim(), map = {};
  const taken = new Set(S.projects.flatMap(x => x.phases.map(f => f.id)));
  const newId = () => { let id; do { id = uid(); } while (taken.has(id)); taken.add(id); return id; };
  let added;
  if (plan.one) {
    const noted = p.phases.filter(f => (f.note || "").trim());
    const note = [sum, ...noted.map(f => noted.length > 1 ? `${f.name}:\n${f.note.trim()}` : f.note.trim())].filter(Boolean).join("\n\n");
    added = [{ id: newId(), name: p.name, note }];
    for (const f of p.phases) map[f.id] = added[0].id;
  } else {
    added = plan.kept.map((f, i) => ({ ...f, id: newId(), name: `${p.name} · ${f.name}`, note: [i === 0 ? sum : "", (f.note || "").trim()].filter(Boolean).join("\n\n") }));
    plan.kept.forEach((f, i) => { map[f.id] = added[i].id; });
  }
  to.phases = [...to.phases, ...added];
  for (const t of S.tasks) if (t.pid === p.id) { t.phase = map[t.phase] || added[0].id; t.pid = to.id; }
  for (const c of S.contacts) if (c.pid === p.id) c.pid = to.id;
  const label = x => [p.name, x].filter(Boolean).join(": ");
  if (p.money && ((p.money.spend || []).length || p.money.estimate != null)) {
    to.money = { estimate: null, spend: [], ...(to.money || {}) };
    to.money.spend = [...(to.money.spend || []), ...(p.money.spend || []).map(x => ({ ...x, note: label(x.note) }))];
    if (p.money.estimate != null) to.money.estimate = (Number(to.money.estimate) || 0) + (Number(p.money.estimate) || 0);
  }
  if (Number(p.yearNet) > 0) to.yearNet = (Number(to.yearNet) || 0) + Number(p.yearNet);
  if (p.trial) archiveTrial(p, "merged");
  if ((p.trialHistory || []).length) to.trialHistory = [...(to.trialHistory || []), ...p.trialHistory.map(h => ({ ...h, goal: label(h.goal) }))];
  S.projects = S.projects.filter(x => x !== p);
  return added.length;
}
// The same from the other side: open the big project and tick the projects
// that are really parts of it. All of them move in one action, with one undo.
function absorbProjectsDlg(to) {
  const others = S.projects.filter(x => x !== to && !x.core).sort((a, b) => (grp(b) === grp(to)) - (grp(a) === grp(to)));
  if (!others.length) return toast("There is no other project to bring in.");
  dlg(`<h3>Bring other projects into "${esc(to.name)}"</h3>
    <p>Tick the projects that are really parts of this one. Each becomes a step here, with its tasks, study notes and contacts. Nothing is deleted.</p>
    <div class="plan ab-list">${others.map(x => `<label class="pl"><input type="checkbox" data-ab="${esc(x.id)}"><span class="ab-n" dir="auto">${esc(x.name)}</span><span class="small muted">${SN[x.stage]} · ${plural(S.tasks.filter(t => t.pid === x.id).length, "task")}</span></label>`).join("")}</div>
    <p class="small muted" id="ab-msg" style="margin-top:12px">They will no longer be projects of their own. You can undo right after.</p>
    <div class="row"><button class="pill" id="ab-ok" disabled>Bring them in</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  const picked = () => [...$("dlg").querySelectorAll("[data-ab]:checked")].map(b => P(b.dataset.ab)).filter(Boolean);
  $("dlg").querySelector(".ab-list").onchange = () => { const n = picked().length; $("ab-ok").disabled = !n; $("ab-ok").textContent = n ? `Bring ${plural(n, "project")} in` : "Bring them in"; };
  $("ab-ok").onclick = () => {
    const list = picked(); if (!list.length) return;
    closeDlg(); snap("bring projects in");
    for (const x of list) moveProjectInto(x, to);
    save(); go("projects", to.id);
    toast(`${plural(list.length, "project")} brought into ${to.name}`, true);
  };
}
function textDlg(title, value, onSave, opts = {}) {
  dlg(`<h3>${esc(title)}</h3>${opts.area ? `<textarea id="x-v" dir="auto" style="min-height:300px;margin-top:10px">${esc(value)}</textarea>` : `<input id="x-v" dir="auto" value="${esc(value)}" style="margin-top:10px">`}
    <div class="row"><button class="pill" id="x-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("x-ok").onclick = () => { onSave($("x-v").value); save(); closeDlg(); render(); };
  if (!opts.area) $("x-v").onkeydown = e => { if (e.key === "Enter") $("x-ok").click(); };
}
function projectDlg() {
  dlg(`<h3>New project</h3><label for="np-n">Name</label><input id="np-n" dir="auto">
    <label for="np-g">Group</label><select id="np-g">${(S.groups || []).map(g => `<option value="${g.id}" ${pGroup === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>
    <label>Stage</label><div class="stages" id="np-st">${STAGES.map(([k, n]) => `<button data-st="${k}" aria-pressed="${k === "idea"}">${n}</button>`).join("")}</div>
    <label for="np-s">Description (optional)</label><textarea id="np-s" dir="auto"></textarea>
    <div class="row"><button class="pill" id="np-ok">Create</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  let st = "idea";
  for (const b of $("np-st").querySelectorAll("button")) b.onclick = () => { st = b.dataset.st; for (const c of $("np-st").querySelectorAll("button")) c.setAttribute("aria-pressed", c === b); };
  $("np-ok").onclick = () => {
    const n = $("np-n").value.trim(); if (!n) return;
    const id = uid(), p = { id, name: n, stage: "idea", stageAt: today(), core: false, group: $("np-g").value, summary: $("np-s").value.trim(), phases: [{ id: id + "-0", name: "الدراسة", note: "" }, { id: id + "-1", name: "الخطوات", note: "" }] };
    S.projects.push(p); save(); closeDlg(); pTab = "all"; if (pMode !== "list") { lastOverview = pMode; pMode = "list"; } openProject(id); if (st !== "idea") setStage(p, st); else stagePlanDlg(p, "idea");
  };
}
function newTaskDlg() {
  dlg(`<h3>New task</h3><label for="nt-t">Task</label><input id="nt-t" dir="auto">
    <label for="nt-p">Project and step</label><select id="nt-p">${S.projects.map(pp => `<optgroup label="${esc(pp.name)}">${pp.phases.map(f => `<option value="${pp.id}|${f.id}">${esc(f.name)}</option>`).join("")}</optgroup>`).join("")}</select>
    <label for="nt-d">Due</label><input id="nt-d" type="date" value="${today()}">
    <div class="row"><button class="pill" id="nt-ok">Add</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  const live = S.projects.find(p => p.stage === "active" && !p.core) || S.projects[0]; $("nt-p").value = live.id + "|" + live.phases[live.phases.length - 1].id;
  $("nt-ok").onclick = () => { const t = $("nt-t").value.trim(); if (!t) return; const [p, f] = $("nt-p").value.split("|"); const nt = newTask(p, f, t, $("nt-d").value); S.tasks.push(nt); save(); closeDlg(); sel.today = nt.id; render(); };
}
function menuDlg(title, items) {
  dlg(`<h3>${N(title)}</h3><div class="menu">${items.map(([label], i) => `<button class="b g" data-mi="${i}">${label}</button>`).join("")}<button class="b g" data-a="closeDlg">Cancel</button></div>`);
  for (const b of $("dlg").querySelectorAll("[data-mi]")) b.onclick = () => { closeDlg(); items[+b.dataset.mi][1](); };
}
function settingsDlg() {
  dlg(`<h3>Settings</h3>
    <label>Morning reminder</label>
    <label class="pl"><input type="checkbox" id="r-on" ${(S.settings?.reminder?.on) ? "checked" : ""}>Remind me every morning at <input type="time" id="r-t" value="${esc(S.settings?.reminder?.time || "08:00")}" style="width:auto"></label>
    <label class="pl"><input type="checkbox" id="r-login">Open Projects Tracker when I log in to my Mac</label>
    <p class="small muted">A notification lists today's steps, overdue work, trials that ended and follow-ups; clicking it opens Today. The app has to be running: closing the window keeps it running, quitting with ⌘Q stops the reminder.</p>
    <div class="row"><button class="b" id="r-test">Send a test reminder now</button><span class="small muted" id="r-msg"></span></div>
    <label style="margin-top:22px">Stage plans</label>
    <p class="small muted">The steps suggested when a project enters Idea, Study, Small trial or Active, for all projects or one group.</p>
    <div class="row"><button class="b" data-a="planEdit" data-g="*" data-st="paper">Edit stage plans</button></div>
    <label style="margin-top:22px">Your data</label>
    <p class="small muted">Saved in a file on this Mac, with a daily backup next to it. Starting data: ${esc(S.importedAt || "")}.</p>
    <div class="row"><button class="b" data-a="reveal">Show data file</button>${window.store?.backups ? `<button class="b" data-a="restoreList">Restore from a backup…</button>` : ""}<button class="b g" data-a="closeDlg">Close</button></div>`);
  const setReminder = () => { S.settings = { ...(S.settings || {}), reminder: { on: $("r-on").checked, time: $("r-t").value || "08:00" } }; save(); };
  $("r-on").onchange = setReminder; $("r-t").onchange = setReminder;
  if (window.store?.loginItem) window.store.loginItem().then(on => { if ($("r-login")) $("r-login").checked = !!on; }).catch(() => {});
  else $("r-login").disabled = true;
  $("r-login").onchange = e => window.store?.loginItem?.(e.target.checked).then(on => { e.target.checked = !!on; toast(on ? "Opens when you log in" : "Won't open at login"); });
  $("r-test").onclick = async () => {
    writeNow(); // make sure the reminder reads the latest data
    const r = await window.store?.reminderTest?.().catch(() => null);
    $("r-msg").textContent = r && r.ok ? "Sent. Check the notification in the corner of the screen." : "Notifications are not available here.";
  };
}

/* ================= WEEK ================= */
// Plan the next seven days: each day shows what is due and who to follow up;
// the tray lists undated work of every project in progress. Drag a task onto a
// day (or use "Pick a day") to schedule it; drag it to the tray to unschedule.
function rWeek() {
  const t = today(), daysAhead = [...Array(7)].map((_, i) => addDays(t, i));
  fullBar("Week", `${fd(t)} – ${fd(daysAhead[6])}`);
  const open = openT().filter(x => notParked(x.pid));
  const late = open.filter(x => x.due && x.due < t).sort((a, b) => a.due.localeCompare(b.due));
  const onDay = d => open.filter(x => x.due === d).sort((a, b) => pr(a) - pr(b));
  const follow = d => S.contacts.filter(c => c.follow === d && notParked(c.pid) && !["signed", "declined"].includes(c.status));
  const dayName = d => pd(d).toLocaleDateString("en-GB", { weekday: "long" });
  const taskCard = x => {
    const p = P(x.pid);
    return `<div class="wk-t ${x.status === "blocked" ? "stuck" : ""}" draggable="true" data-wkt="${esc(x.id)}" dir="auto">
      <input type="checkbox" class="ck" data-ck="${esc(x.id)}" aria-label="Done">
      <span class="wk-tt"><span class="wk-ti" dir="auto">${esc(x.title)}</span><span class="wk-p" dir="auto">${esc(p?.name || "")}${x.kind === "gate" ? ` · <b>Gate</b>` : ""}${x.status === "blocked" ? ` · <b>Stuck</b>` : ""}</span></span>
      <button class="b sm g wk-pick" data-a="wkPick" data-id="${esc(x.id)}" title="Pick a day">${I("i-today")}</button></div>`;
  };
  const dayBox = d => {
    const ts = onDay(d), fs = follow(d), n = ts.length + fs.length;
    return `<div class="wk-day ${d === t ? "today" : ""} ${n ? "" : "free"}" data-wkdrop="${d}"><div class="wk-h"><b>${esc(dayName(d))}</b><span class="muted">${esc(fd(d))}${d === t ? " · Today" : ""}</span>${n > 4 ? `<span class="chip late">Busy</span>` : n ? `<span class="n">${num(n)}</span>` : `<span class="n">Free</span>`}</div>
      ${n ? `<div class="wk-list">${ts.map(taskCard).join("")}${fs.map(c => `<button class="wk-c" data-a="toContact" data-id="${esc(c.id)}" dir="auto">${I("i-people")}<span>Follow up: ${N(c.name)}</span><span class="muted">${N(P(c.pid)?.name || "")}</span></button>`).join("")}</div>` : ""}</div>`;
  };
  // Undated work of projects in progress, grouped by project.
  const tray = S.projects.filter(inMotion).map(p => ({ p, ts: open.filter(x => x.pid === p.id && !x.due) })).filter(g => g.ts.length);
  $("main").innerHTML = `<div class="wk">
    <div class="wk-days">
      ${late.length ? `<div class="wk-day late" data-wkdrop="${t}"><div class="wk-h"><b>Overdue</b><span class="muted">drop on a day to reschedule</span><span class="chip late">${num(late.length)}</span></div><div class="wk-list">${late.map(taskCard).join("")}</div></div>` : ""}
      ${daysAhead.map(dayBox).join("")}
    </div>
    <div class="wk-tray" data-wkdrop=""><h2>Not scheduled yet</h2><p class="small muted">Drag a task onto a day, or use the calendar button.</p>
      ${tray.map(({ p, ts }) => `<div class="wk-g"><div class="wk-gh" dir="auto">${N(p.name)}</div>${ts.slice(0, 6).map(taskCard).join("")}${ts.length > 6 ? `<button class="lnk" data-a="openP" data-pid="${esc(p.id)}">and ${plural(ts.length - 6, "more task")}</button>` : ""}</div>`).join("") || `<p class="muted small">Every task of your projects in progress has a date.</p>`}
    </div></div>`;
  // drag and drop
  for (const el of document.querySelectorAll("[data-wkt]")) el.ondragstart = e => { e.dataTransfer.setData("text/plain", el.dataset.wkt); e.dataTransfer.effectAllowed = "move"; el.classList.add("dragging"); };
  for (const z of document.querySelectorAll("[data-wkdrop]")) {
    z.ondragover = e => { e.preventDefault(); z.classList.add("over"); };
    z.ondragleave = e => { if (!z.contains(e.relatedTarget)) z.classList.remove("over"); };
    z.ondrop = e => { e.preventDefault(); e.stopPropagation(); z.classList.remove("over"); scheduleTask(T(e.dataTransfer.getData("text/plain")), z.dataset.wkdrop); };
  }
}
// Sets (or clears, with "") a task's date from the Week screen. Undoable.
function scheduleTask(x, d) {
  if (!x || (x.due || "") === d) return;
  snap("reschedule");
  x.due = d; save(); render();
  toast(d ? `${x.title.slice(0, 40)} → ${dayLabel(d)}` : "Moved to not scheduled", true);
  const p = P(x.pid);
  if (!d && p && inMotion(p) && !nextStep(p)) setTimeout(() => nextDlg(p), 150);
}
const dayLabel = d => { const n = days(today(), d); return n === 0 ? "today" : n === 1 ? "tomorrow" : pd(d).toLocaleDateString("en-GB", { weekday: "long" }); };
function wkPickDlg(x) {
  const t = today();
  dlg(`<h3>Pick a day</h3><p class="muted">${N(x.title)}</p>
    <div class="pick">${[...Array(7)].map((_, i) => addDays(t, i)).map(d => `<button class="b" data-day="${d}">${esc(pd(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" }))}${d === t ? " · today" : ""}</button>`).join("")}</div>
    <label for="wk-d">Or another date</label><input id="wk-d" type="date" value="${esc(x.due || "")}">
    <div class="row"><button class="pill" id="wk-ok">Save date</button>${x.due ? `<button class="b g" data-day="">Remove the date</button>` : ""}<button class="b g" data-a="closeDlg">Cancel</button></div>`);
  for (const b of $("dlg").querySelectorAll("[data-day]")) b.onclick = () => { closeDlg(); scheduleTask(x, b.dataset.day); };
  $("wk-ok").onclick = () => { const d = $("wk-d").value; if (!d) return; closeDlg(); scheduleTask(x, d); };
}

/* ================= REVIEW ================= */
/* ================= FOCUS ================= */
// The screen the app opens on. It shows only what is being executed now (each
// active or small-trial project with its one next step), the single project
// that comes next in the plan, and a count of the rest. Nothing is entered
// here that is not already in the data.
// Plan order: a number at the start of the name ("3 · ...") if there is one,
// otherwise the order of the list.
// The goal everything serves: a yearly income from investments that the user
// can live on. S.settings.goal = { income } (EGP a year). A project can carry
// p.yearNet, its expected net a year; projects being executed count towards
// the goal. Both are the user's own estimates. The fund is shown next to it.
function goalState() {
  const income = Number(S.settings?.goal?.income) || 0;
  const parts = S.projects.filter(p => !p.core && inMotion(p) && Number(p.yearNet) > 0).map(p => ({ p, n: Number(p.yearNet) }));
  const saved = S.fund.entries.reduce((n, e) => n + (Number(e.a) || 0), 0);
  return { income, parts, have: parts.reduce((n, x) => n + x.n, 0), saved, fundGoal: Number(S.fund.goal) || 0 };
}
function goalCard() {
  const g = goalState();
  if (!g.income) return `<section class="goal empty"><div><b>What is all this for?</b><p class="small muted">Set the yearly income from your investments that you could live on. Focus then shows how far along you are.</p></div><button class="pill" data-a="goalEdit">Set my goal</button></section>`;
  const pc = Math.min(100, g.have / g.income * 100), fpc = g.fundGoal ? Math.min(100, g.saved / g.fundGoal * 100) : 0;
  return `<section class="goal">
    <div class="goal-h"><h2>My goal: live from my investments</h2><button class="b sm g" data-a="goalEdit">Edit</button></div>
    <div class="goal-r"><div class="goal-l"><b>${num(g.have)}</b> of ${num(g.income)} EGP a year <span class="muted">· ${num(Math.round(g.income / 12))} a month</span></div><span class="meter"><i style="width:${pc}%"></i></span>
      <div class="small muted">${g.parts.length ? `Expected from what is on your stage: ${g.parts.map(x => `<bdi>${esc(x.p.name)}</bdi> ${num(x.n)}`).join(", ")}. An estimate until real results come in.`
        : `No expected income entered yet for the projects on your stage. <button class="lnk" data-a="goalEdit">Add it</button>`}</div></div>
    ${g.fundGoal ? `<div class="goal-r"><div class="goal-l"><b>${num(g.saved)}</b> of ${num(g.fundGoal)} EGP in the fund</div><span class="meter"><i style="width:${fpc}%"></i></span></div>` : ""}
  </section>`;
}
function goalDlg() {
  const g = goalState(), stage = S.projects.filter(p => !p.core && inMotion(p));
  dlg(`<h3>My goal</h3>
    <label for="gl-i">Yearly income from my investments that I could live on (EGP)</label><input id="gl-i" type="number" min="0" step="1000" value="${g.income || ""}" placeholder="for example 240000">
    <p class="small muted">Net, after costs. Focus compares it with what your projects are expected to bring in.</p>
    ${stage.length ? `<label style="margin-top:16px">Expected net a year from each project on your stage (EGP)</label>
      ${stage.map(p => `<div class="gl-row"><span dir="auto">${esc(p.name)}</span><input type="number" min="0" step="1000" data-gl="${esc(p.id)}" aria-label="${esc(p.name)}" value="${Number(p.yearNet) > 0 ? Number(p.yearNet) : ""}" placeholder="not set"></div>`).join("")}
      <p class="small muted">Your own estimate, from the project's study. Change it when real results come in.</p>` : ""}
    <div class="row"><button class="pill" id="gl-ok">Save</button><button class="b g" data-a="closeDlg">Cancel</button></div>`);
  $("gl-ok").onclick = () => {
    const v = Number($("gl-i").value), nets = [...$("dlg").querySelectorAll("[data-gl]")].map(el => [P(el.dataset.gl), Number(el.value)]);
    snap("goal");
    S.settings = { ...(S.settings || {}), goal: { ...(S.settings?.goal || {}), income: v > 0 ? v : 0 } };
    for (const [p, n] of nets) if (p) { if (n > 0) p.yearNet = n; else delete p.yearNet; }
    save(); closeDlg(); render(); toast("Goal saved", true);
  };
}
const planOrder = p => { const m = /^\s*(\d+)\s*[·.\-–)]/.exec(p.name || ""); return m ? +m[1] : Infinity; };
function rFocus() {
  const t = today(), rtl = s => /[\u0600-\u06FF]/.test(s) ? "rtl" : "ltr";
  fullBar("Focus", fdl(t));
  const onStage = S.projects.filter(p => !p.core && inMotion(p)).map(p => ({ p, ns: nextStep(p) }))
    .sort((a, b) => (a.ns ? a.ns.due : "9").localeCompare(b.ns ? b.ns.due : "9"));
  const waiting = S.projects.filter(p => !p.core && ["idea", "paper"].includes(p.stage)).map((p, i) => ({ p, i }))
    .sort((a, b) => planOrder(a.p) - planOrder(b.p) || a.i - b.i).map(x => x.p);
  const pid = p => `data-pid="${esc(p.id)}"`;
  const card = ({ p, ns }) => {
    const tr = trialStats(p), ended = p.stage === "trial" && tr && tr.ended, d = ns && dueInfo(ns.due), line = trialLine(p);
    const chip = ended ? `<span class="chip late">Trial ended</span>` : ns ? `<span class="chip ${d.c}">${esc(d.t)}</span>` : `<span class="chip late">No next step</span>`;
    const main = ended ? `<button class="pill" data-a="trialEnd" ${pid(p)}>Decide: scale, adjust or stop</button>`
      : ns ? `<button class="pill" data-a="xDone" data-id="${esc(ns.id)}">${I("i-check")}Done</button>`
      : `<button class="pill" data-a="nextFor" ${pid(p)}>Set the next step</button>`;
    return `<article class="fc fc-${p.stage}" dir="${rtl(p.name)}">
      <div class="fc-h"><button class="fc-n" data-a="openP" ${pid(p)} dir="auto">${esc(p.name)}</button><span class="stg s-${p.stage}">${SN[p.stage]}</span>${chip}</div>
      ${line ? `<div class="xtr ${tr.over ? "over" : ""}" dir="ltr"><b>Trial:</b> ${line}</div>` : ""}
      ${ns ? `<div><div class="fc-l">Next step</div><div class="fc-t" dir="auto">${esc(ns.title)}</div></div>` : ""}
      <div class="xa">${main}${p.stage === "trial" && p.trial && !ended ? `<button class="b" data-a="trialLog" ${pid(p)}>Log a result</button>` : ""}<button class="b g" data-a="openP" ${pid(p)}>Open</button></div></article>`;
  };
  const coreRow = p => { const ns = nextStep(p);
    return `<div class="fc-core" dir="${rtl(p.name)}"><button class="fc-n2" data-a="openP" ${pid(p)} dir="auto">${esc(p.name)}</button>${ns
      ? `<span class="muted" dir="auto">${esc(ns.title)}</span><span class="chip ${dueInfo(ns.due).c}">${esc(dueInfo(ns.due).t)}</span>`
      : `<span class="c-late">Needs a next step</span><button class="b sm" data-a="nextFor" ${pid(p)}>Set it</button>`}</div>`; };
  const nextCard = p => {
    const open = S.tasks.filter(x => x.pid === p.id && x.status !== "done"), first = nextStep(p) || open.find(x => x.kind !== "gate"), gates = openGates(p).length;
    return `<div class="fc-next" dir="${rtl(p.name)}"><div class="fc-nb"><button class="fc-n2" data-a="openP" ${pid(p)} dir="auto">${esc(p.name)}</button>
      <div class="small muted" dir="ltr" style="text-align:${rtl(p.name) === "rtl" ? "right" : "left"}">${SN[p.stage]}${gates ? ` · ${plural(gates, "open gate")}` : ""}${first ? "" : " · no steps yet"}</div>
      ${first ? `<div class="fc-first" dir="auto">${esc(first.title)}</div>` : ""}</div>
      <button class="b" data-a="openP" ${pid(p)}>Open</button></div>`;
  };
  const rest = waiting.length - 1;
  $("main").innerHTML = `<div class="fo">${goalCard()}
    <section><h2>On your stage <span class="n">${num(onStage.length)}</span></h2>
      <div class="fo-list">${onStage.map(card).join("") || `<p class="muted">Nothing is being executed yet. Open a project and move it to Small trial or Active.</p>`}</div>
      ${S.projects.filter(p => p.core).map(coreRow).join("")}</section>
    ${waiting.length ? `<section><h2>Next in your plan</h2>${nextCard(waiting[0])}
      <p class="fo-rest">${rest > 0 ? `${plural(rest, "more project")} ${rest === 1 ? "is" : "are"} waiting. ` : ""}<button class="lnk" data-a="goBoard">See all projects</button></p></section>` : ""}
  </div>`;
}
const fullBar = (title, sub, extra = "") => setBar(`<div class="tl"><div><h1>${title}</h1><p>${esc(sub)}</p></div></div>${extra}`);
function rReview() {
  const t = today(), last = S.reviews[S.reviews.length - 1];
  fullBar("Weekly review", fdl(t) + (last ? ` · last review ${plural(days(last.date, t), "day")} ago` : " · first review"), `<button class="b g" data-a="goWeek">${I("i-week")}Plan the week</button>`);
  const weekDone = x => x.status === "done" && x.doneAt && days(x.doneAt, t) <= 7;
  const done = S.tasks.filter(weekDone);
  const late = openT().filter(x => x.due && x.due < t && notParked(x.pid));
  const moving = S.projects.filter(inMotion);
  const draft = S.reviewDraft || {}, notes = draft.projects || {};
  const rtl = s => /[\u0600-\u06FF]/.test(s) ? "rtl" : "ltr";
  // One card per project being executed: what moved, its next step, and a line about where it stands.
  const card = p => {
    const st = stg(p), ns = nextStep(p), stuck = S.tasks.find(x => x.pid === p.id && x.status === "blocked");
    const moved = S.tasks.filter(x => x.pid === p.id && weekDone(x));
    return `<div class="xcard rv" dir="${rtl(p.name)}"><div class="xh"><span class="ring c-${st} ${isLive(p) ? "dot" : ""}"></span><button class="xn" data-a="openP" data-pid="${esc(p.id)}" dir="auto">${esc(p.name)}</button><span class="stg s-${st}">${p.core ? "Core" : SN[st]}</span>
        <span class="chip ${moved.length ? "ok" : "late"}">${moved.length ? `${plural(moved.length, "task")} done this week` : "Nothing done this week"}</span></div>
      ${trialLine(p) ? `<div class="xtr" dir="ltr"><b>Trial:</b> ${trialLine(p)}</div>` : ""}
      ${moved.length ? `<ul class="rv-done">${moved.slice(0, 5).map(x => `<li dir="auto">${esc(x.title)}</li>`).join("")}</ul>` : ""}
      ${stuck ? `<div class="xw" dir="auto">Stuck: ${esc(stuck.title)}${stuck.blockedBy ? ` — ${esc(stuck.blockedBy)}` : ""} <button class="b sm" data-a="xUnstuck" data-id="${esc(stuck.id)}">It's moving again</button></div>` : ""}
      <div class="rv-row"><span class="rv-l">Next step</span>${ns
        ? `<span class="rv-t" dir="auto">${esc(ns.title)}</span><input type="date" data-rvdue="${esc(ns.id)}" value="${esc(ns.due)}" aria-label="Date of the next step"><button class="b sm" data-a="xDone" data-id="${esc(ns.id)}">Done</button>`
        : `<input class="rv-in" data-rvnew="${esc(p.id)}" dir="auto" placeholder="One small, clear step"><input type="date" data-rvnewd="${esc(p.id)}" value="${addDays(t, 3)}" aria-label="Date"><button class="pill sm" data-rvadd="${esc(p.id)}">Add</button>`}</div>
      <input class="rv-note" data-rvnote="${esc(p.id)}" dir="auto" placeholder="Where is it now? One line for this week" value="${esc(notes[p.id] || "")}"></div>`;
  };
  const lt = t => `<bdi dir="ltr">${esc(t)}</bdi>`;
  const snapLine = x => `<li dir="auto"><b>${N(x.name)}</b>${x.note ? `: ${N(x.note)}` : ""}
    <div class="small muted">${lt(plural(x.done, "task") + " done")} · ${x.next ? `${lt("next:")} ${N(x.next)}${x.due ? " " + lt("(" + fd(x.due) + ")") : ""}` : lt("no next step")}</div></li>`;
  $("main").innerHTML = `<section style="margin-top:0"><h2>Project by project <span class="n">${num(moving.length)}</span></h2>
      <div class="xlist">${moving.map(card).join("") || `<p class="muted">No project is active or in a small trial.</p>`}</div></section>
    <section><div class="two-col"><div>
      <label class="q" for="rv-did" style="margin-top:0">What did I do?</label><textarea id="rv-did" dir="auto">${esc(draft.did || "")}</textarea>
      <label class="q" for="rv-stuck">Where did I get stuck?</label><textarea id="rv-stuck" dir="auto">${esc(draft.stuck || "")}</textarea>
      <label class="q" for="rv-next">What's the next step?</label><textarea id="rv-next" dir="auto">${esc(draft.next || "")}</textarea>
      <div class="row"><button class="pill" id="rv-save">Save review</button></div>
    </div><div>
      <h2>Done in the last 7 days <span class="n">${num(done.length)}</span></h2>
      <ul class="plain">${done.map(x => `<li dir="auto"><b>${esc(P(x.pid)?.name)}:</b> ${esc(x.title)}</li>`).join("") || `<li class="muted">No tasks marked done</li>`}</ul>
      ${late.length ? `<h2 style="margin-top:18px">Overdue <span class="n">${num(late.length)}</span></h2><ul class="plain">${late.slice(0, 8).map(x => `<li dir="auto"><b>${esc(P(x.pid)?.name)}:</b> ${esc(x.title)}</li>`).join("")}</ul>` : ""}
      <section><h2>Past reviews</h2>${S.reviews.slice().reverse().map(r => `<details class="past"><summary>${esc(fdl(r.date))}</summary><p dir="auto"><b>What I did:</b> ${esc(r.did)}</p><p dir="auto"><b>Stuck:</b> ${esc(r.stuck)}</p><p dir="auto"><b>Next:</b> ${esc(r.next)}</p>${(r.projects || []).length ? `<ul class="rv-past">${r.projects.map(snapLine).join("")}</ul>` : ""}</details>`).join("") || `<p class="muted small">None yet</p>`}</section>
    </div></div></section>`;
  const setDraft = (k, v) => { S.reviewDraft = { ...(S.reviewDraft || {}), [k]: v }; save(); };
  for (const k of ["did", "stuck", "next"]) $("rv-" + k).oninput = e => setDraft(k, e.target.value);
  for (const el of document.querySelectorAll("[data-rvnote]")) el.oninput = e => setDraft("projects", { ...((S.reviewDraft || {}).projects || {}), [el.dataset.rvnote]: e.target.value });
  for (const el of document.querySelectorAll("[data-rvdue]")) el.onchange = e => { const x = T(el.dataset.rvdue); if (x && e.target.value) { x.due = e.target.value; save(); render(); } };
  for (const b of document.querySelectorAll("[data-rvadd]")) b.onclick = () => {
    const p = P(b.dataset.rvadd), title = document.querySelector(`[data-rvnew="${CSS.escape(p.id)}"]`).value.trim(), due = document.querySelector(`[data-rvnewd="${CSS.escape(p.id)}"]`).value;
    if (!title || !due) return toast("Write the step and give it a date");
    S.tasks.push(newTask(p.id, (firstOpen(p) && firstOpen(p).phase) || p.phases[p.phases.length - 1].id, title, due)); save(); render();
  };
  $("rv-save").onclick = () => {
    const d = S.reviewDraft || {}, pn = d.projects || {};
    const projects = moving.map(p => { const ns = nextStep(p); return { pid: p.id, name: p.name, stage: stg(p), note: (pn[p.id] || "").trim(), done: S.tasks.filter(x => x.pid === p.id && weekDone(x)).length, next: ns ? ns.title : "", due: ns ? ns.due : "" }; });
    const r = { date: t, did: $("rv-did").value.trim(), stuck: $("rv-stuck").value.trim(), next: $("rv-next").value.trim(), projects };
    if (!r.did && !r.stuck && !r.next && !projects.some(x => x.note)) return toast("Write at least one line first");
    const i = S.reviews.findIndex(x => x.date === r.date); if (i >= 0) S.reviews[i] = r; else S.reviews.push(r);
    S.reviewDraft = {}; save(); render(); toast("Review saved");
  };
}

/* ================= FUND ================= */
function rFund() {
  const E = S.fund.entries.slice().sort((a, b) => a.m.localeCompare(b.m)), tot = E.reduce((s, e) => s + e.a, 0), g = S.fund.goal, pc = Math.min(100, tot / g * 100);
  const avg = E.length ? tot / E.length : 0, left = Math.max(0, g - tot), tm = today().slice(0, 7), mx = Math.max(1, ...E.map(e => e.a));
  fullBar("Fund", `Goal ${num(g)} EGP`);
  $("main").innerHTML = `<div class="muted">Saved so far</div><div class="big">${num(tot)} EGP</div>
    <div class="meter fmeter"><i style="width:${pc}%"></i></div>
    <div class="kpis"><div><b>${num(pc)}%</b><span>of the goal</span></div><div><b>${num(left)}</b><span>EGP to go</span></div><div><b>${num(avg)}</b><span>average a month</span></div>${avg > 0 && left > 0 ? `<div><b>${num(Math.ceil(left / avg))}</b><span>more months at that pace</span></div>` : ""}</div>
    <section class="card"><h2 style="color:var(--ink)">Log a month</h2><div class="form">
      <div><label for="f-m">Month</label><input type="month" id="f-m" value="${tm}"></div>
      <div><label for="f-a">Put into the fund (EGP)</label><input type="number" id="f-a" min="0" step="100"></div>
      <button class="pill" id="f-add">Log</button></div>
      <p class="small muted">${E.some(e => e.m === tm) ? "This month is logged ✓ Logging it again asks whether to add or replace." : "This month isn't logged yet."}</p></section>
    <section><h2>Months</h2>${E.length ? `<div class="list">${E.slice().reverse().map(e => `<div class="mrow"><span>${esc(fm(e.m))}</span><span class="mb"><i style="width:${e.a / mx * 100}%"></i></span><b>${num(e.a)}</b><button class="b sm g" data-a="delMonth" data-m="${esc(e.m)}">✕</button></div>`).join("")}</div>` : `<p class="muted small">No months logged yet</p>`}</section>`;
  // Projects with an estimate: how far the savings go.
  const planned = S.projects.filter(p => !p.core && p.stage !== "parked" && p.money?.estimate != null).map(p => ({ p, m: projectMoney(p) }))
    .sort((a, b) => ["active", "trial", "paper", "idea"].indexOf(a.p.stage) - ["active", "trial", "paper", "idea"].indexOf(b.p.stage));
  const need = planned.reduce((n, x) => n + Math.max(0, x.m.left), 0), spentAll = S.projects.reduce((n, p) => n + projectMoney(p).spent, 0);
  if (planned.length || spentAll) $("main").insertAdjacentHTML("beforeend", `<section><h2>Savings and project costs</h2>
    <div class="kpis"><div><b>${num(tot)}</b><span>EGP saved</span></div><div><b>${num(need)}</b><span>EGP still needed by planned projects</span></div>
      <div><b class="${tot >= need ? "c-green" : "c-late"}">${tot >= need ? "Covered" : num(need - tot)}</b><span>${tot >= need ? "your savings cover them" : "EGP short"}</span></div><div><b>${num(spentAll)}</b><span>EGP spent on projects so far</span></div></div>
    ${planned.length ? `<div class="list">${planned.map(({ p, m }) => `<div class="mrow pc"><button class="lnk" data-a="openP" data-pid="${esc(p.id)}">${N(p.name)}</button><span class="stg s-${p.stage}">${SN[p.stage]}</span><span class="mb"><i style="width:${m.pct}%"></i></span><b><bdi dir="ltr">${num(m.spent)} / ${num(m.est)}</bdi></b></div>`).join("")}</div>` : `<p class="small muted">Give projects an estimated cost on their page to see if your savings cover them.</p>`}</section>`);
  $("f-add").onclick = () => {
    const m = $("f-m").value, v = $("f-a").value, a = Number(v); if (!m || v === "" || !(a >= 0)) return;
    const e = S.fund.entries.find(x => x.m === m);
    if (!e) { snap("log month"); S.fund.entries.push({ m, a }); save(); render(); toast(`${fm(m)}: ${num(a)} EGP logged`, true); return; }
    if (Number(e.a) === a) return toast(`${fm(m)} is already ${num(a)} EGP`);
    const set = (n, how) => { closeDlg(); snap("change month"); const old = e.a; e.a = n; save(); render(); toast(`${fm(m)}: ${num(old)} → ${num(n)} EGP (${how})`, true); };
    dlg(`<h3>${esc(fm(m))} is already logged</h3><p>It shows <b>${num(e.a)} EGP</b>. What should <b>${num(a)} EGP</b> do?</p>
      <div class="pick"><button class="b" id="fm-add">Add it: ${num(e.a)} + ${num(a)} = ${num(Number(e.a) + a)} EGP</button><button class="b" id="fm-rep">Replace it: the month becomes ${num(a)} EGP</button></div>
      <div class="row"><button class="b g" data-a="closeDlg">Cancel</button></div>`);
    $("fm-add").onclick = () => set(Number(e.a) + a, "added");
    $("fm-rep").onclick = () => set(a, "replaced");
  };
}

/* ================= actions ================= */
const actions = {
  closeDlg, closeDrawer, settings: settingsDlg, undo,
  prev: () => step(-1), next: () => step(1),
  pmode: d => { pMode = d.m; if (d.m !== "list") lastOverview = d.m; render(); },
  backOv: () => { pMode = lastOverview; render(); },
  setG: d => { pGroup = d.g; render(); },
  ptab: d => { pTab = d.k; sel.projects = null; render(); }, ttab: d => { tTab = d.k; render(); }, ctab: d => { cTab = d.k; sel.contacts = null; render(); },
  clearG: () => { pGroup = ""; render(); }, filterG: d => { pGroup = d.g; pMode = lastOverview; go("projects"); },
  newTask: newTaskDlg, newProject: projectDlg,
  newContact: () => { const c = { id: uid(), pid: cProj || (S.projects.find(p => S.contacts.some(x => x.pid === p.id)) || S.projects[0]).id, name: "New contact", kind: "", area: "", phone: "", address: "", map: "", status: "new", follow: "", notes: "" }; S.contacts.push(c); save(); cTab = "all"; go("contacts", c.id); setTimeout(() => { $("c-name")?.focus(); $("c-name")?.select(); }, 30); },
  openP: d => { pGroup = ""; if (pMode !== "list") { lastOverview = pMode; pMode = "list"; } openProject(d.pid); },
  toContact: d => { cProj = ""; cTab = "all"; go("contacts", d.id); },
  toContacts: d => { cProj = d.pid || ""; cTab = "all"; go("contacts", null); },
  nextFor: d => nextDlg(P(d.pid)),
  stagePlan: d => { const p = P(d.pid); if (p) stagePlanDlg(p); },
  planEdit: d => planEditorDlg(d.g || "*", d.st || "paper"),
  trialSet: d => { const p = P(d.pid); if (p) trialDlg(p); },
  spendLog: d => { const p = P(d.pid); if (p) spendDlg(p); },
  spendEst: d => { const p = P(d.pid); if (p) estimateDlg(p); },
  trialLog: d => { const p = P(d.pid); if (p) trialLogDlg(p); },
  trialEnd: d => { const p = P(d.pid); if (p) trialEndDlg(p); },
  xDone: d => toggleDone(T(d.id), true),
  xLater: d => { const t = T(d.id); if (!t) return; snap("postpone"); t.due = addDays(today(), +d.n); save(); render(); toast(`Moved to ${fd(t.due)}`, true); },
  xStuck: d => { const t = T(d.id); if (t) stuckDlg(t); },
  xUnstuck: d => { const t = T(d.id); if (!t) return; snap("unstuck"); t.status = "todo"; save(); render(); const p = P(t.pid); if (p && !nextStep(p)) nextDlg(p); },
  xPark: d => { const p = P(d.pid); if (!p) return; snap("park"); setStage(p, "parked"); toast(`Parked: ${p.name}`, true); },
  xAdvance: d => { const p = P(d.pid), to = { idea: "paper", paper: "trial" }[p?.stage]; if (to) { setStage(p, to); toast(`${p.name} → ${SN[to]}`); } },
  doneNext: d => { const n = nextStep(P(d.pid)); if (n) toggleDone(n, true); },
  doneT: d => { if (drawerId) closeDrawer(); toggleDone(T(d.id), true); },
  reopenT: d => { toggleDone(T(d.id), false); if (drawerId) openDrawer(d.id); },
  delTask: d => { snap(); S.tasks = S.tasks.filter(x => x.id !== d.id); save(); closeDrawer(); render(); toast("Task deleted", true); },
  fu3: d => { const c = C(d.id); c.follow = addDays(today(), 3); if (c.status === "new") c.status = "noanswer"; save(); render(); toast("Follow-up set for " + fd(c.follow)); },
  earlier: d => { earlier[d.pid] = true; render(); },
  expand: d => { expanded[d.f] = true; render(); },
  toggleDone: d => { showDone[d.pid] = !showDone[d.pid]; render(); },
  addPhase: d => textDlg("New step", "", v => { if (v.trim()) P(d.pid).phases.push({ id: uid(), name: v.trim(), note: "" }); }),
  renamePhase: d => { const f = P(d.pid).phases.find(x => x.id === d.f); textDlg("Step name", f.name, v => { if (v.trim()) f.name = v.trim(); }); },
  // Deleting a step deletes its study notes too: ask first when there are any, and allow undo.
  delPhase: d => {
    const p = P(d.pid), f = p && p.phases.find(x => x.id === d.f); if (!f || p.phases.length < 2) return;
    const del = () => { snap("delete step"); p.phases = p.phases.filter(x => x.id !== f.id); save(); render(); toast(`Step deleted: ${f.name}`, true); };
    const note = (f.note || "").trim();
    if (!note) return del();
    confirmDlg(`Delete the step "${f.name}"?`, `<p>Its study notes will be deleted with it:</p><div class="bubble cf-prev" dir="auto">${esc(note.length > 240 ? note.slice(0, 240) + "…" : note)}</div><p class="small muted">You can undo right after.</p>`, "Delete the step and its notes", del);
  },
  editNote: d => { const f = P(d.pid).phases.find(x => x.id === d.f); textDlg("Study · " + f.name, f.note || "", v => { f.note = v; }, { area: 1 }); },
  pmenu: d => { const p = P(d.pid); menuDlg(p.name, [
    ["Add a step", () => actions.addPhase(d)],
    ...(S.groups || []).filter(g => g.id !== grp(p)).map(g => [`Move to ${N(g.name)}`, () => { p.group = g.id; save(); render(); }]),
    ...(S.projects.some(x => x !== p && !x.core) ? [["Bring other projects in…", () => absorbProjectsDlg(p)]] : []),
    ...(p.core || S.projects.length < 2 ? [] : [["Move into another project…", () => mergeProjectDlg(p)]]),
    ...(p.core ? [] : [["Delete project…", () => deleteProjectDlg(p)]])]); },
  tmenu: d => { const t = T(d.id); menuDlg(t.title, [["Delete task", () => { snap(); S.tasks = S.tasks.filter(x => x !== t); sel.today = null; save(); render(); toast("Task deleted", true); }]]); },
  cmenu: d => { const c = C(d.id); menuDlg(c.name, [["Delete contact", () => { snap(); S.contacts = S.contacts.filter(x => x !== c); sel.contacts = null; save(); render(); toast("Contact deleted", true); }]]); },
  delMonth: d => { snap(); S.fund.entries = S.fund.entries.filter(x => x.m !== d.m); save(); render(); toast("Month removed", true); },
  copy: (d, el) => navigator.clipboard.writeText(d.v).then(() => { el.textContent = "Copied"; setTimeout(() => el.textContent = "Copy", 1200); }),
  map: d => window.store?.open(d.v),
  reveal: () => window.store?.reveal(),
  saveRetry: () => { dirty = true; writeNow(); },
  restoreList: async () => {
    const list = await window.store.backups().catch(() => null);
    if (!list) return toast("Couldn't read the backups folder.");
    restoreDlg(list);
  },
  wkPick: d => { const x = T(d.id); if (x) wkPickDlg(x); },
  goWeek: () => go("week"),
  goalEdit: () => goalDlg(),
  goBoard: () => { pGroup = ""; if (pMode === "list") pMode = lastOverview; sel.projects = null; go("projects"); },
  todayPlan: () => go("today", null),
};
$("reveal").onclick = () => window.store?.reveal();
$("settings").onclick = settingsDlg;

/* ================= toast & keys ================= */
let tt0;
function toast(msg, canUndo) {
  const t = $("toast");
  t.innerHTML = `<span>${N(msg)}</span>${canUndo && undoSlot.available() ? `<button data-a="undo">Undo</button>` : ""}`;
  t.hidden = false; clearTimeout(tt0); tt0 = setTimeout(hideToast, 5000);
}
function hideToast() { $("toast").hidden = true; }
function hideUndoToast() { if ($("toast").querySelector('[data-a="undo"]')) hideToast(); }
addEventListener("keydown", e => {
  if (!S) return;
  const typing = e.target.closest?.("input,textarea,select");
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && undoSlot.available() && !typing) { e.preventDefault(); undo(); }
  if (e.key === "Escape") { if (!$("ov").hidden) closeDlg(); else if (!$("drawer").hidden) closeDrawer(); }
  if (!typing && $("ov").hidden && LIST.includes(view) && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); step(e.key === "ArrowDown" ? 1 : -1); }
});

/* ================= recovery ================= */
// Shown instead of the app when data.json cannot be opened safely. Nothing is
// saved while it is shown; main.js refuses saves as well.
const PROBLEM = {
  missing: () => "The data file (data.json) is missing, but the data folder still has backups or other copies of your data. The app did not create a new file, so nothing was overwritten.",
  "read-error": p => `The data file exists but could not be read (${p.code || "unknown error"}).`,
  empty: () => "The data file is empty. This can happen after a crash, a power cut or a full disk.",
  "invalid-json": p => `The data file is damaged: it is not valid JSON${p.position != null ? `, near character ${num(p.position)}` : ""}.`,
  "not-object": () => "The data file does not contain project data.",
  "newer-version": p => `The data file was written by a newer version of Projects Tracker (format ${p.version}). This version can only open format 3.`,
  "older-version": p => `The data file uses an older format (${p.version}). Automatic conversion is turned off to protect your data.`,
  "unknown-version": () => "The data file has no format version this app recognises.",
  "bad-structure": p => `The data file is missing parts the app needs: ${(p.missing || []).join(", ")}.`,
  "ipc-error": () => "The app could not ask for the data file."
};
/* ---------- restore a backup ---------- */
const kbOf = n => n == null ? "size unknown" : num(Math.max(1, Math.round(n / 1024))) + " KB";
function backupLabel(b) {
  if (b.path === "data.prev.json") return "Copy from before the last save";
  const m = /data-(\d{4}-\d{2}-\d{2})\.json$/.exec(b.path || b.name || "");
  return m ? "Daily backup of " + pd(m[1]).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : (b.name || b.path);
}
const RESTORE_NOTE = "A daily backup holds your data as it was before that day's first change.";
// Asks the main process to put the chosen copy in place of data.json (it keeps
// the current file as data.before-restore-….json first), then reloads. Saving
// is turned off before the reload so the page cannot write its old data over
// the restored file.
async function restoreAndReload(b) {
  if (fileOn) saveBeforeClose(); // the kept copy then includes anything just typed
  const r = await window.store.restore(b.path);
  fileOn = false; dirty = false; clearTimeout(wt); wt = null;
  try { sessionStorage.setItem("pt-restored", JSON.stringify({ label: backupLabel(b), keptAs: r && r.keptAs })); } catch {}
  location.reload();
}
const restoreBody = b => `<p>The app will show your data as it was in <b>${esc(backupLabel(b))}</b> (${esc(kbOf(b.bytes))}). Changes made after it will not be in the app.</p>
  <p class="small muted">Nothing is lost: the data file you have now is kept next to it as <code>data.before-restore-….json</code>. The backup itself is not changed.</p>`;
function restoreDlg(list) {
  dlg(`<h3>Restore from a backup</h3><p class="small muted">${RESTORE_NOTE}</p>
    ${list.length ? `<ul class="rec-list">${list.map((b, i) => `<li><span class="bk-n">${esc(backupLabel(b))}</span><span class="small muted">${esc(kbOf(b.bytes))}</span>${b.valid
      ? `<button class="pill sm" data-bk="${i}">Restore…</button>` : `<span class="c-late small">cannot be opened</span>`}</li>`).join("")}</ul>`
      : `<p class="muted">No backups yet. The first one is made the first time you change something on a new day.</p>`}
    <div class="row"><button class="b g" data-a="closeDlg">Close</button></div>`);
  $("dlg").querySelectorAll("[data-bk]").forEach(btn => btn.onclick = () => {
    const b = list[+btn.dataset.bk];
    confirmDlg(`Restore this backup?`, restoreBody(b), "Restore this copy", () =>
      restoreAndReload(b).catch(e => toast("Couldn't restore: " + (e && e.message || "unknown error"))));
  });
}
function showRecovery(r, info) {
  const p = (r && r.problem) || { kind: "ipc-error" }, backups = (r && r.backups) || [], kept = r && r.preserved;
  const newest = backups.find(b => b.valid);
  const kb = kbOf;
  $("app").hidden = true;
  const el = $("recovery");
  el.innerHTML = `<div class="rec-card" role="alertdialog" aria-modal="true" aria-labelledby="rec-t" aria-describedby="rec-d">
    ${info && info.testMode ? `<p class="rec-test">TEST DATA folder</p>` : ""}
    <h1 id="rec-t">Your data could not be opened safely</h1>
    <p id="rec-d">${esc((PROBLEM[p.kind] || PROBLEM["ipc-error"])(p))}</p>
    <p class="rec-ok">Nothing has been changed or overwritten. Saving stays off until this is fixed.</p>
    ${kept && kept.name ? `<p>An extra copy of the file, exactly as it was found, is kept next to it as <code>${esc(kept.name)}</code>.</p>`
      : kept && kept.error ? `<p class="warn">The app could not make an extra copy of the file (${esc(kept.error)}). The file itself has still not been changed.</p>` : ""}
    <h2>Copies you can restore from</h2>
    <p class="small muted">${RESTORE_NOTE}</p>
    ${backups.length ? `<ul class="rec-list">${backups.map((b, i) => `<li><span class="bk-n">${esc(backupLabel(b))} <code>${esc(b.path || b.name)}</code></span><span>${esc(kb(b.bytes))}</span>${b.valid && window.store?.restore
      ? `<button class="pill sm" data-r="restore" data-i="${i}">Restore…</button>` : `<span class="${b.valid ? "c-green" : "c-late"}">${b.valid ? "looks valid" : "cannot be opened"}</span>`}</li>`).join("")}</ul>` : `<p class="muted">No backups found.</p>`}
    <details class="rec-hand"><summary>Or restore a backup by hand</summary>
    <ol class="rec-steps">
      <li>Click <b>Show data folder</b>, then quit Projects Tracker with ⌘Q.</li>
      <li>In the data folder, move <code>data.json</code> (if it is there) to your Desktop. Do not delete it.</li>
      <li>${newest && newest.path === "data.prev.json"
        ? `Make a copy of <code>data.prev.json</code>, the newest copy that looks valid. It is in the data folder itself.`
        : `Open the <code>backups</code> folder and copy ${newest ? `<code>${esc(newest.name)}</code>, the newest backup that looks valid,` : "the newest backup that looks valid"} into the data folder.`}</li>
      <li>Rename the copy to <code>data.json</code>, then open Projects Tracker again.</li>
    </ol></details>
    <div class="row"><button class="pill" data-r="reveal">Show data folder</button>${p.kind === "missing" ? `<button class="b g" data-r="fresh">Start with sample data instead…</button>` : ""}</div>
    <div id="rec-confirm"></div></div>`;
  el.hidden = false;
  el.onclick = async e => {
    const b = e.target.closest("[data-r]"); if (!b) return;
    if (b.dataset.r === "reveal") return window.store?.reveal();
    if (b.dataset.r === "fresh") {
      $("rec-confirm").innerHTML = `<div class="warnbox">This creates a new data file with sample projects. Your backups stay where they are. <div class="row"><button class="pill" data-r="fresh-yes">Create sample data</button><button class="b g" data-r="fresh-no">Cancel</button></div></div>`;
    }
    if (b.dataset.r === "fresh-no" || b.dataset.r === "restore-no") $("rec-confirm").innerHTML = "";
    if (b.dataset.r === "restore") {
      const bk = backups[+b.dataset.i];
      $("rec-confirm").innerHTML = `<div class="warnbox">${restoreBody(bk)}<div class="row"><button class="pill" data-r="restore-yes" data-i="${b.dataset.i}">Restore this copy</button><button class="b g" data-r="restore-no">Cancel</button></div></div>`;
      $("rec-confirm").querySelector("button")?.focus();
    }
    if (b.dataset.r === "restore-yes") {
      b.disabled = true;
      try { await restoreAndReload(backups[+b.dataset.i]); }
      catch (err) { $("rec-confirm").innerHTML = `<div class="warn">Couldn't restore: ${esc(err && err.message || "unknown error")}. Nothing was changed.</div>`; }
    }
    if (b.dataset.r === "fresh-yes") {
      const ok = await window.store.startFresh().catch(() => false);
      if (!ok) { $("rec-confirm").innerHTML = `<div class="warn">A data file appeared in the meantime, so nothing was created. Quit and open the app again.</div>`; return; }
      S = JSON.parse(JSON.stringify(window.SEED)); fileOn = true; save();
      el.hidden = true; $("app").hidden = false; setStoreLabel(info); render();
    }
  };
  setTimeout(() => el.querySelector("button")?.focus(), 30);
}
let storeInfo = null;
function setStoreLabel(info) {
  storeInfo = info;
  const el = $("store");
  if (info && info.testMode) document.body.classList.add("testdata");
  el.classList.toggle("unsaved", !!saveErr);
  if (saveErr) el.innerHTML = "Not saved<br>Trying again…";
  else if (info && info.testMode) el.innerHTML = "TEST DATA<br>Not your real data";
  else el.innerHTML = window.store ? `Projects Tracker<br>Saved on this Mac${savedAt ? " · " + savedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : ""}` : "Preview<br>Saved in this browser";
}

/* ================= boot ================= */
// Seed data is written only on a true first launch (no data.json and no
// earlier copies). Any other problem shows the recovery screen.
(async () => {
  const clone = o => JSON.parse(JSON.stringify(o));
  if (!window.store) { // opened as a plain web page: sample data kept in this browser only
    let raw = null; try { raw = localStorage.getItem("pt-v2"); } catch {}
    const c = PTCore.classifyData(raw);
    S = c.ok ? c.data : clone(window.SEED);
    setStoreLabel(null); render(); return;
  }
  if (window.store.mac) document.body.classList.add("desk");
  try { window.store.onNavigate?.(v => { if (S && ["today", "week"].includes(v)) go(v); }); } catch {}
  const info = window.store.info ? await window.store.info().catch(() => null) : null;
  let r;
  try { r = await window.store.load(); } catch { r = null; }
  if (r && r.status === "ready") {
    const c = PTCore.classifyData(r.text);
    if (!c.ok) return showRecovery({ problem: c, backups: [] }, info);
    S = c.data;
  } else if (r && r.status === "first-run") {
    S = clone(window.SEED);
    fileOn = true; save();
  } else return showRecovery(r, info);
  fileOn = true;
  setStoreLabel(info);
  render();
  let done = null; try { done = JSON.parse(sessionStorage.getItem("pt-restored") || "null"); sessionStorage.removeItem("pt-restored"); } catch {}
  if (done) toast(`Restored: ${done.label}.${done.keptAs ? ` The data from before is kept as ${done.keptAs}.` : ""}`);
})();
}
