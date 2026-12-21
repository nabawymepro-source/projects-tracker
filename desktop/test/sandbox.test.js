"use strict";
// Tests for the test safety net itself.
const test = require("node:test");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { makeSandbox, assertIsolated, guardWrites, ROOT } = require("./helpers/sandbox");

test("sandbox folders live under desktop/.test-environment", t => {
  const dir = makeSandbox(t, "sandbox");
  assert.ok(dir.startsWith(fs.realpathSync(ROOT) + path.sep));
  assert.ok(fs.statSync(dir).isDirectory());
});

test("a path outside the test root is refused", () => {
  assert.throws(() => assertIsolated(os.tmpdir()), /outside/);
  assert.throws(() => assertIsolated(path.join(ROOT, "..", "app")), /outside/);
});

test("a path that looks like the real data folder is refused, even inside the root", () => {
  const fake = path.join(ROOT, "Library", "Application Support", "Projects Tracker");
  assert.throws(() => assertIsolated(fake), /real app data/);
});

test("guardWrites blocks writes outside the sandbox and allows writes inside", t => {
  const dir = makeSandbox(t, "guard");
  const outside = path.join(ROOT, "..", "app", "should-never-exist.txt");
  const restore = guardWrites(dir);
  try {
    fs.writeFileSync(path.join(dir, "ok.txt"), "ok");
    assert.throws(() => fs.writeFileSync(outside, "x"), /test write blocked/);
    assert.throws(() => fs.mkdirSync(path.join(os.tmpdir(), "pt-x")), /test write blocked/);
    assert.throws(() => fs.renameSync(path.join(dir, "ok.txt"), outside), /test write blocked/);
    assert.throws(() => fs.openSync(outside, "w"), /test write blocked/);
  } finally { restore(); }
  assert.ok(!fs.existsSync(outside));
  assert.equal(fs.readFileSync(path.join(dir, "ok.txt"), "utf8"), "ok");
});

test("guardWrites follows symlinks before deciding", t => {
  const dir = makeSandbox(t, "symlink");
  const escape = makeSandbox(t, "elsewhere");
  fs.symlinkSync(escape, path.join(dir, "link"));
  const restore = guardWrites(dir);
  try {
    assert.throws(() => fs.writeFileSync(path.join(dir, "link", "x.txt"), "x"), /test write blocked/);
  } finally { restore(); }
});
