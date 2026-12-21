# Audit harnesses (Phase 1)

These two scripts back the "Reproduced in isolated testing" claims in `../REVIEW.md`.
They are **not** part of the app, are not referenced by `desktop/package.json`, and use
**synthetic data only**.

| Script | What it runs | Isolation |
|---|---|---|
| `main-harness.js` | The real `desktop/main.js` IPC handlers in plain Node, with `electron` and `@anthropic-ai/sdk` replaced by in-process mocks. | `app.getPath("userData")` is mocked to `audit/userdata-main-test/`. The script asserts the resolved path is inside this folder and does not look like `Library/Application Support` before any handler runs, then deletes the folder at the end. No window, no Keychain, no network (the SDK mock throws if constructed). |
| `renderer-harness.js` | The real `desktop/app/index.html` + `app.js` in headless Chromium (Playwright). | `window.store` is a mock whose "data.json" lives in the Node process' memory. Every request that is not `file://` is aborted and counted (the run reports 0). The browser uses a throw-away profile. |

Run (from the repository root):

```bash
node audit/main-harness.js desktop/main.js
```

```bash
node audit/renderer-harness.js desktop/app
```

The second one needs Playwright, which is **not** a project dependency. Do not install it
into `desktop/` without deciding to (see REVIEW.md, roadmap section 6).
Neither script can reach `~/Library/Application Support/Projects Tracker/`.
