"use strict";
// R2.1: the synchronous save used while the window closes.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { makeSandbox } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");

const doc = marker => JSON.stringify({ v: 3, projects: [], tasks: [], contacts: [], reviews: [], fund: { goal: 1, entries: [] }, marker });

test("store:save-sync writes immediately and answers ok", async t => {
  const dir = makeSandbox(t, "sync-ok");
  const m = loadMain(t, { userData: dir });
  await m.invoke("store:load");
  assert.deepEqual(m.sendSync("store:save-sync", doc("closing")), { ok: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")).marker, "closing");
});

test("store:save-sync never throws: a refused save comes back as ok:false and writes nothing", async t => {
  const dir = makeSandbox(t, "sync-refused");
  fs.writeFileSync(path.join(dir, "data.json"), "{damaged");
  const m = loadMain(t, { userData: dir });
  assert.equal((await m.invoke("store:load")).status, "blocked");
  const r = m.sendSync("store:save-sync", doc("x"));
  assert.equal(r.ok, false);
  assert.match(r.error, /Saving is turned off/);
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), "{damaged");
});
