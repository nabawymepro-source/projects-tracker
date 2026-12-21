// Logic shared by the page (app.js) and the main process (storage.js).
// No DOM and no Node APIs, so it can be tested with node:test.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PTCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CURRENT_VERSION = 3;

  // Decides whether the text of data.json can be opened safely.
  // Returns { ok: true, data } or { ok: false, kind, ... }. Problem details
  // never include the file's own text, so they are safe to show and log.
  function classifyData(text) {
    if (typeof text !== "string" || !text.trim()) return { ok: false, kind: "empty" };
    let d;
    try { d = JSON.parse(text); } catch (e) {
      const m = /position (\d+)/.exec(String(e && e.message));
      return { ok: false, kind: "invalid-json", position: m ? Number(m[1]) : null };
    }
    if (!d || typeof d !== "object" || Array.isArray(d)) return { ok: false, kind: "not-object" };
    if (d.v !== CURRENT_VERSION) {
      if (Number.isInteger(d.v) && d.v > CURRENT_VERSION) return { ok: false, kind: "newer-version", version: d.v };
      if (Number.isInteger(d.v) && d.v >= 0) return { ok: false, kind: "older-version", version: d.v };
      return { ok: false, kind: "unknown-version" };
    }
    const missing = ["projects", "tasks", "contacts", "reviews"].filter(k => !Array.isArray(d[k]));
    if (!d.fund || typeof d.fund !== "object" || !Array.isArray(d.fund.entries)) missing.push("fund.entries");
    if (d.groups !== undefined && !Array.isArray(d.groups)) missing.push("groups");
    if (missing.length) return { ok: false, kind: "bad-structure", missing };
    return { ok: true, data: d };
  }

  // Single-level undo: "undo the most recent modification", nothing older.
  // take() is called just before an undoable change. Every save calls
  // noteChange(): the first call after take() belongs to that change; any
  // later one is a newer modification, so the slot is emptied (returns true).
  function createUndoSlot() {
    let snapshot = null, pending = false, label = "";
    return {
      take(state, what) { snapshot = JSON.stringify(state); pending = true; label = what || ""; },
      noteChange() {
        if (pending) { pending = false; return false; }
        if (snapshot === null) return false;
        snapshot = null; label = "";
        return true;
      },
      available: () => snapshot !== null,
      label: () => label,
      restore() {
        if (snapshot === null) return null;
        const s = JSON.parse(snapshot);
        snapshot = null; pending = false; label = "";
        return s;
      }
    };
  }

  // Edits typed into a field are applied after a short pause, so a save is not
  // sent on every key. Each field+record has one waiting edit at most.
  // flush() applies every waiting edit at once: before an undo snapshot,
  // before undo, and when the window loses focus or closes. A waiting edit's
  // `after` (a UI refresh) runs when its pause ends, and on flush only if
  // asked, so a flush inside a click never redraws the page under the pointer.
  function createDeferredEdits(setT = setTimeout, clearT = clearTimeout) {
    const waiting = new Map();
    return {
      defer(key, apply, ms, after) {
        const old = waiting.get(key);
        if (old) clearT(old.timer);
        waiting.set(key, { apply, after, timer: setT(() => { waiting.delete(key); apply(); if (after) after(); }, ms) });
      },
      flush({ refresh = false } = {}) {
        const list = [...waiting.values()];
        waiting.clear();
        for (const e of list) { clearT(e.timer); e.apply(); }
        if (refresh) for (const e of list) if (e.after) e.after();
        return list.length;
      },
      size: () => waiting.size
    };
  }

  // What the morning reminder says for `day` (YYYY-MM-DD): steps due today and
  // overdue (projects not parked), trials past their end date, follow-ups due,
  // and projects in progress without a dated next step.
  function morningSummary(d, day) {
    const parked = new Set(d.projects.filter(p => p.stage === "parked").map(p => p.id));
    const name = id => (d.projects.find(p => p.id === id) || {}).name || "";
    const open = d.tasks.filter(t => t.status !== "done" && !parked.has(t.pid));
    const late = open.filter(t => t.due && t.due < day).sort((a, b) => a.due.localeCompare(b.due));
    const now = open.filter(t => t.due === day);
    const trials = d.projects.filter(p => p.stage === "trial" && p.trial && p.trial.end && p.trial.end < day);
    const follow = d.contacts.filter(c => c.follow && c.follow <= day && !parked.has(c.pid) && !["signed", "declined"].includes(c.status));
    const moving = d.projects.filter(p => p.core || p.stage === "active" || p.stage === "trial");
    const noNext = moving.filter(p => !open.some(t => t.pid === p.id && t.due && !["blocked", "onhold"].includes(t.status)));
    const lines = [...now, ...late].slice(0, 3).map(t => `${t.title} (${name(t.pid)})`);
    for (const p of trials.slice(0, 1)) lines.push(`Trial ended: ${p.name}`);
    return { today: now.length, late: late.length, trialsEnded: trials.length, follow: follow.length, noNext: noNext.length, lines,
      empty: !now.length && !late.length && !trials.length && !follow.length };
  }

  return { CURRENT_VERSION, classifyData, createUndoSlot, createDeferredEdits, morningSummary };
});
