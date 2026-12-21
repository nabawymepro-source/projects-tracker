"use strict";
// Isolated data directories for tests.
//
// Every test that touches the file system gets its own folder under
// desktop/.test-environment/. Before a test may use a folder, we prove that
// its real path (symlinks resolved) is inside that root and does not look like
// the app's real data folder. While main-process code runs, guardWrites()
// rejects any write outside the sandbox, so a bug cannot reach real data.

const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "..", "..", ".test-environment");

// Node loads its recursive-delete helper on first use and keeps references to
// the fs functions it finds then. Load it now, before any guard wraps them.
(function warmUpRecursiveDelete() {
  fs.mkdirSync(ROOT, { recursive: true });
  const d = fs.mkdtempSync(path.join(ROOT, "warmup-"));
  fs.mkdirSync(path.join(d, "a"));
  fs.writeFileSync(path.join(d, "a", "b"), "");
  fs.rmSync(d, { recursive: true, force: true });
})();

// Folder names the real app uses on macOS, Linux and Windows.
const PRODUCTION_HINTS = [
  "library/application support/projects tracker",
  ".config/projects tracker",
  "appdata/roaming/projects tracker"
];

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function ensureRoot() { if (!fs.existsSync(ROOT)) fs.mkdirSync(ROOT, { recursive: true }); }

function assertIsolated(p) {
  ensureRoot();
  const root = fs.realpathSync(ROOT);
  const real = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
  assert.ok(isInside(real, root), `test path ${real} is outside ${root}`);
  const lower = real.toLowerCase().split(path.sep).join("/");
  for (const hint of PRODUCTION_HINTS) assert.ok(!lower.includes(hint), `test path ${real} looks like real app data`);
  return real;
}

// Creates a fresh folder for one test, proves it is isolated, reports it in
// the test output, and removes it when the test ends.
function makeSandbox(t, name = "t") {
  ensureRoot();
  const dir = assertIsolated(fs.mkdtempSync(path.join(ROOT, name.replace(/[^a-z0-9-]/gi, "-") + "-")));
  if (t && typeof t.diagnostic === "function") t.diagnostic(`data directory: ${dir}`);
  if (t && typeof t.after === "function") t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Wraps the synchronous fs functions that can change the disk so that any
// target outside `allowedRoot` throws instead of writing. Returns a restore
// function. Reads are not restricted.
const WRITERS = {
  writeFileSync: [0], appendFileSync: [0], mkdirSync: [0], mkdtempSync: [0], rmSync: [0], rmdirSync: [0],
  unlinkSync: [0], renameSync: [0, 1], copyFileSync: [1], cpSync: [1], symlinkSync: [1], linkSync: [1],
  truncateSync: [0], chmodSync: [0], utimesSync: [0]
};
function guardWrites(allowedRoot) {
  const root = fs.realpathSync(allowedRoot);
  const saved = {};
  const check = (fn, target) => {
    if (typeof target !== "string" && !(target instanceof URL) && !Buffer.isBuffer(target)) return;
    const abs = path.resolve(String(target));
    // Resolve the deepest existing ancestor so a symlink cannot escape.
    let probe = abs;
    while (!fs.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
    const real = path.join(fs.realpathSync(probe), path.relative(probe, abs));
    if (!isInside(real, root)) throw new Error(`test write blocked: fs.${fn}(${real}) is outside ${root}`);
  };
  for (const [fn, idx] of Object.entries(WRITERS)) {
    if (typeof fs[fn] !== "function") continue;
    saved[fn] = fs[fn];
    fs[fn] = function (...args) { for (const i of idx) check(fn, args[i]); return saved[fn].apply(this, args); };
  }
  saved.openSync = fs.openSync;
  fs.openSync = function (p, flags = "r", ...rest) {
    if (typeof flags === "number" ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT)) : /[wa+]/.test(flags)) check("openSync", p);
    return saved.openSync.call(this, p, flags, ...rest);
  };
  return () => { for (const [fn, f] of Object.entries(saved)) fs[fn] = f; };
}

module.exports = { ROOT, makeSandbox, assertIsolated, guardWrites, isInside };
