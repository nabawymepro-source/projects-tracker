"use strict";
// R2.2: writes are validated and durable; a failure at any step leaves the
// previous file intact.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { makeSandbox, guardWrites } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");
const storage = require("../storage");

const doc = marker => JSON.stringify({ v: 3, projects: [{ id: "p", name: marker }], tasks: [], contacts: [], reviews: [], fund: { goal: 1, entries: [] } });
const tmpFiles = dir => fs.readdirSync(dir).filter(n => n.endsWith(".tmp"));

// An fs stand-in that records calls and can fail one of them.
function recordingFs({ failOn, failAfterBytes } = {}) {
  const calls = [];
  const io = {};
  for (const fn of ["mkdirSync", "openSync", "writeFileSync", "fsyncSync", "closeSync", "renameSync", "unlinkSync"]) {
    io[fn] = (...a) => {
      calls.push([fn, typeof a[0] === "string" ? path.basename(a[0]) : "fd"]);
      if (fn === failOn) {
        if (fn === "writeFileSync" && failAfterBytes) fs.writeSync(a[0], String(a[1]).slice(0, failAfterBytes)); // a torn write
        const e = new Error(`simulated failure in ${fn}`); e.code = "EIO"; throw e;
      }
      return fs[fn](...a);
    };
  }
  return { io, calls };
}

test("a write follows temp file -> fsync -> rename -> fsync folder", t => {
  const dir = makeSandbox(t, "durable-order");
  const restore = guardWrites(dir); t.after(restore);
  const { io, calls } = recordingFs();
  storage.writeDurable(dir, path.join(dir, "data.json"), doc("new"), io);
  const seq = calls.map(([fn, target]) => fn + (target.endsWith(".tmp") ? "(tmp)" : target === "fd" ? "(fd)" : `(${target})`));
  assert.deepEqual(seq, [
    `mkdirSync(${path.basename(dir)})`, "openSync(tmp)", "writeFileSync(fd)", "fsyncSync(fd)", "closeSync(fd)",
    "renameSync(tmp)", `openSync(${path.basename(dir)})`, "fsyncSync(fd)", "closeSync(fd)"
  ]);
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), doc("new"));
  assert.deepEqual(tmpFiles(dir), []);
});

for (const failOn of ["openSync", "writeFileSync", "fsyncSync", "renameSync"]) {
  test(`a failure in ${failOn} leaves the old file intact and no temp file behind`, t => {
    const dir = makeSandbox(t, "durable-" + failOn);
    fs.writeFileSync(path.join(dir, "data.json"), doc("old"));
    const restore = guardWrites(dir); t.after(restore);
    const { io } = recordingFs({ failOn, failAfterBytes: 10 });
    assert.throws(() => storage.writeDurable(dir, path.join(dir, "data.json"), doc("new"), io), /simulated failure/);
    assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), doc("old"));
    assert.deepEqual(tmpFiles(dir), []);
  });
}

test("each write uses its own temp file name", t => {
  const dir = makeSandbox(t, "durable-names");
  const names = new Set();
  for (let i = 0; i < 5; i++) {
    const { io, calls } = recordingFs();
    storage.writeDurable(dir, path.join(dir, "x.json"), "{}", io);
    names.add(calls.find(c => c[0] === "openSync")[1]);
  }
  assert.equal(names.size, 5);
});

test("main refuses to save anything that is not complete v3 data, and leaves the file alone", async t => {
  const dir = makeSandbox(t, "durable-validate");
  fs.writeFileSync(path.join(dir, "data.json"), doc("mine"));
  const m = loadMain(t, { userData: dir });
  assert.equal((await m.invoke("store:load")).status, "ready");
  for (const bad of ["", "{not json", "null", JSON.stringify({ v: 3 }), JSON.stringify({ v: 4, projects: [] }), 42, undefined]) {
    await assert.rejects(m.invoke("store:save", bad), /Refusing to save/, String(bad).slice(0, 20));
    assert.deepEqual(m.sendSync("store:save-sync", bad).ok, false);
  }
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), doc("mine"));
  assert.ok(!fs.existsSync(path.join(dir, "backups")) || fs.readdirSync(path.join(dir, "backups")).length === 0, "no backup taken for a refused save");
});

test("each save keeps the version it replaces as data.prev.json", async t => {
  const dir = makeSandbox(t, "durable-prev");
  fs.writeFileSync(path.join(dir, "data.json"), doc("v1"));
  const m = loadMain(t, { userData: dir });
  await m.invoke("store:load");
  await m.invoke("store:save", doc("v2"));
  assert.equal(fs.readFileSync(path.join(dir, "data.prev.json"), "utf8"), doc("v1"));
  await m.invoke("store:save", doc("v3"));
  assert.equal(fs.readFileSync(path.join(dir, "data.prev.json"), "utf8"), doc("v2"));
  assert.equal(fs.readFileSync(path.join(dir, "data.json"), "utf8"), doc("v3"));
  assert.deepEqual(tmpFiles(dir), []);
});

test("data.prev.json is listed first as a restore point when data.json is damaged", async t => {
  const dir = makeSandbox(t, "durable-restorepoint");
  fs.writeFileSync(path.join(dir, "data.json"), "{torn");
  fs.writeFileSync(path.join(dir, "data.prev.json"), doc("prev"));
  fs.mkdirSync(path.join(dir, "backups"));
  fs.writeFileSync(path.join(dir, "backups", "data-2026-12-20.json"), doc("day"));
  const m = loadMain(t, { userData: dir });
  const r = await m.invoke("store:load");
  assert.deepEqual(r.backups.map(b => [b.path, b.valid]), [["data.prev.json", true], ["backups/data-2026-12-20.json", true]]);
});

test("data.json and key.bin are readable only by the user (0600)", async t => {
  const dir = makeSandbox(t, "durable-mode");
  const m = loadMain(t, { userData: dir });
  await m.invoke("store:load");
  await m.invoke("store:save", doc("x"));
  await m.invoke("key:set", "sk-test-SYNTHETIC");
  for (const f of ["data.json", "key.bin"]) assert.equal(fs.statSync(path.join(dir, f)).mode & 0o777, 0o600, f);
});
