"use strict";
// R1.1: the app can be pointed at an isolated test folder, and refuses to
// start when that request could touch the real data folder.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeSandbox, guardWrites } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");
const { resolveTestDataDir, TEST_DIR_ENV } = require("../paths");

// A stand-in for ~/Library/Application Support/Projects Tracker, inside the sandbox.
function fakeRealFolder(sb) {
  const real = path.join(sb, "Projects Tracker");
  fs.mkdirSync(real);
  fs.writeFileSync(path.join(real, "data.json"), "REAL DATA - must not change");
  return real;
}
const listAll = d => fs.readdirSync(d, { recursive: true }).sort();
const sample = JSON.stringify({ v: 3, projects: [], tasks: [], contacts: [], reviews: [], fund: { goal: 1, entries: [] } });

test("resolveTestDataDir accepts a folder under .test-environment and creates it", t => {
  const sb = makeSandbox(t, "paths-ok");
  const real = fakeRealFolder(sb);
  const restore = guardWrites(sb); t.after(restore);
  const dir = resolveTestDataDir(path.join(sb, "manual"), real);
  assert.equal(dir, fs.realpathSync(path.join(sb, "manual")));
  assert.ok(fs.statSync(dir).isDirectory());
  assert.deepEqual(listAll(real), ["data.json"]);
});

test("resolveTestDataDir refuses relative paths and paths without a .test-environment folder, creating nothing", t => {
  const sb = makeSandbox(t, "paths-bad");
  const real = fakeRealFolder(sb);
  const restore = guardWrites(sb); t.after(restore);
  assert.throws(() => resolveTestDataDir("relative/.test-environment/x", real), /absolute path/);
  const noMarker = path.join(os.tmpdir(), "pt-no-marker-" + process.pid);
  assert.throws(() => resolveTestDataDir(noMarker, real), /\.test-environment/);
  assert.ok(!fs.existsSync(noMarker));
});

test("resolveTestDataDir refuses a folder inside the real data folder, or one that contains it", t => {
  const sb = makeSandbox(t, "paths-inside");
  const real = fakeRealFolder(sb);
  const restore = guardWrites(sb); t.after(restore);
  assert.throws(() => resolveTestDataDir(path.join(real, ".test-environment", "x"), real), /must not be inside, or contain/);
  assert.throws(() => resolveTestDataDir(sb, real), /must not be inside, or contain/);
  assert.deepEqual(listAll(real), ["data.json"]);
});

test("resolveTestDataDir sees through symlinks before creating anything", t => {
  const sb = makeSandbox(t, "paths-link");
  const real = fakeRealFolder(sb);
  fs.symlinkSync(real, path.join(sb, "looks-harmless"));
  const restore = guardWrites(sb); t.after(restore);
  assert.throws(() => resolveTestDataDir(path.join(sb, "looks-harmless", ".test-environment", "x"), real), /after resolving symlinks/);
  assert.deepEqual(listAll(real), ["data.json"], "nothing was created in the real folder");
});

test("resolveTestDataDir treats different letter case as the same folder on macOS", t => {
  const sb = makeSandbox(t, "paths-case");
  const real = fakeRealFolder(sb);
  const restore = guardWrites(sb); t.after(restore);
  const sameOnMac = path.join(sb, "projects tracker", ".test-environment", "x");
  assert.throws(() => resolveTestDataDir(sameOnMac, real, { caseInsensitive: true }), /must not be inside, or contain/);
  assert.ok(!fs.existsSync(path.join(sb, "projects tracker")));
});

test("without the variable, the app uses its normal data folder and does not call setPath", async t => {
  const sb = makeSandbox(t, "main-default");
  const real = fakeRealFolder(sb);
  const m = loadMain(t, { userData: real, writeRoot: sb, env: { [TEST_DIR_ENV]: undefined } });
  assert.ok(!m.calls.some(c => c[0] === "setPath"));
  assert.deepEqual(await m.invoke("app:info"), { testMode: false });
});

test("with a valid test folder, userData is switched before anything is registered and all writes go there", async t => {
  const sb = makeSandbox(t, "main-test");
  const real = fakeRealFolder(sb);
  const testDir = path.join(sb, "test-data");
  const m = loadMain(t, { userData: real, writeRoot: sb, env: { [TEST_DIR_ENV]: testDir } });
  const setPathAt = m.calls.findIndex(c => c[0] === "setPath");
  assert.ok(setPathAt >= 0, "setPath was called");
  assert.deepEqual(m.calls[setPathAt], ["setPath", "userData", fs.realpathSync(testDir)]);
  const firstOther = m.calls.findIndex(c => c[0] === "handle" || c[0] === "whenReady" || c[0] === "BrowserWindow");
  assert.ok(setPathAt < firstOther, "setPath happens before any IPC handler, ready hook or window");
  assert.ok(m.log.some(([k, line]) => k === "log" && line.includes("TEST MODE") && line.includes(fs.realpathSync(testDir))), "the test folder is printed at startup");
  assert.equal((await m.invoke("store:load")).status, "first-run");
  await m.invoke("store:save", sample);
  await m.invoke("store:save", sample);
  await m.invoke("key:set", "sk-test-SYNTHETIC");
  assert.ok(fs.existsSync(path.join(testDir, "data.json")));
  assert.ok(fs.existsSync(path.join(testDir, "key.bin")));
  assert.deepEqual(listAll(real), ["data.json"], "the real folder was not touched");
  assert.equal(fs.readFileSync(path.join(real, "data.json"), "utf8"), "REAL DATA - must not change");
  assert.deepEqual(await m.invoke("app:info"), { testMode: true });
});

test("with an unsafe test folder, the app exits before registering anything", t => {
  const sb = makeSandbox(t, "main-refuse");
  const real = fakeRealFolder(sb);
  for (const bad of ["relative/.test-environment", path.join(real, ".test-environment", "x"), path.join(os.tmpdir(), "no-marker-" + process.pid)]) {
    const m = loadMain(t, { userData: real, writeRoot: sb, env: { [TEST_DIR_ENV]: bad } });
    assert.equal(m.exitCode, 78, bad);
    assert.deepEqual(Object.keys(m.handlers), [], "no IPC handlers");
    assert.ok(!m.calls.some(c => c[0] === "whenReady" || c[0] === "BrowserWindow" || c[0] === "setPath"), "no window, no setPath");
    assert.ok(m.log.some(([k, line]) => k === "error" && line.includes("Not starting")));
  }
  assert.deepEqual(listAll(real), ["data.json"]);
});
