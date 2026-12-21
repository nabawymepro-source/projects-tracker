"use strict";
// classifyData decides whether data.json may be opened. Pure logic, no files.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { classifyData, CURRENT_VERSION } = require("../app/core.js");

const valid = (extra = {}) => ({ v: 3, groups: [], projects: [], tasks: [], contacts: [], reviews: [], fund: { goal: 240000, entries: [] }, ...extra });
const kind = text => classifyData(text).kind;

test("a complete v3 file is accepted, unknown fields included", () => {
  const r = classifyData(JSON.stringify(valid({ customField: "kept" })));
  assert.equal(r.ok, true);
  assert.equal(r.data.customField, "kept");
  assert.equal(CURRENT_VERSION, 3);
});

test("the bundled sample seed is itself accepted, so a first launch cannot lock the app", () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "app", "seed.js"), "utf8"), sandbox);
  assert.equal(classifyData(JSON.stringify(sandbox.window.SEED)).ok, true);
});

test("empty, whitespace and non-string input are 'empty'", () => {
  for (const x of ["", "   \n", null, undefined, 42]) assert.equal(kind(x), "empty");
});

test("broken JSON is 'invalid-json' and the result never contains the file's text", () => {
  const text = '{"v":3,"projects":[{"name":"SECRET_MARKER_123"';
  const r = classifyData(text);
  assert.equal(r.ok, false);
  assert.equal(r.kind, "invalid-json");
  assert.ok(!JSON.stringify(r).includes("SECRET_MARKER_123"));
});

test("valid JSON that is not an object is 'not-object'", () => {
  for (const x of ["null", "[]", "5", '"text"', "true"]) assert.equal(kind(x), "not-object", x);
});

test("versions other than 3 are never opened", () => {
  assert.deepEqual(classifyData(JSON.stringify(valid({ v: 4 }))), { ok: false, kind: "newer-version", version: 4 });
  assert.deepEqual(classifyData(JSON.stringify(valid({ v: 2 }))), { ok: false, kind: "older-version", version: 2 });
  for (const v of ["3", null, 3.5, -1]) assert.equal(kind(JSON.stringify(valid({ v }))), "unknown-version", String(v));
  const noV = valid(); delete noV.v;
  assert.equal(kind(JSON.stringify(noV)), "unknown-version");
});

test("a v3 file missing parts the app needs is 'bad-structure' and names them", () => {
  const d = valid(); delete d.tasks; d.fund = { goal: 1 };
  assert.deepEqual(classifyData(JSON.stringify(d)), { ok: false, kind: "bad-structure", missing: ["tasks", "fund.entries"] });
  assert.equal(kind(JSON.stringify(valid({ groups: {} }))), "bad-structure");
  const noGroups = valid(); delete noGroups.groups;
  assert.equal(classifyData(JSON.stringify(noGroups)).ok, true, "groups is optional, as in app.js");
});

// R1.3: undo reverts only the most recent modification.
const { createUndoSlot } = require("../app/core.js");

test("undo restores the state taken just before the change", () => {
  const u = createUndoSlot();
  const state = { tasks: [{ id: "t1", status: "todo" }] };
  u.take(state, "mark done");
  state.tasks[0].status = "done";
  assert.equal(u.noteChange(), false, "the change's own save keeps the slot");
  assert.equal(u.available(), true);
  assert.equal(u.label(), "mark done");
  assert.deepEqual(u.restore(), { tasks: [{ id: "t1", status: "todo" }] });
  assert.equal(u.available(), false, "one undo only");
  assert.equal(u.restore(), null);
});

test("any later modification empties the slot, so older work is never reverted", () => {
  const u = createUndoSlot();
  u.take({ n: 1 }, "delete");
  u.noteChange();          // the delete's own save
  assert.equal(u.noteChange(), true, "the next save is a newer modification");
  assert.equal(u.available(), false);
  assert.equal(u.restore(), null);
  assert.equal(u.noteChange(), false, "nothing left to empty");
});

test("a new undoable change replaces the previous one", () => {
  const u = createUndoSlot();
  u.take({ v: "a" }, "first"); u.noteChange();
  u.take({ v: "b" }, "second"); u.noteChange();
  assert.deepEqual(u.restore(), { v: "b" });
});

test("the snapshot is a copy, not a live reference", () => {
  const u = createUndoSlot();
  const state = { list: [1] };
  u.take(state); u.noteChange();
  state.list.push(2);
  assert.deepEqual(u.restore(), { list: [1] });
});

// R2.1: edits waiting for their pause can be applied at once.
const { createDeferredEdits } = require("../app/core.js");
function fakeTimers() {
  let id = 0; const live = new Map();
  return { set: (fn, ms) => { live.set(++id, fn); return id; }, clear: i => live.delete(i), fire: () => { const fns = [...live.values()]; live.clear(); fns.forEach(f => f()); }, count: () => live.size };
}

test("a waiting edit applies after its pause, then runs its refresh", () => {
  const tm = fakeTimers(); const d = createDeferredEdits(tm.set, tm.clear); const log = [];
  d.defer("t-notes:t1", () => log.push("apply"), 400, () => log.push("refresh"));
  assert.deepEqual(log, []);
  tm.fire();
  assert.deepEqual(log, ["apply", "refresh"]);
  assert.equal(d.size(), 0);
});

test("typing again replaces the waiting edit for the same field and record", () => {
  const tm = fakeTimers(); const d = createDeferredEdits(tm.set, tm.clear); const log = [];
  d.defer("t-notes:t1", () => log.push("a"), 400);
  d.defer("t-notes:t1", () => log.push("ab"), 400);
  d.defer("t-notes:t2", () => log.push("other record"), 400);
  assert.equal(tm.count(), 2);
  tm.fire();
  assert.deepEqual(log.sort(), ["ab", "other record"]);
});

test("flush applies every waiting edit now, once, and refreshes only when asked", () => {
  const tm = fakeTimers(); const d = createDeferredEdits(tm.set, tm.clear); const log = [];
  d.defer("a", () => log.push("A"), 400, () => log.push("rA"));
  d.defer("b", () => log.push("B"), 400);
  assert.equal(d.flush(), 2);
  assert.deepEqual(log, ["A", "B"]);
  assert.equal(tm.count(), 0, "timers cancelled");
  tm.fire();
  assert.deepEqual(log, ["A", "B"], "nothing applied twice");
  d.defer("a", () => log.push("A2"), 400, () => log.push("rA2"));
  d.flush({ refresh: true });
  assert.deepEqual(log.slice(2), ["A2", "rA2"]);
  assert.equal(d.flush(), 0);
});
