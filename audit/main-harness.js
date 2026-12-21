// Isolated harness for desktop/main.js. Synthetic data only.
// Electron and the Anthropic SDK are replaced by in-process mocks, so nothing
// touches a real userData directory, the Keychain, or the network.
"use strict";
const Module = require("module");
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const HERE = path.resolve(__dirname); // test data lives next to this script, never in userData
const TEST_DIR = path.join(HERE, "userdata-main-test");
const MAIN = path.resolve(process.argv[2]);

// ---- prove isolation before anything runs ----
fs.rmSync(TEST_DIR, { recursive: true, force: true });
fs.mkdirSync(TEST_DIR, { recursive: true });
const real = fs.realpathSync(TEST_DIR);
assert(real.startsWith(fs.realpathSync(HERE)), "test dir escaped the harness folder");
assert(!/Library\/Application Support|\.config\/Projects Tracker/.test(real), "test dir looks like production");
console.log("userData for this test:", real);

let encAvailable = true;
const handlers = {};
const opened = [];
const fakeElectron = {
  app: {
    getPath: (k) => { if (k !== "userData") throw new Error("unexpected getPath " + k); return TEST_DIR; },
    whenReady: () => new Promise(() => {}), // never boot a window
    on: () => {}
  },
  BrowserWindow: function () { throw new Error("no windows in harness"); },
  ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
  Menu: { setApplicationMenu() {}, buildFromTemplate() {} },
  shell: { openExternal: (u) => opened.push(u), showItemInFolder() {} },
  safeStorage: {
    isEncryptionAvailable: () => encAvailable,
    encryptString: (s) => Buffer.concat([Buffer.from("ENC:"), Buffer.from(s).map(b => b ^ 0x5a)]),
    decryptString: (b) => { if (b.slice(0, 4).toString() !== "ENC:") throw new Error("bad blob"); return Buffer.from(b.slice(4).map(x => x ^ 0x5a)).toString(); }
  }
};
class FakeAnthropic { constructor() { throw new Error("network disabled in harness"); } }
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === "electron") return fakeElectron;
  if (req === "@anthropic-ai/sdk") return FakeAnthropic;
  return origLoad.apply(this, arguments);
};
require(MAIN);

const call = async (ch, ...a) => handlers[ch]({}, ...a);
const DATA = path.join(TEST_DIR, "data.json");
const BK = path.join(TEST_DIR, "backups");
const results = [];
const rec = (id, ok, note) => { results.push({ id, ok, note }); console.log((ok ? "OBSERVED " : "NOT OBSERVED ") + id + " - " + note); };

(async () => {
  console.log("registered IPC channels:", Object.keys(handlers).join(", "));

  // M1: load returns null for "missing" AND for "unreadable"
  rec("M1a", (await call("store:load")) === null, "missing data.json -> load returns null");
  fs.mkdirSync(DATA); // a directory where the file should be -> EISDIR on read
  rec("M1b", (await call("store:load")) === null, "unreadable data.json (EISDIR) -> load ALSO returns null (indistinguishable from first launch)");
  fs.rmdirSync(DATA);

  // M2: save writes anything, without validation
  await call("store:save", "");
  rec("M2a", fs.readFileSync(DATA, "utf8") === "", "save('') writes an empty data.json");
  await call("store:save", "{not json");
  rec("M2b", fs.readFileSync(DATA, "utf8") === "{not json", "save of invalid JSON is written as-is");

  // M3: daily backup semantics
  fs.rmSync(BK, { recursive: true, force: true });
  fs.writeFileSync(DATA, JSON.stringify({ v: 3, marker: "GOOD-EARLY" }));
  await call("store:save", JSON.stringify({ v: 3, marker: "SECOND" }));
  const files = fs.readdirSync(BK);
  const day = new Date().toISOString().slice(0, 10);
  rec("M3a", files.length === 1 && files[0] === `data-${day}.json`, `first save of the day backs up previous file as ${files[0]} (UTC date from toISOString)`);
  rec("M3b", JSON.parse(fs.readFileSync(path.join(BK, files[0]), "utf8")).marker === "GOOD-EARLY", "backup holds the version BEFORE the first save of the day");
  fs.writeFileSync(DATA, "{corrupt");
  await call("store:save", JSON.stringify({ v: 3, marker: "SEED-LIKE" }));
  rec("M3c", JSON.parse(fs.readFileSync(path.join(BK, files[0]), "utf8")).marker === "GOOD-EARLY" && !fs.readdirSync(TEST_DIR).some(f => f.includes("corrupt")),
    "later same-day save overwrites a corrupt data.json with no copy of the corrupt file kept anywhere");
  fs.rmSync(BK, { recursive: true, force: true });
  fs.writeFileSync(DATA, "{corrupt-first-of-day");
  await call("store:save", "{}");
  rec("M3d", fs.readFileSync(path.join(BK, `data-${day}.json`), "utf8") === "{corrupt-first-of-day", "first save of a day copies a corrupt file into the backup without validation");

  // M4: backup failure is swallowed, save still proceeds
  fs.rmSync(BK, { recursive: true, force: true });
  fs.writeFileSync(BK, "not a dir"); // mkdir backups will fail
  let threw = false; try { await call("store:save", JSON.stringify({ v: 3 })); } catch { threw = true; }
  rec("M4", !threw && fs.readFileSync(DATA, "utf8") === JSON.stringify({ v: 3 }), "backup failure is silently ignored and the overwrite still happens");
  fs.rmSync(BK, { force: true });

  // M5: write failure surfaces as a rejected promise
  fs.writeFileSync(DATA + ".tmp", "x"); fs.rmSync(DATA + ".tmp");
  fs.mkdirSync(DATA + ".tmp"); // tmp path is a directory -> writeFileSync throws
  threw = false; try { await call("store:save", "{}"); } catch (e) { threw = String(e.code || e.message); }
  rec("M5", !!threw, "write failure rejects the IPC call (" + threw + "); renderer shows a 5s toast");
  fs.rmdirSync(DATA + ".tmp");

  // M6: API key storage
  encAvailable = true;
  await call("key:set", "  sk-test-SYNTHETIC-123  ");
  const blob = fs.readFileSync(path.join(TEST_DIR, "key.bin"));
  rec("M6a", !blob.toString().includes("SYNTHETIC") && (await call("key:has")) === true, "with safeStorage available the key file is not plaintext");
  encAvailable = false;
  await call("key:set", "sk-test-PLAINTEXT-456");
  rec("M6b", fs.readFileSync(path.join(TEST_DIR, "key.bin"), "utf8") === "sk-test-PLAINTEXT-456", "with safeStorage unavailable the key is written in PLAINTEXT, silently");
  const mode = (fs.statSync(path.join(TEST_DIR, "key.bin")).mode & 0o777).toString(8);
  rec("M6c", true, "key.bin file mode " + mode + " (default umask, not 0600)");
  encAvailable = true;
  rec("M6d", (await call("key:has")) === false, "key written while encryption was unavailable is unreadable once it becomes available (decrypt throws -> treated as no key)");
  await call("key:set", "");
  rec("M6e", !fs.existsSync(path.join(TEST_DIR, "key.bin")), "empty key removes key.bin");

  // M7: ai:ask with a bad payload
  threw = false; try { await call("ai:ask", undefined); } catch (e) { threw = e.constructor.name; }
  rec("M7", !!threw, "ai:ask(undefined) throws " + threw + " (no input validation; renderer catches it)");

  // M8: URL opening
  await call("open:url", "http://example.test"); await call("open:url", "javascript:alert(1)"); await call("open:url", "https://example.test/x");
  rec("M8", opened.length === 1 && opened[0] === "https://example.test/x", "open:url only passes https:// URLs to the OS");

  fs.writeFileSync(path.join(HERE, "main-results.json"), JSON.stringify(results, null, 1));
  fs.rmSync(TEST_DIR, { recursive: true, force: true });
  console.log("cleaned", TEST_DIR);
})().catch(e => { console.error("HARNESS ERROR", e); process.exit(1); });
