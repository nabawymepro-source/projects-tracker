"use strict";
// Choosing an isolated data folder for tests and experiments.
//
// Normally the app keeps its data in Electron's userData folder
// (~/Library/Application Support/Projects Tracker on macOS). Setting
// PROJECTS_TRACKER_TEST_DATA_DIR to an absolute path makes the app use that
// folder instead, but only if it is clearly a test folder:
//   - one of its folders is named ".test-environment";
//   - it is not inside the real data folder, and does not contain it;
//   - the same holds after symlinks are resolved (checked before anything is
//     created, so a symlink cannot make us create folders in the real one).
// Anything else throws, and main.js then refuses to start instead of falling
// back to the real data.

const fs = require("fs");
const path = require("path");

const TEST_DIR_ENV = "PROJECTS_TRACKER_TEST_DATA_DIR";
const MARKER = ".test-environment";

function realOrResolved(p) {
  try { return fs.realpathSync.native(p); } catch { return path.resolve(p); }
}

// Real path of `p`, resolving symlinks in the part of it that exists.
function realPathOfDeepestExisting(p) {
  let probe = path.resolve(p);
  while (!fs.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
  return path.join(realOrResolved(probe), path.relative(probe, path.resolve(p)));
}

function resolveTestDataDir(requested, realDataDir, { caseInsensitive = process.platform === "darwin" || process.platform === "win32" } = {}) {
  const fold = s => (caseInsensitive ? s.toLowerCase() : s);
  const inside = (child, parent) => {
    const rel = path.relative(fold(parent), fold(child));
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  };
  const hasMarker = p => p.split(path.sep).some(seg => fold(seg) === fold(MARKER));
  const check = (candidate, label) => {
    if (!hasMarker(candidate)) throw new Error(`${TEST_DIR_ENV} must be inside a folder named ${MARKER} (${label}: ${candidate}).`);
    if (inside(candidate, prod) || inside(prod, candidate)) throw new Error(`${TEST_DIR_ENV} must not be inside, or contain, the real data folder (${label}: ${candidate}).`);
  };

  if (typeof requested !== "string" || !path.isAbsolute(requested)) throw new Error(`${TEST_DIR_ENV} must be an absolute path.`);
  const prod = realOrResolved(realDataDir);
  const wanted = path.resolve(requested);
  check(wanted, "as written");
  check(realPathOfDeepestExisting(wanted), "after resolving symlinks");
  fs.mkdirSync(wanted, { recursive: true });
  const real = fs.realpathSync.native(wanted);
  check(real, "after creating it");
  return real;
}

module.exports = { TEST_DIR_ENV, MARKER, resolveTestDataDir };
