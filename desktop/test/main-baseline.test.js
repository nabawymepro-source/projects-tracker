"use strict";
// Behaviour of desktop/main.js that later changes must keep.
// Synthetic data only; every test runs in its own sandbox folder.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { makeSandbox } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");

const sample = (marker) => JSON.stringify({ v: 3, projects: [], tasks: [], contacts: [], reviews: [], fund: { goal: 1, entries: [] }, marker }, null, 1);

test("registers the IPC channels the preload uses", t => {
  const m = loadMain(t, { userData: makeSandbox(t, "channels") });
  for (const ch of ["store:load", "store:save", "store:reveal", "open:url", "key:has", "key:set", "ai:ask"]) assert.equal(typeof m.handlers[ch], "function", ch);
});

test("save writes data.json in the data folder and load returns its text", async t => {
  const dir = makeSandbox(t, "roundtrip");
  const m = loadMain(t, { userData: dir });
  assert.equal((await m.invoke("store:load")).status, "first-run");
  await m.invoke("store:save", sample("A"));
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), sample("A"));
  assert.deepEqual(await m.invoke("store:load"), { status: "ready", text: sample("A") });
});

test("the first save of a day backs up the previous file; later saves that day do not replace the backup", async t => {
  const dir = makeSandbox(t, "backup");
  const m = loadMain(t, { userData: dir });
  await m.invoke("store:load");
  await m.invoke("store:save", sample("first"));
  assert.ok(!fs.existsSync(path.join(dir, "backups")) || fs.readdirSync(path.join(dir, "backups")).length === 0, "no backup before there is a previous file");
  await m.invoke("store:save", sample("second"));
  await m.invoke("store:save", sample("third"));
  const files = fs.readdirSync(path.join(dir, "backups"));
  assert.equal(files.length, 1);
  assert.match(files[0], /^data-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "backups", files[0]), "utf8")).marker, "first");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")).marker, "third");
});

test("existing backups are never modified or deleted by saving", async t => {
  const dir = makeSandbox(t, "oldbackups");
  fs.mkdirSync(path.join(dir, "backups"));
  fs.writeFileSync(path.join(dir, "backups", "data-2020-01-01.json"), "OLD BACKUP BYTES");
  fs.writeFileSync(path.join(dir, "data.json"), sample("w"));
  const m = loadMain(t, { userData: dir });
  assert.equal((await m.invoke("store:load")).status, "ready");
  await m.invoke("store:save", sample("x"));
  await m.invoke("store:save", sample("y"));
  assert.equal(fs.readFileSync(path.join(dir, "backups", "data-2020-01-01.json"), "utf8"), "OLD BACKUP BYTES");
});

test("only https links are handed to the operating system", async t => {
  const m = loadMain(t, { userData: makeSandbox(t, "urls") });
  for (const u of ["http://example.test", "javascript:alert(1)", "file:///etc/hosts", "https://example.test/ok"]) await m.invoke("open:url", u);
  assert.deepEqual(m.opened, ["https://example.test/ok"]);
});

test("the API key is stored encrypted, reported as present, and removed by an empty key", async t => {
  const dir = makeSandbox(t, "key");
  const m = loadMain(t, { userData: dir });
  assert.equal(await m.invoke("key:has"), false);
  await m.invoke("key:set", "  sk-test-SYNTHETIC-KEY  ");
  assert.equal(await m.invoke("key:has"), true);
  assert.ok(!fs.readFileSync(path.join(dir, "key.bin")).toString("latin1").includes("SYNTHETIC"));
  await m.invoke("key:set", "");
  assert.equal(await m.invoke("key:has"), false);
  assert.ok(!fs.existsSync(path.join(dir, "key.bin")));
});

test("asking without a key returns nokey and makes no request", async t => {
  const m = loadMain(t, { userData: makeSandbox(t, "nokey") });
  assert.deepEqual(await m.invoke("ai:ask", { question: "q", context: "{}", today: "2026-01-01" }), { error: "nokey" });
});

test("the window keeps context isolation and the sandbox, and only https links leave the app", async t => {
  const m = loadMain(t, { userData: makeSandbox(t, "window"), ready: true });
  await m.ready; await new Promise(r => setImmediate(r));
  const w = m.windows[0];
  assert.ok(w, "a window was created");
  assert.equal(w.opts.webPreferences.contextIsolation, true);
  assert.equal(w.opts.webPreferences.sandbox, true);
  assert.notEqual(w.opts.webPreferences.nodeIntegration, true);
  assert.equal(w.windowOpenHandler({ url: "https://example.test/a" }).action, "deny");
  assert.equal(w.windowOpenHandler({ url: "http://example.test/b" }).action, "deny");
  let prevented = false;
  w.webContentsHandlers["will-navigate"]({ preventDefault: () => { prevented = true; } }, "https://example.test/c");
  assert.ok(prevented);
  assert.deepEqual(m.opened, ["https://example.test/a", "https://example.test/c"]);
});
