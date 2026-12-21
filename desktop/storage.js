"use strict";
// Files in the app's data folder: data.json, the daily backups and the
// encrypted API key. Every function takes the folder as its first argument,
// so tests can point it at an isolated folder.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { classifyData } = require("./app/core.js");

const files = dir => ({
  dir,
  data: path.join(dir, "data.json"),
  key: path.join(dir, "key.bin"),
  backups: path.join(dir, "backups")
});

function writeAtomic(dir, file, data) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/* ---------- data file ---------- */
const BACKUP_NAME = /^data-\d{4}-\d{2}-\d{2}\.json$/;
const OTHER_COPY = /^data[.-].+\.json$/; // data.prev.json, data.unreadable-*.json, data-*.json

// Daily backups, newest first, each checked with classifyData. Read-only.
function listBackups(dir, limit = 20) {
  let names;
  try { names = fs.readdirSync(files(dir).backups).filter(n => BACKUP_NAME.test(n)).sort().reverse(); } catch { return []; }
  return names.slice(0, limit).map(name => {
    try {
      const text = fs.readFileSync(path.join(files(dir).backups, name), "utf8");
      return { name, bytes: Buffer.byteLength(text), valid: classifyData(text).ok };
    } catch { return { name, bytes: null, valid: false }; }
  });
}

// True when the folder holds any earlier copy of the data, so a missing
// data.json is not a first launch.
function hasEarlierData(dir) {
  try { if (fs.readdirSync(files(dir).backups).some(n => BACKUP_NAME.test(n))) return true; } catch {}
  try { return fs.readdirSync(dir).some(n => OTHER_COPY.test(n)); } catch { return false; }
}

const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

// Copies data.json, byte for byte, to data.unreadable-<time>.json next to it.
// Never moves or changes data.json. Reuses an identical earlier copy.
function preserveUnreadable(dir) {
  let bytes;
  try { bytes = fs.readFileSync(files(dir).data); } catch (e) { return { error: e.code || "read failed" }; }
  const hash = sha256(bytes);
  try {
    for (const n of fs.readdirSync(dir)) {
      if (!/^data\.unreadable-.+\.json$/.test(n)) continue;
      try { if (sha256(fs.readFileSync(path.join(dir, n))) === hash) return { name: n }; } catch {}
    }
  } catch {}
  const name = `data.unreadable-${stamp()}.json`;
  try { fs.copyFileSync(files(dir).data, path.join(dir, name), fs.constants.COPYFILE_EXCL); return { name }; }
  catch (e) { return { error: e.code || "copy failed" }; }
}

// What the app may do at startup:
//   { status: "ready", text }       data.json opened and looks right
//   { status: "first-run" }         no data.json and no earlier copies at all
//   { status: "blocked", problem, preserved, backups }
//                                   anything else; nothing has been written
//                                   except an extra copy of an unreadable file
function loadForBoot(dir) {
  let text;
  try { text = fs.readFileSync(files(dir).data, "utf8"); }
  catch (e) {
    if (e.code === "ENOENT") {
      if (!hasEarlierData(dir)) return { status: "first-run" };
      return { status: "blocked", problem: { kind: "missing" }, backups: listBackups(dir) };
    }
    return { status: "blocked", problem: { kind: "read-error", code: e.code || "UNKNOWN" }, preserved: preserveUnreadable(dir), backups: listBackups(dir) };
  }
  const c = classifyData(text);
  if (c.ok) return { status: "ready", text };
  const { ok, ...problem } = c;
  return { status: "blocked", problem, preserved: preserveUnreadable(dir), backups: listBackups(dir) };
}

// Keep one backup of the previous version per day.
function backupPrevious(dir) {
  try {
    const f = files(dir);
    fs.mkdirSync(f.backups, { recursive: true });
    const b = path.join(f.backups, `data-${new Date().toISOString().slice(0, 10)}.json`);
    if (!fs.existsSync(b) && fs.existsSync(f.data)) fs.copyFileSync(f.data, b);
  } catch {}
}

function saveData(dir, json) {
  backupPrevious(dir);
  writeAtomic(dir, files(dir).data, json);
  return true;
}

/* ---------- API key (encrypted with safeStorage, i.e. the macOS keychain) ---------- */
function readKey(dir, safeStorage) {
  try {
    const buf = fs.readFileSync(files(dir).key);
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString("utf8");
  } catch { return ""; }
}

function writeKey(dir, safeStorage, key) {
  key = String(key || "").trim();
  if (!key) { try { fs.rmSync(files(dir).key); } catch {} return false; }
  writeAtomic(dir, files(dir).key, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key));
  return true;
}

module.exports = { files, writeAtomic, loadForBoot, listBackups, preserveUnreadable, saveData, readKey, writeKey };
