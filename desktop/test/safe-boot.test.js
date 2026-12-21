"use strict";
// R1.2: an unreadable, damaged or unexpected data.json is never replaced.
// It is copied aside, saving stays off, and the user gets a recovery screen.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { makeSandbox, guardWrites } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");
const storage = require("../storage");

const good = (marker = "good") => JSON.stringify({ v: 3, groups: [], projects: [{ id: "p1", name: marker }], tasks: [], contacts: [], reviews: [], fund: { goal: 1, entries: [] } }, null, 1);
const snapshot = dir => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().map(n => {
  const p = path.join(dir, n); const st = fs.statSync(p);
  return [n, st.isDirectory() ? "<dir>" : fs.readFileSync(p).toString("base64")];
}));

const BAD = {
  empty: "",
  whitespace: "  \n",
  "invalid-json": '{"v":3,"projects":[{"id":"p1","name":"USER_DATA"',
  "not-object": "[]",
  "newer-version": JSON.stringify({ v: 4, projects: [{ name: "USER_DATA" }] }),
  "older-version": JSON.stringify({ v: 2, projects: [{ name: "USER_DATA" }] }),
  "unknown-version": JSON.stringify({ v: "3", projects: [] }),
  "bad-structure": JSON.stringify({ v: 3, projects: [{ name: "USER_DATA" }] })
};

for (const [label, text] of Object.entries(BAD)) {
  test(`${label} data.json: blocked, left byte-identical, copied aside exactly once, saving refused`, async t => {
    const dir = makeSandbox(t, "boot-" + label);
    fs.writeFileSync(path.join(dir, "data.json"), text);
    fs.mkdirSync(path.join(dir, "backups"));
    fs.writeFileSync(path.join(dir, "backups", "data-2026-12-20.json"), good("yesterday"));
    fs.writeFileSync(path.join(dir, "backups", "data-2026-12-19.json"), "{broken");
    const m = loadMain(t, { userData: dir });

    const r = await m.invoke("store:load");
    assert.equal(r.status, "blocked");
    assert.equal(r.problem.kind, label === "whitespace" ? "empty" : label);
    assert.ok(!JSON.stringify(r).includes("USER_DATA"), "the result does not echo the file's content");
    assert.deepEqual(r.backups, [
      { name: "data-2026-12-20.json", path: "backups/data-2026-12-20.json", bytes: Buffer.byteLength(good("yesterday")), valid: true },
      { name: "data-2026-12-19.json", path: "backups/data-2026-12-19.json", bytes: 7, valid: false }
    ]);
    assert.match(r.preserved.name, /^data\.unreadable-.+\.json$/);
    assert.equal(fs.readFileSync(path.join(dir, r.preserved.name), "utf8"), text, "the copy is exact");

    const before = snapshot(dir);
    await assert.rejects(m.invoke("store:save", good("seed")), /Saving is turned off/);
    assert.equal(await m.invoke("store:start-fresh"), false, "no 'start fresh' over a damaged file");
    await assert.rejects(m.invoke("store:save", good("seed")), /Saving is turned off/);
    const r2 = await m.invoke("store:load");
    assert.equal(r2.preserved.name, r.preserved.name, "loading again reuses the same copy");
    assert.deepEqual(snapshot(dir), before, "nothing in the folder changed");
    assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), text);
  });
}

test("a data.json that cannot be read at all is reported, not treated as a first launch", async t => {
  const dir = makeSandbox(t, "boot-unreadable");
  fs.mkdirSync(path.join(dir, "data.json")); // a folder in its place: reading fails with EISDIR
  const m = loadMain(t, { userData: dir });
  const before = snapshot(dir);
  const r = await m.invoke("store:load");
  assert.equal(r.status, "blocked");
  assert.deepEqual(r.problem, { kind: "read-error", code: "EISDIR" });
  assert.ok(r.preserved.error);
  await assert.rejects(m.invoke("store:save", good()), /Saving is turned off/);
  assert.deepEqual(snapshot(dir), before);
});

test("a true first launch (empty folder) allows saving the sample data", async t => {
  const dir = makeSandbox(t, "boot-first");
  const m = loadMain(t, { userData: dir });
  assert.deepEqual(await m.invoke("store:load"), { status: "first-run" });
  await m.invoke("store:save", good("seed"));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")).projects[0].name, "seed");
});

test("data.json missing while backups exist: blocked, and 'start fresh' needs an explicit request", async t => {
  const dir = makeSandbox(t, "boot-missing");
  fs.mkdirSync(path.join(dir, "backups"));
  fs.writeFileSync(path.join(dir, "backups", "data-2026-12-20.json"), good("backup"));
  const m = loadMain(t, { userData: dir });
  const r = await m.invoke("store:load");
  assert.equal(r.status, "blocked");
  assert.equal(r.problem.kind, "missing");
  await assert.rejects(m.invoke("store:save", good()), /Saving is turned off/);
  assert.equal(await m.invoke("store:start-fresh"), true);
  await m.invoke("store:save", good("fresh"));
  assert.equal(fs.readFileSync(path.join(dir, "backups", "data-2026-12-20.json"), "utf8"), good("backup"), "backups untouched");
});

test("'start fresh' is refused if a data.json appeared after the check", async t => {
  const dir = makeSandbox(t, "boot-race");
  fs.writeFileSync(path.join(dir, "data.prev.json"), good("prev"));
  const m = loadMain(t, { userData: dir });
  assert.equal((await m.invoke("store:load")).problem.kind, "missing");
  fs.writeFileSync(path.join(dir, "data.json"), good("appeared"));
  assert.equal(await m.invoke("store:start-fresh"), false);
  await assert.rejects(m.invoke("store:save", good()), /Saving is turned off/);
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), good("appeared"));
});

test("saving before any load is refused", async t => {
  const dir = makeSandbox(t, "boot-noload");
  const m = loadMain(t, { userData: dir });
  await assert.rejects(m.invoke("store:save", good()), /Saving is turned off/);
  assert.ok(!fs.existsSync(path.join(dir, "data.json")));
});

test("a good file loads as ready and saving works", async t => {
  const dir = makeSandbox(t, "boot-good");
  fs.writeFileSync(path.join(dir, "data.json"), good("mine"));
  const m = loadMain(t, { userData: dir });
  assert.deepEqual(await m.invoke("store:load"), { status: "ready", text: good("mine") });
  await m.invoke("store:save", good("mine2"));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "data.json"), "utf8")).projects[0].name, "mine2");
});

test("'Show data folder' opens the folder when data.json is missing", async t => {
  const dir = makeSandbox(t, "boot-reveal");
  const m = loadMain(t, { userData: dir });
  await m.invoke("store:reveal");
  assert.deepEqual(m.revealed, [dir]);
});

test("loadForBoot writes nothing besides the one extra copy", t => {
  const dir = makeSandbox(t, "boot-writes");
  fs.writeFileSync(path.join(dir, "data.json"), "{broken");
  const restore = guardWrites(dir); t.after(restore);
  const before = new Set(fs.readdirSync(dir));
  storage.loadForBoot(dir);
  const added = fs.readdirSync(dir).filter(n => !before.has(n));
  assert.equal(added.length, 1);
  assert.match(added[0], /^data\.unreadable-/);
});
