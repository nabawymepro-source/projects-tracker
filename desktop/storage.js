"use strict";
// Files in the app's data folder: data.json, the daily backups and the
// encrypted API key. Every function takes the folder as its first argument,
// so tests can point it at an isolated folder.

const fs = require("fs");
const path = require("path");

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
function loadData(dir) {
  try { return fs.readFileSync(files(dir).data, "utf8"); } catch { return null; }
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

module.exports = { files, writeAtomic, loadData, saveData, readKey, writeKey };
