"use strict";
// Files in the app's data folder: data.json and the daily backups. Every
// function takes the folder as its first argument, so tests can point it at
// an isolated folder.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { classifyData } = require("./app/core.js");

const files = dir => ({
  dir,
  data: path.join(dir, "data.json"),
  prev: path.join(dir, "data.prev.json"),
  backups: path.join(dir, "backups")
});

// Writes `data` to `file` so that, even after a crash or power cut, the file
// holds either its old content or the new content in full, never a mix or
// nothing: write a uniquely named temp file, flush it to disk (fsync, which
// Node turns into F_FULLFSYNC on macOS), rename it over the target, then
// flush the folder so the rename itself is on disk. The file is private to
// the user (mode 0600). `io` is only replaced in tests.
function writeDurable(dir, file, data, io = fs) {
  io.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString("hex")}.tmp`;
  let fd = null;
  try {
    fd = io.openSync(tmp, "wx", 0o600);
    io.writeFileSync(fd, data);
    io.fsyncSync(fd);
    io.closeSync(fd); fd = null;
    io.renameSync(tmp, file);
  } catch (err) {
    if (fd !== null) { try { io.closeSync(fd); } catch {} }
    try { io.unlinkSync(tmp); } catch {}
    throw err;
  }
  syncFolder(dir, io);
}
function syncFolder(dir, io = fs) {
  let fd = null;
  try { fd = io.openSync(dir, "r"); io.fsyncSync(fd); }
  catch {} // some file systems cannot fsync a folder; the rename has still happened
  finally { if (fd !== null) { try { io.closeSync(fd); } catch {} } }
}

/* ---------- data file ---------- */
const BACKUP_NAME = /^data-\d{4}-\d{2}-\d{2}\.json$/;
const OTHER_COPY = /^data[.-].+\.json$/; // data.prev.json, data.unreadable-*.json, data-*.json

// Copies a damaged data.json could be restored from, newest first, each
// checked with classifyData: data.prev.json (the version before the last
// save), then the daily backups. Read-only.
function listBackups(dir, limit = 20) {
  const f = files(dir);
  const check = (rel, p) => {
    try {
      const text = fs.readFileSync(p, "utf8");
      return { name: path.basename(p), path: rel, bytes: Buffer.byteLength(text), valid: classifyData(text).ok };
    } catch { return { name: path.basename(p), path: rel, bytes: null, valid: false }; }
  };
  const out = fs.existsSync(f.prev) ? [check("data.prev.json", f.prev)] : [];
  let names = [];
  try { names = fs.readdirSync(f.backups).filter(n => BACKUP_NAME.test(n)).sort().reverse(); } catch {}
  for (const n of names.slice(0, limit)) out.push(check("backups/" + n, path.join(f.backups, n)));
  return out;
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

// Keeps the current data.json as data.prev.json before it is replaced, if it
// is valid. A failure here does not stop the save itself.
function keepPrevious(dir) {
  const f = files(dir);
  let text;
  try { text = fs.readFileSync(f.data, "utf8"); } catch { return; }
  if (!classifyData(text).ok) return;
  try { writeDurable(dir, f.prev, text); } catch {}
}

// Refuses anything that is not complete v3 data, so a bug in the page can
// never write a file the app would then refuse to open.
function saveData(dir, json) {
  const c = classifyData(json);
  if (!c.ok) throw new Error(`Refusing to save: the data is not in the expected format (${c.kind}).`);
  backupPrevious(dir);
  keepPrevious(dir);
  writeDurable(dir, files(dir).data, json);
  return true;
}

/* ---------- restore a backup ---------- */
// Replaces data.json with one of the copies listBackups shows (data.prev.json
// or backups/data-YYYY-MM-DD.json), only if that copy is complete v3 data.
// The current data.json, readable or not, is first copied to
// data.before-restore-<time>.json, so a restore can itself be undone by hand.
// The backup itself is only read, never changed.
const RESTORABLE = /^(data\.prev\.json|backups\/data-\d{4}-\d{2}-\d{2}\.json)$/;
function restoreBackup(dir, rel) {
  if (typeof rel !== "string" || !RESTORABLE.test(rel)) throw new Error("That is not one of the app's backups.");
  const f = files(dir);
  const text = fs.readFileSync(path.join(dir, ...rel.split("/")), "utf8");
  const c = classifyData(text);
  if (!c.ok) throw new Error(`That backup cannot be used: it is not complete data (${c.kind}).`);
  let keptAs = null;
  if (fs.existsSync(f.data)) {
    keptAs = `data.before-restore-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    fs.copyFileSync(f.data, path.join(dir, keptAs), fs.constants.COPYFILE_EXCL);
    try { fs.chmodSync(path.join(dir, keptAs), 0o600); } catch {}
  }
  writeDurable(dir, f.data, text);
  return { restored: rel, keptAs };
}

/* ---------- old API key ---------- */
// Earlier versions kept an encrypted Anthropic API key in key.bin. The
// assistant is gone, so the file (and any temp file of it) is deleted.
function removeOldKey(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) if (n === "key.bin" || /^key\.bin\..*\.tmp$|^key\.bin\.tmp$/.test(n)) { try { fs.rmSync(path.join(dir, n), { force: true }); } catch {} }
}

module.exports = { files, writeDurable, loadForBoot, listBackups, preserveUnreadable, saveData, restoreBackup, removeOldKey };
