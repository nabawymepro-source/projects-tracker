# Audit harnesses and UI check

Synthetic data only. None of these scripts is part of the app or referenced by
`desktop/package.json`, and none can reach `~/Library/Application Support/Projects Tracker/`.

| Script | Targets | What it runs |
|---|---|---|
| `ui-check.js` | **current code** | The real page (`index.html`, `core.js`, `app.js`) in headless Chromium, through the real `preload.js`, wired to the real `main.js` IPC handlers and `storage.js` (fake Electron, as in `npm test`). Each scenario gets its own folder under `desktop/.test-environment/`. Every request that is not `file://` is aborted. Covers the Phase 2 fixes and a whole-app regression. |
| `main-harness.js` | commit `d29cff2` (the audited code) | The original `main.js` IPC handlers with mocked Electron (Phase 1, scenarios M1-M8). |
| `renderer-harness.js` | commit `d29cff2` | The original UI with a mock store (Phase 1, scenarios S1-S22). |

The two Phase 1 harnesses document the problems as they were. They do not run
against the current code, whose IPC contract changed. To repeat them, run them
against a checkout of `d29cff2`.

```bash
node audit/ui-check.js
```

`ui-check.js` and `renderer-harness.js` need Playwright, which is **not** a
project dependency. Do not add it to `desktop/` without deciding to (REVIEW.md
roadmap, section 6). `SHOTS=<folder>` saves screenshots of key screens.

Isolation of `main-harness.js`: `app.getPath("userData")` is mocked to
`audit/userdata-main-test/`, the script asserts the resolved path before any
handler runs, and deletes the folder at the end.
