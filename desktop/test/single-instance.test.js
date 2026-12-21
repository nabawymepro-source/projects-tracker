"use strict";
// R1.4: only one running copy per data folder.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { makeSandbox } = require("./helpers/sandbox");
const { loadMain } = require("./helpers/load-main");

test("when another copy holds the lock, this one quits without registering anything", t => {
  const dir = makeSandbox(t, "lock-taken");
  const m = loadMain(t, { userData: dir, lock: false });
  assert.equal(m.quit, true);
  assert.deepEqual(Object.keys(m.handlers), []);
  assert.deepEqual(Object.keys(m.listeners), []);
  assert.ok(!m.calls.some(c => c[0] === "whenReady" || c[0] === "BrowserWindow"));
  assert.deepEqual(fs.readdirSync(dir), [], "nothing written");
});

test("the first copy takes the lock before anything else and focuses its window when launched again", async t => {
  const dir = makeSandbox(t, "lock-first");
  const m = loadMain(t, { userData: dir, ready: true });
  const lockAt = m.calls.findIndex(c => c[0] === "requestSingleInstanceLock");
  const firstOther = m.calls.findIndex(c => c[0] === "handle" || c[0] === "whenReady" || c[0] === "BrowserWindow");
  assert.ok(lockAt >= 0 && lockAt < firstOther, "lock requested before handlers, ready hook and windows");
  await m.ready; await new Promise(r => setImmediate(r));
  assert.equal(typeof m.appEvents["second-instance"], "function");
  m.appEvents["second-instance"]();
  assert.equal(m.windows[0].focused, 1);
});

test("with a test folder, the lock is taken after switching to it", t => {
  const sb = makeSandbox(t, "lock-testdir");
  const real = path.join(sb, "real"); fs.mkdirSync(real);
  const m = loadMain(t, { userData: real, writeRoot: sb, env: { PROJECTS_TRACKER_TEST_DATA_DIR: path.join(sb, "test") } });
  const setPathAt = m.calls.findIndex(c => c[0] === "setPath");
  const lockAt = m.calls.findIndex(c => c[0] === "requestSingleInstanceLock");
  assert.ok(setPathAt >= 0 && setPathAt < lockAt, "setPath first, so the lock belongs to the test folder");
});

test("an unsafe test folder exits before even asking for the lock", t => {
  const sb = makeSandbox(t, "lock-unsafe");
  const m = loadMain(t, { userData: sb, env: { PROJECTS_TRACKER_TEST_DATA_DIR: "relative/.test-environment" } });
  assert.equal(m.exitCode, 78);
  assert.ok(!m.calls.some(c => c[0] === "requestSingleInstanceLock"));
});
