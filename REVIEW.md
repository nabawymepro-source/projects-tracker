# Projects Tracker v3.1.0 — Production-Readiness Audit (Phase 1)

| | |
|---|---|
| Audited commit | `d29cff2` on branch `claude/modest-darwin-1hub4b` (same tree as `main`) |
| Date | 2026-12-21 |
| Scope | Every tracked file: `desktop/main.js`, `desktop/preload.js`, `desktop/app/{index.html,app.js,styles.css,seed.js}`, `desktop/package.json`, `desktop/package-lock.json`, `README.md`, `.gitignore`, icons |
| Not available for audit | `build/` (Python seed scripts), the ClickUp export, any real `data.json`, real backups, the private seed. All are git-ignored or live only on the owner's Mac. |
| Phase | **Audit only. No application code was changed.** |

No private project, contact or financial data appears in this report. Every example uses synthetic data, with marker strings such as `CONTACT_NAME_MK`.

> **Phase 2 update (2026-12-21):** the approved items R1.0, R1.1, R1.2, R1.3, R1.4, R2.1, R2.2 and R6.1 are implemented. F-01 and F-02 (both CRITICAL) are fixed, as are F-03, F-04, F-09 and F-10; F-08 is mitigated. At the owner's request the Assistant and its Anthropic API key were then removed entirely, which makes F-13, F-14, F-15 and F-28 no longer applicable (see §9.6). See **§9** for the status of each finding, the tests and what still needs checking on the Mac. Sections 1–8 below are the original audit of `d29cff2` and are kept unchanged.

---

## 0. How to read this report

**Severity:** CRITICAL = likely data loss or severe exposure · HIGH = serious correctness/privacy/reliability problem · MEDIUM = important, limited scope · LOW = minor · INFO = observation.

**Verification status:**
- *Confirmed by code inspection*: read in the code, not executed.
- *Reproduced in isolated testing*: executed by one of the harnesses in `audit/` with synthetic data. Scenario IDs (M1–M8 for the main process, S1–S22 for the renderer) refer to those harnesses.
- *Requires runtime verification*: needs the real Electron app on macOS, which was **not** run.
- *Requires user decision*: the right behaviour depends on what you want.

**What "isolated testing" means here.** The real Electron app was **not** started at any point. Two harnesses were used instead:
1. `audit/main-harness.js` loads the real `desktop/main.js` in plain Node, with `electron` and `@anthropic-ai/sdk` replaced by mocks. `userData` is forced to a folder next to the script, and the script asserts that before running anything.
2. `audit/renderer-harness.js` loads the real `desktop/app/index.html` in headless Chromium, with a mock `window.store` whose "data.json" is an in-memory string. All network requests are aborted (0 attempted).

The audit ran in a Linux cloud container that has **no** Projects Tracker data directory (checked: no `~/.config/Projects Tracker`, no `~/Library`). Your production data on the Mac was never reachable from here.

---

## 1. Executive summary

The app is small, readable and has several good foundations: `contextIsolation` and `sandbox` on, a strict script CSP, consistent HTML escaping, local-date arithmetic that survives DST, an atomic rename on save, an API key that never reaches the page, and AI suggestions that are only added on an explicit click. All dependencies are on their latest versions, and `npm audit` reports 0 vulnerabilities.

**Data safety is the weak point.** Two CRITICAL problems can silently destroy real data in ordinary use:

- **F-01:** If `data.json` is empty, corrupt, unreadable, has an unexpected `v`, or the read fails for any reason, the app quietly loads the bundled seed and **saves it over the real file within 250 ms**. No error is shown. If you already saved earlier the same day, no copy of the damaged file is kept anywhere.
- **F-02:** Undo restores a full snapshot taken at the last "done/delete" action. One ⌘Z, even hours later, while focus is outside a text field, silently reverts **everything** done since: fund entries, new tasks, notes, stage changes. The reverted state is then saved.

Six HIGH findings follow:
- Running from source (`npm start`) uses the **same data folder** as the installed app, and there is no single-instance lock (F-03).
- The last ~0.75 s of typing is lost when the window closes (F-04).
- One click on a step's **Delete** erases its study notes with no undo (F-05).
- Destructive actions have no confirmations (F-06).
- The once-a-day, unvalidated backup is the only safety net (F-07).
- The GitHub repository is **public** while `seed.js` stays tracked, so regenerating it from your private data and committing would publish that data (F-08).

**The business rules are mostly advisory.** The two-active-projects limit is enforced in the normal UI path but not at the data layer. "Every active project has a dated next step" is a reminder only. There is no gate or spending enforcement and no stage order (F-17 to F-19).

**Privacy.** Contact names, phones, addresses and notes are **not** sent to Anthropic. Every question does send:
- all project names (parked ones included), summaries, study-note excerpts and task titles;
- the last two weekly reviews;
- the fund total.

Task notes are added when one project is selected (F-13).

**Not production-ready yet.** F-01 to F-08 should be fixed, with tests, before the app is trusted further.

---

## 2. Repository inventory and Git state

| Item | Finding |
|---|---|
| Git | Initialized. 2 commits (`54dd905` initial README, `d29cff2` the app). Working tree was clean at start. Branches: `main`, `claude/modest-darwin-1hub4b`. History was not altered. |
| Remote visibility | **The GitHub repository is public** (checked with the GitHub API). |
| History scan | All 19 objects in history were scanned for API keys, private keys, passwords, Egyptian phone formats and ClickUp references. The only hit is the `sk-ant-…` placeholder text in the settings dialog. Arabic text in tracked files is limited to UI presets and default step names. **No real user data is in history.** |
| Author metadata | The initial commit's author field contains a personal e-mail address, so it is public. INFO. Rewriting public history is not recommended. GitHub's "noreply" address can be used for future commits. |
| `.gitignore` | Ignores `node_modules/`, `dist/`, `__pycache__/`, `*.zip`, `.DS_Store`, `build/`, `seed.private.js`. It does **not** ignore `data.json`, `backups/`, `key.bin`, `*.bin`, `.env*`, or a future `.test-environment/` (see F-08). |
| `desktop/app/seed.js` | **Tracked**, currently synthetic sample data (5 sample projects, 7 tasks, 1 contact). Being tracked means `.gitignore` cannot protect it (F-08). |
| `build/` scripts, ClickUp export | Absent from the repo (git-ignored). **Not audited.** |
| Tests / CI / lint config | None exist. |
| Sizes | `app.js` 818 lines / 73.7 KB (matches your estimate), `main.js` 124, `preload.js` 11, `index.html` 73, `styles.css` 317. |
| Dependencies (lockfile) | `electron` 45.8.2, `@anthropic-ai/sdk` 1.23.0, `@electron/packager` 20.3.1. All are the latest published versions. `npm audit`: 0 vulnerabilities. |

---

## 3. Where the real data lives, and what can touch it

### 3.1 How the data directory is resolved

`main.js:6` uses `app.getPath("userData")`. Electron derives that from the app name, which comes from `productName` in `desktop/package.json` ("Projects Tracker"):

`~/Library/Application Support/Projects Tracker/`

Files the app writes there:

| File | Written by |
|---|---|
| `data.json` | `store:save`, every save (`main.js:21-31`) |
| `data.json.tmp` | `writeAtomic` (`main.js:10-15`) |
| `backups/data-YYYY-MM-DD.json` | first save of each **UTC** day (`main.js:23-28`) |
| `key.bin`, `key.bin.tmp` | `key:set` (`main.js:43-48`) |
| Chromium's own folders (Local Storage, caches, …) | Electron default |

The code has **no override**: no `app.setPath`, no env var, no CLI switch handling. Consequences:
- `npm start` from `desktop/` and the packaged app both use **this same folder** (Electron prefers `productName` for the app name in both cases). *Confirmed by code inspection and documented Electron behaviour. Recommended runtime check on the Mac: print `app.getPath("userData")` once.*
- Until roadmap item R1.1 exists, **any run of the app on your Mac is a run against production data.** Do not test from source on that Mac.
- Renaming `productName` in the future would point the app at a new, empty folder. The app would then start with seed data, and the real data would look lost even though it still exists (F-21).

### 3.2 Every code path that reads or changes the data

| Operation | Reads | Writes | Trigger |
|---|---|---|---|
| Boot | `data.json` via `store:load` | **`data.json` (seed)** when the file is missing, unreadable, empty, invalid JSON or `v !== 3` (F-01) | every launch / new window |
| Any edit | — | `data.json`, plus a daily backup of the previous file | 250 ms after the last change |
| Undo (⌘Z / toast) | in-memory snapshot | `data.json` with the snapshot (F-02) | user |
| `key:set` | — | `key.bin` (encrypted, or **plaintext** if encryption is unavailable, F-15) | Settings |
| `ai:ask` | `key.bin` | — | sends project context to `api.anthropic.com` |
| `store:reveal` | — | — | opens Finder |
| Fallback when the preload is missing | `localStorage["pt-v2"]` | `localStorage` only (sample data shown as "Preview") | only if `window.store` is undefined |

### 3.3 Source of truth: seed vs. persisted vs. user data

| Category | Actual behaviour | Evidence |
|---|---|---|
| Initial seed | `window.SEED` from `app/seed.js`. Used **only** when no valid v3 file exists. | `app.js:812` |
| Existing persisted data (v3) | Loaded verbatim. **No seed merge, no validation, no normalization.** | `app.js:811-812` |
| User-created records | Pushed into `S.projects/tasks/contacts`, IDs from `uid()` (`Date.now` + `Math.random`). The whole file is rewritten on each save. | `app.js:17, 291, 600, 751` |
| User-modified records | Objects mutated in place, then the whole file is rewritten. | throughout |
| User-deleted records | Hard delete from the arrays, no tombstone. A seed record you deleted does **not** come back on restart (no merge for v3), **unless** the F-01 fallback runs, in which case **all** seed records return and your records disappear. | `app.js:759, 771-774` |
| Unknown fields | Kept on normal saves (records are mutated, never rebuilt). *Reproduced: S5b.* Lost in the F-01 / F-12 paths. | |
| Imported (ClickUp → `build/` → seed) | Only enters the app through `seed.js` at first launch, or through the legacy v2 merge. The scripts were not available to audit. | `app.js:35-66` |

### 3.4 Migrations

There is exactly one migration routine, `migrate(old)` (`app.js:35-66`). It **starts from a fresh copy of the seed**, then:
- copies `reviews`, `fund.entries` and `reviewDraft` from the old data;
- for `v === 2`, merges old projects, tasks and contacts onto the seed using `projMap`/`phaseMap`, with special cases for two hard-coded legacy project IDs;
- for any other value, keeps only `stage`, matched by the first 8 characters of the project name.

It is also the fallback for corrupt or unknown data (F-01). Details in F-12. There is no schema-version handling beyond `v === 3`, no backup before migrating, no rollback, and no record-count check.

---

## 4. Findings

Findings are listed by severity. The **Test** line names the automated test that should prove the fix.

### F-01 — Any unreadable, empty, corrupt or unrecognized `data.json` is silently replaced with seed data
- **Severity:** CRITICAL · **Category:** Data integrity
- **Location:** `desktop/app/app.js:805-817`, `app.js:35-66`, `desktop/main.js:18-20`
- **Evidence:**
  ```js
  // main.js:19 — every read error becomes "no file"
  try { return fs.readFileSync(dataFile(), "utf8"); } catch { return null; }
  // app.js:809-815
  try { raw = await window.store.load(); } catch (e) { $("store").textContent = "Couldn't open the data file: " + e.message; }
  let d = null; try { d = raw ? JSON.parse(raw) : null; } catch {}
  S = d && d.v === 3 ? d : migrate(d);      // migrate() starts from window.SEED
  fileOn = !!window.store;
  if (!d || d.v !== 3) save();              // writes seed over data.json after 250 ms
  $("store").innerHTML = window.store ? "Projects Tracker<br>Saved on this Mac" : ...; // hides the error text
  ```
- **Why it matters:** The app cannot tell "first launch" from "my data could not be read". Every failure ends in a seed overwrite: an `EIO`/`EACCES`/`EISDIR` read error, a zero-byte file after a crash or power loss, a JSON syntax error after a hand edit or sync conflict, `"v": "3"` as a string, or a future `v: 4` after a downgrade. The error message is replaced on the next line, so you never see it.
- **Impact:** The file on disk becomes seed data within 250 ms. Whether anything survives depends on when it happens:
  - If the app had **already saved today**, today's backup already exists. The corrupt original is overwritten with **no copy anywhere** (M3c). You can only go back to that day's backup and lose the day's work.
  - If it is the **first save of the day**, the damaged file is copied into today's backup without validation (M3d). The last good version is the previous day's backup.
  - Either way, the app keeps showing sample projects and **every new edit is made on top of seed data.**
- **Reproduce (isolated):**
  - S1: invalid JSON → seed saved, no error shown.
  - S2: empty file → seed saved.
  - S3: `load()` rejects → seed saved, sidebar shows "Saved on this Mac".
  - S4a: `v: 4` → your projects, tasks and contacts are replaced by seed; only reviews and fund entries are kept.
  - S4b: `v: "3"` → same as S4a.
  - M1b: an unreadable path returns `null`, exactly like a missing file.
- **Recommendation:**
  1. `store:load` returns a tagged result: `{ok, text}` / `{missing}` / `{error: code}`.
  2. Write seed **only** on `missing`, and only if `backups/` is empty too.
  3. On any other condition, before any save: copy the original bytes to `data.corrupt-<timestamp>.json`, disable saving, and show a recovery screen. It should offer "restore the newest backup that parses and validates" (copy, never move) or "quit".
  4. Never route unknown versions through `migrate()`. A newer `v` should open read-only with a clear "this data was written by a newer version" message.
- **Test:** For each of empty / invalid JSON / `null` / `{}` / `v:"3"` / `v:4` / read error, assert that `data.json` is **byte-identical** after boot plus 2 s, that a quarantine copy exists, that saving stays blocked until the user acts, and that a recovery message is visible.
- **Status:** Reproduced in isolated testing.

### F-02 — Undo restores a whole-state snapshot that may be hours old, reverting unrelated work
- **Severity:** CRITICAL · **Category:** Data integrity / Undo
- **Location:** `app.js:73-75` (`snap`/`undo`), `app.js:799` (⌘Z), snapshot callers at `app.js:492, 759, 771-774`
- **Evidence:**
  ```js
  function snap() { undoSnap = JSON.stringify(S); }
  function undo() { if (!undoSnap) return; S = JSON.parse(undoSnap); undoSnap = null; save(); render(); ... }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && undoSnap && !typing) { e.preventDefault(); undo(); }
  ```
  `snap()` runs only for done/undone toggles and deletions. Nothing clears `undoSnap` when other edits happen: notes, new tasks, stage changes, fund entries, reviews, contacts, AI-added tasks.
- **Why it matters:** "Undo the last modification" is actually "go back to the moment of the last done-toggle or delete". ⌘Z is a reflex on a Mac. It only needs focus outside an input, for example after clicking a checkbox, a list row or a nav button. There is no redo and no message saying what was undone.
- **Impact:** Silent loss of any amount of work, financial entries included, and it is saved to disk immediately. The only way back is the start-of-day backup.
- **Reproduce (isolated, S6):** mark a task done → log a fund month → add a task → click a nav button → ⌘Z. The fund entry and the new task are both gone (fund entries 3 → 2) and the state is saved.
- **Recommendation:** Keep the single-level model you asked for, but make it exact:
  - Each mutation records an inverse for **only the records it touched**.
  - Any later mutation clears the undo slot.
  - The undo toast says what will be undone.
  - The simplest safe first step is to clear `undoSnap` inside every mutating path except the one that created it.
- **Test:** done → unrelated edit → ⌘Z leaves both changes in place (the slot is empty). done → ⌘Z restores only that task's `status`/`doneAt`. Delete project → ⌘Z restores the project with its tasks and contacts.
- **Status:** Reproduced in isolated testing.

### F-03 — Dev runs and the installed app share one data folder; no single-instance lock; no test isolation switch
- **Severity:** HIGH · **Category:** Data integrity / Testing safety
- **Location:** `main.js:6` (path), `main.js:117-124` (lifecycle). There is no `requestSingleInstanceLock`.
- **Evidence:** §3.1. A grep for `requestSingleInstanceLock|setPath|user-data-dir` finds nothing.
- **Why it matters:** Each running copy keeps its own full copy of the state in memory and rewrites the **whole** file on every save. If `npm start` runs while the installed app is open, or two app bundles at different paths are both open, the last writer wins and the other copy's edits are overwritten without warning. Testing a change from source on the Mac also tests against your real data.
- **Impact:** Lost edits. Development experiments can corrupt production data.
- **Reproduce:** Not run (requires Electron on macOS).
- **Recommendation:**
  - (a) `app.requestSingleInstanceLock()`; the second instance focuses the first and quits.
  - (b) R1.1: a test-only data-directory override applied with `app.setPath("userData", …)` before `ready`. It is accepted only for a path containing `.test-environment` and outside `~/Library/Application Support/Projects Tracker`, and the resolved path is logged at startup.
  - (c) Until (b) exists, document "never run from source on the Mac that holds your data".
- **Test:** Launching twice → the second process exits. With the override set, assert the logged path, write a canary, and assert the production folder's modification time is unchanged.
- **Status:** Confirmed by code inspection; the two-instance overlap requires runtime verification.

### F-04 — Edits made in the last ~0.4–0.75 s before the window closes are never saved
- **Severity:** HIGH · **Category:** Data integrity / Persistence
- **Location:** `app.js:67-72` (250 ms save debounce), text fields with a 400–500 ms debounce at `app.js:333-334, 407-408, 460-461, 537-538`. There is no `beforeunload`, `before-quit` or window `close` flush.
- **Evidence:** A grep for `beforeunload|before-quit|close` handlers in `main.js`/`app.js` finds none. Inputs such as phone/area/address commit only on `change`, which requires leaving the field.
- **Why it matters:** Closing the window (red button, ⌘W, ⌘Q) right after typing is normal. The pending timers die with the page.
- **Impact:** The tail of a note, title or study edit is lost, with no error.
- **Reproduce (isolated, S7):** type into task notes and close immediately → the text is never saved. Control S7b: waiting ~1 s → saved.
- **Recommendation:** Keep one "dirty" flag. On `beforeunload` and in main's `close`/`before-quit`, flush synchronously: commit the focused field's value, then do one final write. Main should wait for the renderer's acknowledgement, with a timeout, before letting the window close.
- **Test:** Type and close within 50 ms → the text is in `data.json`. Repeat for title, notes, contact phone and study text.
- **Status:** Reproduced in isolated testing.

### F-05 — Deleting a step deletes its study notes with one click: no confirmation, no undo
- **Severity:** HIGH · **Category:** Data integrity / UX
- **Location:** `app.js:308` (the Delete button appears for any step with no tasks), `app.js:766` (`delPhase`, no `snap()`)
- **Evidence:** `delPhase: d => { const p = P(d.pid); if (p.phases.length < 2) return; p.phases = p.phases.filter(x => x.id !== d.f); save(); render(); }`
- **Why it matters:** Steps with no tasks often hold the longest content: the feasibility study notes.
- **Impact:** Permanent loss of the study text, except for whatever the daily backup holds.
- **Reproduce (isolated, S8):** a step with notes and no tasks → Delete → notes gone, and ⌘Z does nothing.
- **Recommendation:** Confirm whenever the step has a note. Make the deletion undoable.
- **Test:** Delete a step that has a note → a confirmation appears. Cancel → nothing changes. Confirm → ⌘Z restores the step with the exact same note.
- **Status:** Reproduced in isolated testing.

### F-06 — Destructive actions on projects, contacts, tasks and fund records have no confirmation, and undo is fragile
- **Severity:** HIGH · **Category:** Data integrity / UX
- **Location:**
  - `app.js:771`: Delete project **also deletes all its tasks and contacts**.
  - `app.js:759`: delete task from the drawer.
  - `app.js:772-773`: menu deletes.
  - `app.js:774`: remove fund month.
  - `app.js:673`: logging an existing month **replaces** its amount, with no snapshot.
- **Why it matters:** One click deletes a project together with every supplier or partner contact linked to it. Undo works only until the next done-toggle or delete (F-02), and the toast disappears after 5 s. Overwriting a fund month is not undoable at all.
- **Impact:** Loss of contacts, task history and financial entries.
- **Reproduce (isolated):**
  - S20: deleting a project removed its 4 tasks and 2 contacts; after one later done-toggle the deletion could not be undone.
  - S13b: re-logging a month overwrote the amount, and ⌘Z did nothing.
- **Recommendation:** A confirmation dialog that names the counts ("Delete project, 4 tasks and 2 contacts?"). Offer "move contacts to another project" instead of deleting them. Confirm before overwriting a logged month and show the old amount. Consider a soft-delete or trash later (requires user decision).
- **Test:** Each destructive action requires confirmation, and cancelling leaves `data.json` byte-identical. Fund overwrite shows the old and new values.
- **Status:** Reproduced in isolated testing.

### F-07 — Backups: one per UTC day, unvalidated, failures swallowed, no restore path
- **Severity:** HIGH · **Category:** Recovery
- **Location:** `main.js:22-28`
- **Evidence:**
  ```js
  const f = path.join(b, `data-${new Date().toISOString().slice(0, 10)}.json`);
  if (!fs.existsSync(f) && fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), f);
  } catch {}
  ```
- **Why it matters:**
  - Only the state **before the first save of each day** is kept. Nothing protects today's work (F-01, F-02).
  - The file is copied without checking that it parses (M3d), so a corrupt or seed-overwritten file becomes a "backup".
  - The day is the UTC day, so in Cairo the backup "day" starts at 02:00 or 03:00. A save at 00:30 on Dec 22 writes `data-2026-12-21.json`.
  - Backup errors are silently ignored and the overwrite still happens (M4).
  - Nothing is backed up before migrations, seed writes or restores.
  - There is no restore feature and no documented procedure.
  - Retention: none. Backups accumulate forever. That is safe, but unbounded; at the current size it is negligible.
- **Impact:** At least one day of work is exposed. Recovery depends on the user knowing to quit the app (⌘Q, not just closing the window) and copy a file by hand.
- **Reproduce (isolated):** M3a–M3d, M4, plus the date computation in §6.
- **Recommendation:**
  - Validate (parse plus minimal shape) before copying.
  - Add rolling snapshots, for example at most one per hour, and **always** one before any seed write, migration or restore. Use local dates and add a time to the name.
  - Never delete backups automatically. Retention requires user decision.
  - Add "Restore from backup…" in Settings. It copies the current file to quarantine first, then validates and copies the chosen backup.
  - Document the manual procedure in the README.
- **Test:** A corrupt `data.json` is not copied as a backup. A backup exists before any seed or migration write. A restore keeps the previous file in quarantine. Backup failure blocks the overwrite and surfaces an error.
- **Status:** Reproduced in isolated testing.

### F-08 — Public repository plus a tracked `seed.js`: risk of publishing private data
- **Severity:** HIGH · **Category:** Privacy / Git safety
- **Location:** `.gitignore`, `desktop/app/seed.js`, `README.md:28`, `desktop/package.json:10`
- **Evidence:**
  - The repository visibility is `public`.
  - `seed.js` is tracked, so `.gitignore` does not apply to it.
  - `seed.private.js` is ignored but never loaded by `index.html`, so the build scripts presumably write the real `seed.js`. This requires confirmation from you.
  - The README's packaging command (`README.md:28`) lacks `--ignore=^/build`, unlike the npm script.
  - `.gitignore` lacks `data.json`, `backups/`, `key.bin`, `.env*`, `.test-environment/`.
- **Why it matters:** Regenerating `seed.js` from the ClickUp export and running `git commit -a` / `git push` would publish personal project, financial and contact data to the internet. Removing it later does not remove it from clones or caches. If `build/` sits inside `desktop/`, the README command would also pack the export into the `.app`. `asar` (on by default in packager 20.3.1) is an archive format, not encryption, so anyone with the `.app` can read the bundled seed.
- **Impact:** Irreversible privacy exposure.
- **Reproduce:** Not applicable (preventive).
- **Recommendation:**
  - Make the private seed an untracked file the build reads, and keep `seed.js` as a committed sample that never changes.
  - Add a pre-commit check that rejects changes to `desktop/app/seed.js` and any staged `data*.json`, `backups/` or `key.bin`.
  - Extend `.gitignore`.
  - Fix the README command.
  - Consider making the repository private (requires user decision).
- **Test:** Stage a modified `seed.js` → the commit is refused. `git check-ignore` covers the new patterns. A packaged app does not contain `build/` or `seed.private.js`.
- **Status:** Confirmed by inspection; how your real seed is produced requires user decision.

### F-09 — No validation when saving (main) or loading (renderer)
- **Severity:** MEDIUM · **Category:** Data integrity
- **Location:** `main.js:21-31`, `app.js:811-812`
- **Evidence:** `store:save` writes whatever string it receives: `""` and `"{not json"` were both written (M2a/M2b). On load, any object with `v === 3` is accepted.
  - A v3 file missing arrays crashes the boot with a blank window (S22). It does **not** overwrite the file, which is good.
  - Three active projects are accepted (S9b).
  - Amounts stored as strings corrupt totals (S13a, F-25).
- **Why it matters:** One renderer bug can persist a broken file, and the broken file then triggers F-01 on the next launch. Duplicate IDs or broken references are never detected (`T(id)` returns the first match).
- **Recommendation:**
  - Main: `JSON.parse` the payload and check its top-level shape before writing; reject anything else.
  - Renderer: a non-destructive validator at load that reports duplicate IDs, dangling `pid`/`phase` references, wrong types and rule violations in a diagnostics panel. It never auto-deletes and keeps unknown fields.
- **Test:** `store:save("")` rejects and leaves the file unchanged. A fixture with duplicate IDs and dangling references loads, lists every anomaly, and saves back byte-identical if nothing is edited.
- **Status:** Reproduced in isolated testing.

### F-10 — Writes are atomic against process crashes but not against power loss
- **Severity:** MEDIUM · **Category:** Durability
- **Location:** `main.js:10-15`
- **Evidence:** `writeFileSync(tmp)` then `renameSync(tmp, file)`, with no `fsync` of the file or the directory, and a fixed `data.json.tmp` name.
- **Why it matters:** A crash *during* the write leaves the old file intact, which is good. After a power loss or kernel panic, though, the rename can reach disk before the data, leaving an empty or partial `data.json`, which then triggers F-01. Concurrent writes from one window are serialized (handlers are synchronous and IPC is ordered), so there is no interleaving inside one process; F-03 covers multiple processes.
- **Recommendation:** Write to a unique temp file, `fsync` it (Node's `fsync` uses `F_FULLFSYNC` on macOS via libuv), rename, then `fsync` the directory. Keep the previous file as `data.prev.json`.
- **Test:** A fault-injection test that kills the writer between each step and asserts the result is always either the old or the new valid file.
- **Status:** Confirmed by code inspection; power-loss behaviour requires runtime verification and cannot be reproduced here.

### F-11 — Save failures are nearly invisible
- **Severity:** MEDIUM · **Category:** Reliability / UX
- **Location:** `app.js:71` (5-second toast), `app.js:815` (static "Saved on this Mac")
- **Evidence:** When a write fails, the IPC call rejects (M5) and a toast appears for 5 s. The sidebar keeps saying "Saved on this Mac" permanently, and edits keep appearing to work.
- **Impact:** You can keep working for hours believing the data is saved (disk full, permissions, external drive).
- **Recommendation:** A persistent "Not saved — retrying" banner until a save succeeds, and a "last saved hh:mm" status driven by actual write results.
- **Test:** Make the write fail → the banner stays. Fix it → the banner clears after the next successful write.
- **Status:** Reproduced in isolated testing (M5); the UI part is confirmed by code inspection.

### F-12 — The legacy migration is lossy, depends on the bundled seed, and has no backup or rollback
- **Severity:** MEDIUM · **Category:** Migration safety
- **Location:** `app.js:35-66`
- **Evidence:**
  - It starts from the **seed**, not from the user's data.
  - v2 tasks whose phase cannot be mapped are dropped (`if (pid)`, line 55).
  - Seed records the user deleted in v2 come back.
  - The non-v2 branch keeps only `stage`, matched by an 8-character name prefix, and drops every task and contact.
  - It relies on `projMap`/`phaseMap` and hard-coded legacy IDs that only exist in the private seed. The public sample seed has empty maps, so the same v2 file migrates differently depending on which `seed.js` was bundled.
  - There are no count checks, no pre-migration backup, and no idempotency guarantee.
- **Why it matters:** Your data is presumably already v3, so this mainly matters because it is the F-01 fallback. Any future schema change must not copy this pattern.
- **Recommendation:** Remove it from the error path (F-01). Put future migrations in a pure, versioned, tested function `migrate_vN_to_vN1(data)` that never reads the seed. Back up first and compare counts, IDs and fund totals before and after; abort on any mismatch.
- **Test:** Run on an isolated copy and compare counts, IDs, references, fund sums and unknown fields before and after. Run it twice and assert the same result.
- **Status:** Confirmed by code inspection (the v2 path was not executed).

### F-13 — The Assistant sends more of your data than most questions need
- **Severity:** MEDIUM · **Category:** Privacy
- **Location:** `app.js:678-686` (`aiContext`), `main.js:91`
- **Evidence (isolated, S10b/S10e, with synthetic markers):**

  | Field | "All my projects" | One project selected |
  |---|---|---|
  | Contact name / phone / address / notes | **not sent** | **not sent** (only counts per status) |
  | Project names, groups, stages (parked included) | sent (all projects) | only that project |
  | Summaries (≤600 chars) | sent | sent |
  | Study notes | ≤300 chars per step | **≤2,000 chars per step** |
  | Task titles, status, dates | sent (all tasks) | sent |
  | Task notes | not sent | **≤400 chars per task** |
  | Last 2 weekly reviews (full text) | sent | **sent** |
  | Fund goal, total, months logged | sent | **sent** |

  Request contents are not logged anywhere (no `console.*` in main), and the API key never reaches the renderer. The UI says "Sends this data to Anthropic with your own API key" but does not show what will be sent.
- **Why it matters:** Free-text fields (study notes, task notes, reviews) can contain people's names, phone numbers, prices or negotiation details, and they are sent even for narrow questions.
- **Recommendation (requires user decision on the defaults):**
  - Project questions send only that project.
  - Leave parked projects out unless the question is about the pipeline.
  - Include reviews only for the weekly-review preset and fund data only for spending or gate questions.
  - Add a "Show what will be sent" preview.
  - Optionally redact phone-number patterns before sending.
- **Test:** For each preset, assert the exact set of fields in the context. A synthetic phone number in a task note never appears in the payload.
- **Status:** Reproduced in isolated testing (contents); the actual network call was not made.

### F-14 — AI task suggestions are not validated before saving; double-submit possible
- **Severity:** MEDIUM · **Category:** Business logic / Assistant
- **Location:** `app.js:714, 721-726, 780, 705-706, 727-738`
- **Evidence (isolated, S10a/S10d), mocked reply with 10 suggestions:**
  - The unknown project was dropped, which is good.
  - "Add all" added 9 tasks: an impossible date `2027-13-45` (the regex only checks the shape), an **empty title**, a **duplicate** of an existing task, a task in a **parked** project, and more than the stated limit of 7 (the limit is only in the prompt; the schema has no `maxItems`).
  - Nothing was saved before the click, which is good.
  - Pressing Enter twice sent **two paid requests**, because the busy flag is only applied to the button.
  - "Add all" has no undo.
- **Recommendation:**
  - Validate each suggestion: the project exists, the title is non-empty and trimmed, the date is a real calendar date (round-trip through `Date`), and it is not a duplicate of an open task in the same project (normalized title).
  - Warn when the target project is parked.
  - Cap at 7 in code.
  - Make "Add all" undoable as one operation.
  - Ignore new submits while busy.
- **Test:** A fixture reply like the one above → only valid suggestions are addable, and invalid ones are shown as rejected with a reason. Two quick Enters → one request.
- **Status:** Reproduced in isolated testing.

### F-15 — The API key silently falls back to plaintext; file permissions are default
- **Severity:** MEDIUM · **Category:** Security
- **Location:** `main.js:36-48`
- **Evidence:**
  - When `safeStorage.isEncryptionAvailable()` is false, the key is written **in plaintext** with no warning (M6b).
  - `key.bin` gets mode 0644 (M6c).
  - A key saved while encryption was unavailable becomes unreadable once it is available again, so the app reports "no key" (M6d).
  - On macOS, `safeStorage` encrypts with a key held in the Keychain item "Projects Tracker Safe Storage". The README's description ("encrypted with the macOS keychain") is accurate.
  - Because the app is unsigned or ad-hoc signed, every rebuild may trigger a Keychain prompt or fail to decrypt, so the key has to be re-entered.
- **Recommendation:** Refuse to store the key, with an explanation, when encryption is unavailable. Write with mode 0600. Show a specific message when decryption fails. Do not switch storage mechanisms without a separate decision.
- **Test:** Encryption unavailable → `key:set` refuses and `key.bin` is not created. File mode is 0600. Decryption failure → a specific error message.
- **Status:** Reproduced in isolated testing (with a mocked `safeStorage`); real Keychain behaviour on macOS requires runtime verification.

### F-16 — Any `file://` page can replace the app, and it inherits the privileged bridge
- **Severity:** MEDIUM · **Category:** Electron security
- **Location:** `main.js:114`, `preload.js:2-11`, every `ipcMain.handle`
- **Evidence:** `will-navigate` blocks everything **except** `file:` URLs. The preload is attached to the window, not to `index.html`. No handler checks `event.senderFrame.url`.
- **Why it matters:** Dropping a file on the window (for example while dragging cards on the board) normally navigates an Electron window to that file. A dropped local HTML page would then get `window.store`, and with it `save()` (overwrite `data.json`), `load()` (read everything) and `ask()` (spend on your API key). Even a harmless PDF drop replaces the app and discards pending edits (F-04).
- **Recommendation:**
  - Allow navigation only to the exact `index.html` URL.
  - Cancel `dragover`/`drop` at document level outside the board columns.
  - In every IPC handler, reject senders whose frame URL is not the app's `index.html`.
  - Validate payload types and sizes (`ai:ask(undefined)` currently throws a TypeError, M7).
- **Test:** Navigation to another `file://` URL is blocked. An IPC call from a non-app frame is rejected. Dropping a file onto the window keeps the app loaded.
- **Status:** Confirmed by code inspection; drag-and-drop navigation requires runtime verification in Electron.

### F-17 — Business rules are enforced only in UI paths, not at the data level
- **Severity:** MEDIUM · **Category:** Business logic
- **Location:** `setStage` (`app.js:569-583`), `projectDlg` (`app.js:598-602`), load (`app.js:812`), `migrate` (`app.js:46`)
- **Evidence:**
  - The two-active limit works when the stage changes through the board, the stage menu or the new-project dialog (S9a).
  - A file with three active projects loads as-is and shows "3/2 slots" (S9b).
  - The migration assigns stages without any check.
  - The work-and-savings exception is a `core: true` flag. No UI can create another core project, the core project cannot be dragged or deleted, and `stg()` always reports it as active. This part is correct.
  - When "New project" is set to Active while both slots are full, the project is shown but **not saved** until some later edit (S17); quitting at that point loses it.
- **Recommendation:**
  - One data-layer function, `applyStage(project, stage)`, that every path uses.
  - A load-time check that **reports** violations (never auto-parks).
  - Fix `projectDlg` to save the project as Idea before asking about activation.
- **Test:** Every entry point (drag, select, new-project, park-then-activate, reactivate parked) refuses a third active project. A file with three active projects loads and shows a warning.
- **Status:** Reproduced in isolated testing.

### F-18 — "Every active project has a dated next step" is a reminder, not a rule
- **Severity:** MEDIUM · **Category:** Business logic
- **Location:** `nextDlg` (`app.js:550-568`, the "Later" button), `toggleDone` (`app.js:498`), drawer due date (`app.js:540`), delete task (`app.js:759`)
- **Evidence:**
  - The prompt appears on activation and after completing the last dated task, but "Later" dismisses it.
  - Clearing the only dated next step (S9c), deleting it, or moving it to another project triggers no prompt.
  - The warnings shown in Today and the sidebar are correct.
  - A blocked or on-hold task still counts as the "next step".
- **Recommendation:** Choose between keeping it soft (add the prompt to clear, delete and move) or hard (the change is refused until a replacement date is set). **Requires user decision.**
- **Test:** Each path that removes the last dated step triggers the chosen behaviour.
- **Status:** Reproduced in isolated testing.

### F-19 — No gate or spending enforcement, and no stage order
- **Severity:** MEDIUM · **Category:** Business logic
- **Location:** `STAGES` (`app.js:21`), `setStage`
- **Evidence:**
  - Any stage can move to any stage, so Idea → Active directly is possible.
  - A project with an open gate task can be activated (S9d).
  - There is **no spending or expense data model**: "spend no money before the gate" exists only as gate-type tasks, the AI system prompt and a "ready to spend?" preset.
  - The Fund screen tracks savings only.
- **Recommendation:** Decide the rule first. One option: moving to Small trial or Active requires all gate tasks in earlier steps to be done, or an explicit override with a reason that is stored on the project. Tracking spending would be a new feature. **Requires user decision.**
- **Test:** Defined once the rule is chosen.
- **Status:** Reproduced in isolated testing / Requires user decision.

### F-20 — Search misses common Arabic spelling variants
- **Severity:** MEDIUM · **Category:** Search / UX
- **Location:** `app.js:472-484`
- **Evidence:**
  - Search is plain `toLowerCase().includes`. Searching `احمد` does **not** find `أحمد` (S11). The same applies to ة/ه, ى/ي, diacritics and tatweel.
  - It does not search step names, contact type, reviews or the fund.
  - Results are capped at 80 tasks and 60 contacts, and the section count shows the capped number, not the total.
- **Impact:** A contact you are sure exists can look missing, which leads to duplicates.
- **Recommendation:** Normalize both the query and the text (strip diacritics and tatweel, unify alef forms, ة→ه, ى→ي). Show "80 of N". Add step names.
- **Test:** A table of Arabic variant pairs all match. The count shows the true total.
- **Status:** Reproduced in isolated testing.

### F-21 — Release and packaging gaps
- **Severity:** MEDIUM · **Category:** Distribution
- **Location:** `desktop/package.json:10`, `README.md:24-31`
- **Evidence:**
  - The app is not signed with a Developer ID and not notarized. The README tells users to bypass Gatekeeper.
  - The README command differs from `npm run pack:mac`: arm64 only, no bundle ID, no ignore patterns.
  - The bundle ID is `local.projects-tracker`.
  - There is no changelog, release script, CI build, or checksum.
  - Electron fuses keep their defaults, for example `RunAsNode` is enabled; see F-23.
  - Changing `productName` silently moves the data folder (§3.1).
  - There is no auto-update, which is fine for now.
- **Recommendation:** Roadmap §9. A single scripted build. Developer ID signing, hardened runtime and notarization (requires an Apple Developer account; user decision). A version and changelog discipline. A documented rule that the data folder name never changes without a copy-based migration.
- **Test:** `spctl --assess` and `codesign --verify --deep --strict` pass on the built app. The packaged app's `userData` path equals the documented one.
- **Status:** Confirmed by code inspection; packaging was not executed.

### F-22 — Unescaped IDs in HTML attributes (attribute injection, blocked by CSP)
- **Severity:** LOW · **Category:** Security / XSS
- **Location:** `app.js:152, 155, 214, 226, 295, 308, 310, 400, 424, 453, 592, 606` (`data-*="${p.id}"`, `value="${pp.id}|${x.id}"`)
- **Evidence (S14):** A project ID containing `"` injected an `onmouseover` attribute into the sidebar. The CSP (`script-src 'self'`) blocked it (1 violation, nothing executed). Names are correctly escaped: an `<img onerror>` name rendered as text. IDs come only from `uid()`, the seed, or the data file. The AI cannot set them.
- **Recommendation:** Pass every interpolated ID through `esc()`.
- **Test:** An ID fixture with quotes and angle brackets → no extra attributes are created.
- **Status:** Reproduced in isolated testing.

### F-23 — Electron hardening gaps
- **Severity:** LOW · **Category:** Electron security
- **Evidence:**
  - No `session.setPermissionRequestHandler`, so Electron grants permission requests by default.
  - The production View menu includes DevTools (`role: "viewMenu"`).
  - Fuses are at their defaults (`RunAsNode`, `NODE_OPTIONS` and `--inspect` are enabled), which would let local software run the app binary as Node with its Keychain access.
  - The CSP has no explicit `object-src 'none'`, `base-uri 'none'` or `form-action 'none'`.
  - IPC payloads have no size limits.
  - Good: `contextIsolation: true` and `sandbox: true` are set, `nodeIntegration` is off by default, no `webview` is used, and `setWindowOpenHandler` denies all new windows and opens only `https:` links externally (M8).
- **Recommendation:** Deny all permission requests. Drop DevTools from packaged builds. Flip fuses at packaging time (`@electron/fuses`, a new dev dependency: approval needed). Tighten the CSP.
- **Status:** Confirmed by code inspection.

### F-24 — Contact status changes have side effects
- **Severity:** LOW · **Category:** Business logic
- **Location:** `app.js:465, 760`
- **Evidence:**
  - Setting Signed or Declined **erases** the follow-up date (S19), with no undo.
  - "Follow up in 3 days" also silently changes Not called → No answer.
  - No other record changes (S19 compared the rest of the data byte for byte).
  - The status list is: Not called, No answer, Got prices, Interested – visit, Agreed in principle, Signed, Declined. It has one more status than your description (No answer).
- **Recommendation:** Keep the date and just hide it for closed contacts. Make the status change explicit or rename the button.
- **Status:** Reproduced in isolated testing.

### F-25 — Fund calculations are fragile on non-numeric data
- **Severity:** LOW · **Category:** Financial correctness
- **Location:** `app.js:378, 661, 685` (`reduce((s, e) => s + e.a, 0)`)
- **Evidence:**
  - One amount stored as the string `"5000"` (by a hand edit or import) turns a total of 8,000 into **50,003,000 EGP** (S13a), and that value is also sent to the Assistant.
  - Amounts entered through the UI are numbers, so the normal path is correct.
  - The goal (240,000) comes from the seed and cannot be edited.
  - "Average a month" divides by the number of logged months, not elapsed months.
  - No other operation touches fund data, except undo (F-02) and the F-01 fallback.
- **Recommendation:** `Number(e.a)` with validation at load, flagging non-numeric entries. Consider making the goal editable (user decision).
- **Status:** Reproduced in isolated testing.

### F-26 — Date edge cases
- **Severity:** LOW · **Category:** Dates
- **Evidence:**
  - The core date logic is correct. Local `YYYY-MM-DD` parsing and `Math.round` day differences gave correct Overdue/Today/Next-7-days buckets and a correct "Tomorrow" across Egypt's 2026 DST start and end, the year boundary, and just after local midnight (S12).
  - Gaps:
    - An open window still shows yesterday's Today view after midnight until the next click (S12 midnight).
    - The AI date check accepts impossible dates (F-14).
    - "Done in the last 7 days" covers 8 calendar days (S16).
    - Backup names use the UTC date (F-07).
    - "This week" is a rolling 7 days, not a calendar week.
- **Recommendation:** Re-render when the local date changes (check every minute or on focus). Validate dates on input. Choose 7 or 8 days explicitly.
- **Status:** Reproduced in isolated testing.

### F-27 — Crash paths on unusual data
- **Severity:** LOW · **Category:** Reliability
- **Evidence (code):**
  - A project with zero steps crashes `addIt`, `newTaskDlg`, `addSug` and `nextDlg` (`p.phases[p.phases.length-1].id`).
  - Having no projects crashes `newContact` and `newTaskDlg`.
  - A task whose project is missing crashes the drawer (`p.name`, `app.js:524`).
  - A model reply that parses to a non-object throws in strict mode (`r.tasks = …`, `app.js:714`).
  - A v3 file missing arrays crashes the boot (S22).
- **Recommendation:** Guard these paths. The load-time validator (F-09) reports such data.
- **Status:** Confirmed by code inspection; S22 reproduced.

### F-28 — Assistant response handling
- **Severity:** LOW · **Category:** Reliability
- **Evidence:**
  - A `max_tokens` stop is not handled, so partial JSON would be shown as raw text (`main.js:95`).
  - There is no cancel button.
  - Errors pass `err.message` to the UI. Anthropic SDK messages do not contain the key.
  - The request itself is correct for the current API, checked against the current Claude API reference: model `claude-opus-5-5`, beta `server-side-fallback-2026-07-01` with `fallbacks: "default"`, `output_config.effort` plus a `json_schema` format using only supported keywords, refusal checked before reading content, `max_tokens: 16000` non-streaming within SDK limits, and typed error classes.
- **Recommendation:** Treat `max_tokens` as an error ("answer too long, try a narrower question"). Add a cancel action.
- **Status:** Confirmed by code inspection; no real API call was made.

### F-29 — Accessibility gaps
- **Severity:** LOW · **Category:** UX / Accessibility
- **Evidence:**
  - List rows are `div`s with click handlers, so Tab cannot reach them (arrow keys work globally).
  - Board drag-and-drop is mouse-only, though the stage menu is an alternative.
  - Dialogs move focus in but have no focus trap and do not restore focus.
  - The toast is not an `aria-live` region.
  - Good: there is a `:focus-visible` style, icon buttons have titles, there is `prefers-reduced-motion` support, and `dir="auto"`/`<bdi>` are used throughout for Arabic.
- **Status:** Confirmed by code inspection; no screen-reader test was done.

### F-30 — Stale edit timers after undo; ID generator
- **Severity:** LOW · **Category:** Reliability
- **Evidence:**
  - A text edit still waiting on its debounce timer writes into the old object after undo replaces `S`, so the edit is silently dropped.
  - `uid()` combines `Date.now()` with four `Math.random` characters. Collisions are unlikely but possible when several records are created in the same millisecond ("Add all").
- **Recommendation:** Cancel pending field timers on undo. Use `crypto.randomUUID()`.
- **Status:** Confirmed by code inspection.

### F-31 — No tests, CI or lint; `app.js` is dense
- **Severity:** INFO · **Category:** Maintainability
- **Evidence:** No test files, no CI, no lint config. `app.js` packs routing, state, persistence, rules and rendering into one 818-line file of long one-liners.
- **Recommendation:** Don't rewrite it. First pull the data layer out (load/validate/save/undo/rules) into a module that can be tested with `node:test`, without changing behaviour (roadmap §6–7).

### F-32 — Performance: no measurable problem
- **Severity:** INFO · **Category:** Performance
- **Evidence (S15):** Headless Chromium in this container, synthetic data: 80 projects, 6,000 tasks, 1,500 contacts, a 1.8 MB file.

  | Measure | Time |
  |---|---|
  | Boot to list | ~390 ms |
  | Toggling a task (full re-render) | ~55 ms |
  | Board render | ~30 ms |
  | Search | ~50–65 ms |
  | `JSON.stringify` of the state | ~9 ms |

  That is well above any realistic data size. **No optimization is recommended.**

### F-33 — Things done well (keep these)
- `contextIsolation: true`, `sandbox: true`, a minimal preload bridge, and no Node in the page.
- A CSP with `script-src 'self'`. It blocked the injection in S14.
- Consistent `esc()` / `<bdi dir="auto">` for user text. Correct LTR/RTL handling.
- Local-date parsing, which avoids the UTC trap of `new Date("YYYY-MM-DD")`, and DST-safe day differences.
- Write-to-temp-then-rename.
- The API key stays in the main process, and only a boolean reaches the page.
- Assistant suggestions require an explicit click (S10c), and unknown project IDs are dropped.
- Dependencies are current, with 0 known vulnerabilities.
- Unknown fields survive normal saves (S5b).

### F-34 — Description vs. implementation (for your records)
- **Severity:** INFO
- **Notes:**
  - "Today" hides tasks of parked projects, and shows undated tasks only for active projects.
  - "This week" is the next 7 days.
  - There are three Projects views (Board / Table / List), not two.
  - Task statuses are: To do, In progress, Blocked, On hold, Done.
  - The weekly review stores only your three texts. The "done / overdue / next steps" panel is always computed live, so past reviews are not affected by later edits, but the panel itself changes when tasks are reopened.
  - The Assistant system prompt asks for Egyptian Arabic, and the presets are written in Egyptian Arabic.

---

## 5. Feature verification matrix

| Feature | Code inspection | Isolated harness | Real Electron app run | Notes |
|---|---|---|---|---|
| Boot / load / seed fallback | ✔ | ✔ S1–S5, M1 | ✘ | F-01 |
| Save / debounce / close | ✔ | ✔ S7, M2, M5 | ✘ | F-04 |
| Backups | ✔ | ✔ M3, M4 | ✘ | F-07 |
| Undo | ✔ | ✔ S6, S8, S13b, S20 | ✘ | F-02 |
| Today screen | ✔ | ✔ S12 | ✘ | dates correct |
| Projects board/table/list, stages | ✔ | ✔ S9, S17, S20 | ✘ | F-17–F-19 |
| Contacts | ✔ | ✔ S19 | ✘ | F-24 |
| Weekly review | ✔ | ✔ S16 | ✘ | |
| Fund | ✔ | ✔ S6, S13 | ✘ | F-25 |
| Assistant context and suggestions | ✔ | ✔ S10 (mocked API) | ✘ | no real API call |
| ⌘K search | ✔ | ✔ S11 | ✘ | F-20 |
| XSS / CSP | ✔ | ✔ S14 | ✘ | |
| API key storage | ✔ | ✔ M6 (mock safeStorage) | ✘ | Keychain not tested |
| Navigation / IPC security | ✔ | partial (M7, M8) | ✘ | F-16 |
| Packaging / signing | ✔ | ✘ | ✘ | not built |
| Python `build/` scripts | ✘ (absent) | ✘ | ✘ | not in repo |

**The real app was not run.** No claim in this report says it works at runtime on macOS.

---

## 6. Tests and checks actually performed

| Check | Result |
|---|---|
| Full read of every tracked source file | done |
| Git state, branches, history; secrets/PII pattern scan of all history (counts only, no content printed) | clean (only the `sk-ant-…` placeholder) |
| Repository visibility via GitHub API | **public** |
| Search for any Projects Tracker data directory in the container | none exists |
| `node --check` on `main.js`, `preload.js`, `app.js`, `seed.js` | pass |
| `npm audit --package-lock-only` (sends only package names and versions) | 0 vulnerabilities |
| `npm view` latest versions | all three dependencies on latest |
| `@electron/packager` 20.3.1 source (tarball read in scratch, not installed) | `asar` on by default (`common.js:39`), default ignores do not cover `build/` or private files, fuses not flipped |
| `audit/main-harness.js` (17 observations) | all observed (M1–M8) |
| `audit/renderer-harness.js` (36 observations, 0 network requests) | all observed (S1–S22) |
| Backup date vs local date (Cairo) | `2026-12-22T00:30+02:00` → backup `data-2026-12-21.json`, app's today `2026-12-22` |
| Claude API request shape | checked against the current Claude API reference; correct |

Commands to repeat the harness runs are in `audit/README.md`.

## 7. Not verified, and why

- **The real Electron app on macOS**: there is no Mac here, and running it on your Mac currently means running against production data (F-03).
- **Keychain/`safeStorage` behaviour**, the Keychain prompts of an unsigned app, and decryption after a rebuild.
- **Drag-and-drop navigation** in Electron (F-16), **two instances at once** (F-03), **power-loss durability** (F-10).
- **The `build/` Python scripts, the ClickUp export and the private seed**: not in the repository. How `seed.js` is generated, and whether it could ever be committed or bundled, is unknown (F-08).
- **The v2 migration path** was read, not executed (F-12).
- **Real Anthropic responses**: mocked only. No real data and no API key were used.
- **Your actual `data.json`**: never seen. Its size, schema variants, duplicate IDs or anomalies are unknown. The validator in R2.4 should be run read-only on an isolated **copy** first.

---

## 8. Implementation roadmap (proposed — nothing here is approved yet)

Every item is a small, separate commit, each with its own tests. **No item changes your real data.** Items marked ⚠︎ need your decision first.

### 1. Critical data safety

| ID | Task | Risk | Benefit | Depends on | Acceptance criteria |
|---|---|---|---|---|---|
| R1.0 | Harden `.gitignore` (`data*.json`, `backups/`, `key.bin`, `*.bin`, `.env*`, `.test-environment/`), add a pre-commit check blocking `desktop/app/seed.js` changes and data files, fix the README packaging command (F-08) | very low | stops accidental publication | — | `git check-ignore` passes for each pattern; a staged `seed.js` edit is refused |
| R1.1 | Test-only data-dir override: `app.setPath("userData")` before `ready`, accepted only for `…/.test-environment/…` paths outside the production folder; resolved path logged (F-03) | low | makes every later test safe | — | test asserts the logged path; production folder modification time unchanged; without the variable the path equals `~/Library/Application Support/Projects Tracker` |
| R1.2 | Safe boot: tagged load result; seed only on true first launch; quarantine copy; read-only recovery screen; newer `v` opens read-only (F-01) | medium | removes the main data-loss path | R1.1 | S1–S4 become tests that assert `data.json` is byte-identical, the quarantine copy exists, saving is blocked and a message is shown |
| R1.3 | Exact single-level undo: an inverse of the last operation only, cleared by any other mutation, with a descriptive toast (F-02, F-30) | medium | removes silent reverts | — | S6 test: unrelated edits are never reverted; each undoable action restores exactly its records |
| R1.4 | Single-instance lock (F-03) | low | no cross-process overwrites | — | second launch exits and focuses the first |

### 2. Data integrity and recovery

| ID | Task | Risk | Benefit | Depends on | Acceptance criteria |
|---|---|---|---|---|---|
| R2.1 | Flush on close and quit; commit the focused field (F-04) | low | no lost keystrokes | — | type-then-close within 50 ms → text saved (title, notes, phone, study) |
| R2.2 | Durable write: unique temp file, fsync, rename, dir fsync, keep `data.prev.json`; main validates the payload before writing (F-09, F-10) | low | power-loss safety, no broken writes | — | fault-injection test; `save("")` rejected and file unchanged |
| R2.3 | Backups: validate before copy, local-time hourly plus pre-risk snapshots, never auto-delete ⚠︎ retention, "Restore from backup…" that quarantines first, README procedure (F-07) | medium | real recovery path | R1.2, R2.2 | tests for each rule; restore round-trip keeps the old file |
| R2.4 | Load-time validator that reports (never fixes) duplicate IDs, dangling references, types, rule violations, non-numeric amounts; diagnostics panel (F-09, F-25, F-27) | low | early warning | — | anomaly fixture lists every issue; no-edit save is byte-identical; first run on an **isolated copy** of your file |
| R2.5 | Persistent save-status indicator (F-11) | low | honest UI | R2.2 | forced write failure shows a banner until success |
| R2.6 | Remove the legacy `migrate()` from the error path; framework for future versioned migrations with pre-backup and count checks (F-12) | medium | safe future schema changes | R1.2, R2.3 | migration test on an isolated copy compares counts, IDs, references, fund sums, unknown fields; idempotent |

### 3. Electron security and privacy

| ID | Task | Risk | Benefit | Depends on | Acceptance criteria |
|---|---|---|---|---|---|
| R3.1 | Navigation locked to `index.html`; block file drops outside the board; IPC sender check plus payload validation (F-16) | low | closes bridge exposure | — | blocked-navigation and foreign-sender tests |
| R3.2 | Key storage: refuse when encryption is unavailable, mode 0600, clear decrypt-failure message (F-15) | low | no plaintext key | — | M6 tests become assertions |
| R3.3 | ⚠︎ Assistant data minimization per preset, plus "show what will be sent" (F-13) | low | less data leaves the Mac | your choice of defaults | per-preset field-set tests; synthetic phone in notes never sent |
| R3.4 | Escape IDs, permission handler deny-all, no DevTools in packaged builds, tighter CSP (F-22, F-23) | low | defense in depth | — | S14 shows no injected attribute; permission request is denied |
| R3.5 | ⚠︎ Electron fuses at packaging (`@electron/fuses`, new dev dependency) (F-23) | low | blocks run-as-node abuse | R9.1 | `npx @electron/fuses read` shows the chosen fuse values |

### 4. Business-logic correctness

| ID | Task | Risk | Benefit | Depends on | Acceptance criteria |
|---|---|---|---|---|---|
| R4.1 | One `applyStage()` for all paths; fix the unsaved new project (F-17) | low | rule holds everywhere | R2.4 | every entry point refuses a third active project; S17 project persisted |
| R4.2 | ⚠︎ Next-step rule: soft (prompt on clear/delete/move) or hard (F-18) | low | rule matches intent | your choice | each removal path triggers the chosen behaviour |
| R4.3 | ⚠︎ Gate rule before Small trial / Active, with an override reason (F-19) | medium | spending discipline | your choice | defined once the rule is chosen |
| R4.4 | Assistant suggestion validation, cap of 7, duplicate detection, parked warning, undoable "Add all", busy guard (F-14) | low | clean data from the AI | R1.3 | S10 fixture accepts only valid suggestions; one request per submit |
| R4.5 | Contact status keeps the follow-up date; explicit status on "follow up" (F-24) | low | no hidden edits | — | S19 date preserved |

### 5. Bugs and reliability
R5.1 midnight re-render (F-26) · R5.2 real calendar-date validation everywhere (F-14, F-26) · R5.3 guards for zero-step, no-project and orphan-task cases (F-27) · R5.4 `max_tokens` handling and a cancel action for the Assistant (F-28) · R5.5 `crypto.randomUUID()` (F-30). Each is low risk with one regression test.

### 6. Test coverage
- **R6.1** `node:test` (built into Node, **no new dependency**): main-process handlers with a mocked Electron, as in `audit/main-harness.js`, plus the extracted pure data layer (dates, validation, stage rules, undo, fund totals, migrations). Every test asserts its data directory before running.
- **R6.2** ⚠︎ UI flow tests with Playwright, a new **dev** dependency (≈ the renderer harness). Alternative without a new dependency: keep UI checks manual and test only the data layer.
- **R6.3** ⚠︎ Optional Electron end-to-end tests (Playwright's Electron support) that use only the R1.1 test directory.
- Acceptance: each F-01…F-30 fix lands with the test named in its finding; `npm test` is green and runs no code against production paths.

### 7. Maintainability (only after R6.1)
R7.1 Move load/validate/save/undo/rules out of `app.js` into `desktop/app/store.js` with no behaviour change (the tests prove it). R7.2 Name the magic numbers and debounce delays. **No framework, no TypeScript, no build step.**

### 8. UX and accessibility
R8.1 confirmations (F-05, F-06) · R8.2 Arabic-normalized search and true result counts (F-20) · R8.3 focusable list rows, a focus trap and focus restore in dialogs, an `aria-live` toast (F-29). Each is low risk with clear before/after checks.

### 9. macOS distribution and release
- **R9.1** One scripted build. Fix the README. Make sure `build/`, private seed files and the audit folder are excluded.
- **R9.2** ⚠︎ Developer ID signing, hardened runtime, notarization (needs an Apple Developer account).
- **R9.3** Version bump and `CHANGELOG.md` per release. Keep the data schema version (`v`) separate from the app version.
- **R9.4** Write down the rule: `productName`, and therefore the data folder, never changes without a copy-based migration.
- **R9.5** Auto-update: **not now.** If ever: only after signing, only replacing the app bundle, never touching `~/Library/Application Support/Projects Tracker`, and with data migrations run separately behind R2.3 backups.
- Acceptance: `codesign --verify --deep --strict` and `spctl --assess` pass; the packaged app reports the documented `userData` path.

**Suggested order:** R1.0 → R1.1 → R6.1 (scaffold) → R1.2 → R1.3 → R2.1 → R2.2 → R1.4 → R2.3 → R2.4 → R2.5 → R3.1 → R3.2 → R4.1 → R4.4 → the rest, as you decide.

---

## 9. Phase 2 progress

Approved scope: R1.0, R1.1, R1.2, R1.3, R2.1, R2.2, R1.4, with R6.1 done first so every change landed with tests. Each item is its own commit on `claude/modest-darwin-1hub4b`. **No real user data was read or changed. The real Electron app was still not run.**

### 9.1 Commits

| Commit | Item | Summary |
|---|---|---|
| `e95c3fe` | R1.0 | `.gitignore` for data, backups, keys and test folders; `.githooks/pre-commit` blocks committing them, any change to `seed.js` and API keys; packaging excludes tests and the private seed |
| `3faa082` | R6.1 | `npm test` with Node's built-in runner; per-test folders under `desktop/.test-environment/` with path proof; writes outside the folder throw; baseline tests |
| `ac5e04e` | — | File I/O moved from `main.js` to `storage.js`, no behaviour change (baseline tests and the Phase 1 harness gave identical results) |
| `ffec7df` | R1.1 | `PROJECTS_TRACKER_TEST_DATA_DIR`: test-only data folder, checked for marker, containment, symlinks and letter case; the app refuses to start if unsafe; TEST DATA label |
| `344cb1a` | R1.2 | Safe boot: damaged, unreadable or unexpected `data.json` is never replaced; exact copy kept; saving off; recovery screen; `migrate()` removed |
| `e607936` | R1.3 | Undo reverts only the most recent modification; new project saved before activation |
| `92dfa85` | R2.1 | Waiting edits applied and written synchronously on close; written at once on blur; flushed before undo snapshots and undo |
| `3bd934d` | R2.2 | Every save validated; durable write (unique temp, fsync, rename, folder fsync); `data.prev.json`; files mode 0600 |
| `fb3ff1c` | R1.4 | Single-instance lock per data folder |

### 9.2 Status of each finding

| Finding | Status | Evidence |
|---|---|---|
| F-01 seed overwrite | **Fixed** | `safe-boot.test.js`, `core.test.js`; UI U1–U5 |
| F-02 undo reverts unrelated work | **Fixed** | `core.test.js`; UI U7 (the audit's S6 scenario), U8, U9 |
| F-03 shared folder, two copies | **Fixed** (test folder + lock); lock across dev binary and packaged app needs a check on the Mac | `test-data-dir.test.js`, `single-instance.test.js`; UI U6 |
| F-04 last keystrokes lost on close | **Fixed**; real window close in Electron needs a check on the Mac | `save-on-close.test.js`, `core.test.js`; UI U11–U14 |
| F-05 step delete removes study notes | **Fixed**: a step with notes asks first, and the delete can be undone (step, notes and tasks) | walkthrough on synthetic data |
| F-06 destructive actions without confirmation | **Fixed for the large ones**: deleting a project asks first, lists what goes and keeps its contacts by default (moved to another project); logging a fund month that exists asks add or replace. Single task, contact and month deletes stay one action behind a menu or ×, each undoable right after | UI U7, U9; walkthrough |
| F-07 backups | Partly: `data.prev.json` keeps the version before each save; the recovery screen lists all copies with validity. Daily backup rules unchanged (R2.3). **Restore button added**: on the recovery screen and in Settings; only the app's own backup names and complete v3 data, the current file kept as `data.before-restore-<time>.json` first, the backup only read | `durable-write.test.js`; walkthrough from Settings and from a damaged file |
| F-08 public repo / tracked seed | **Mitigated**: hook and `.gitignore`. The hook must be enabled once per clone; making the repo private is still your decision | hook tested in a scratch clone |
| F-09 no validation on save/load | **Fixed for saves**; at load only the top-level structure is checked (deep validator R2.4 open) | `durable-write.test.js`, `core.test.js` |
| F-10 not durable on power loss | **Fixed**; syscall order and every failure point tested, a real power cut cannot be tested here | `durable-write.test.js` |
| F-11 save failures nearly invisible | **Fixed**: a red bar and "Not saved" in the sidebar until a save works, automatic retry every 8 s, and closing or quitting is held back with Try again / Keep open / Close without saving | walkthrough with a simulated full disk; the real close in Electron needs a check on the Mac |
| F-12 lossy legacy migration | **Removed**. A v2 file now shows the recovery screen; no automatic conversion exists (R2.6) | `core.test.js`, UI U2 |
| F-15 API key | **No longer applies**: the Assistant and the key were removed (§9.6); an old `key.bin` is deleted at startup | `main-baseline.test.js` |
| F-17 rules only in UI | Partly: the unsaved new project (S17) is fixed; data-level rule (R4.1) open | UI U10 |
| F-16 a `file://` page can replace the app | **Partly fixed**: the window loads only the app's own `index.html`, and files dropped on the window are ignored. The per-handler IPC sender check is still open | navigation checked against the real `main.js`; drop walkthrough |
| F-20 search misses Arabic spelling variants | **Fixed**: search ignores diacritics and tatweel and treats أ/إ/آ/ا, ى/ي, ة/ه, ؤ/و, ئ/ي and Arabic digits alike; phone numbers match without spaces; it also searches step names, small steps, trial goals and contact type, and shows true counts | walkthrough on synthetic data |
| F-24 contact status side effects | **Fixed**: Signed or Declined keeps the follow-up date (hidden, not due); the status change can be undone. "Follow up in 3 days" still moves Not called to No answer | walkthrough |
| F-26 date edge cases | **Partly fixed**: an open window now redraws when the date changes (checked every minute and on focus, never while you are typing). The other gaps listed stay | walkthrough with the clock moved past midnight |
| F-30 stale timers after undo | **Fixed** (edits flushed before undo); `uid()` unchanged | `core.test.js` |
| All others | Unchanged, as in §4 | |

### 9.3 Behaviour changes to know about

- **A `data.json` that cannot be opened safely now stops the app on a recovery screen.** That covers empty, damaged, unreadable, an older or newer format, or missing while backups exist. Before, the app replaced it with sample data. Your current file is format v3 and loads unchanged; nothing is migrated.
- New files can appear in the data folder: `data.prev.json` after the first save, `data.unreadable-<time>.json` only if a file could not be opened, and `data.before-restore-<time>.json` each time you restore a backup. Nothing in `backups/` is ever modified or deleted.
- While a save is failing, closing the window or quitting asks first instead of closing.
- `data.json` and `key.bin` become readable only by your user account (mode 0600) the next time they are written.
- Opening the app a second time focuses the running copy instead of starting another.
- `npm start` still uses your real data unless `PROJECTS_TRACKER_TEST_DATA_DIR` is set (README).

### 9.4 Tests run

- `cd desktop && npm test`: **67 tests, 67 pass**. Every test prints its data folder and runs with writes outside it blocked.
- `node audit/ui-check.js`: **16/16 pass**. It runs the real page, preload, `main.js` and `storage.js` on isolated folders, with 0 network requests. U15 is a whole-app regression: all six screens, all eight text fields whose saving changed, search, and no page errors.

### 9.5 Still to verify on the Mac (with a test folder only)

Run each with `PROJECTS_TRACKER_TEST_DATA_DIR="$PWD/.test-environment/manual" npm start` from `desktop/`. Never run these with the real folder.
1. The sidebar shows **TEST DATA**, the terminal prints the test folder, and the modification time of `~/Library/Application Support/Projects Tracker/` does not change.
2. Put `{broken` in the test folder's `data.json` and relaunch: the recovery screen appears and the file is unchanged.
3. Type in a task note and close the window immediately, then reopen: the text is there.
4. Start a second copy with the same test folder: it quits and the first window comes forward.
5. Mark a task done, log a fund month, press ⌘Z: nothing is reverted.

Before the first launch of this version with your real data, quit the app and copy the whole `~/Library/Application Support/Projects Tracker/` folder somewhere safe.

### 9.6 Assistant removed

At the owner's request the Assistant was removed entirely: its screen and every "Ask Claude" button, the API key field in Settings, the `ai:ask`, `key:has` and `key:set` channels, the Anthropic request in `main.js`, and the `@anthropic-ai/sdk` dependency (with its eight transitive packages). The app no longer sends any data over the network. On start, a `key.bin` left by an earlier version is deleted; nothing else in the data folder is touched.

- F-13 (data sent to Anthropic), F-14 (unvalidated AI suggestions), F-15 (API key storage) and F-28 (assistant response handling) no longer apply.
- What stays outside the app: the API key itself is still valid at Anthropic until it is revoked in the Anthropic Console, and macOS may still hold an empty "Projects Tracker Safe Storage" entry in Keychain Access, which can be deleted by hand.
- Existing task notes that start with "From Claude:" are user data and are left as they are.

