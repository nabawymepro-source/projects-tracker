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

  return { CURRENT_VERSION, classifyData, createUndoSlot };
});
