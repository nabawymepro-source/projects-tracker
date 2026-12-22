# Projects Tracker

A small Mac desktop app for managing personal projects step by step, from idea to execution. The layout follows the Claude desktop app: a sidebar, a list in the middle, and details on the right.

- **Focus:** the screen the app opens on. At the top, your goal: the yearly income from your investments that you could live on, compared with what the projects you are executing are expected to bring in (your own estimates), and the fund next to it. Only the projects being executed now (active and small trials), each with its one next step and a Done button, the single project that comes next in your plan (a number at the start of a name, like "3 · …", sets the order), and a count of the rest.
- **Today:** the next step of every project in progress, with one-click Done / postpone / "I'm stuck…"; projects with no progress for a week; ideas waiting for a decision; trials that ended. The list on the left keeps overdue, today, the next 7 days and contacts to follow up.
- **Week:** the next seven days with what is due and who to follow up. Drag undated tasks onto a day to plan the week.
- **Projects:** Board, Table and List views. Each project moves through Idea → Study → Small trial → Active → Parked. Drag a card to change its stage. At most two projects can be active besides "work & savings". When several projects are really parts of one, a project's menu has **Move into another project…** and **Bring other projects in…**: the project becomes a step of the other one with its tasks, study notes, contacts, spending and trials. Nothing is deleted, and it can be undone right after. Entering a stage suggests a step-by-step plan for it; the suggested steps can be edited in Settings, for all projects or per group.
- **Small trials** have a question, a success number, a spending limit and an end date. When a trial ends you decide to scale up, adjust and try again, or stop, and the result is kept in the project's history.
- **Steps and tasks** for each project, with study notes, due dates, priorities and decision gates. A task can be broken into small steps. Marking a project's next step done asks for the one after it.
- **Money:** an estimated cost and a spending log per project (trial spending included). Spending while gates are still open asks you to confirm and say why. The Fund screen shows whether your savings cover the planned projects.
- **Morning reminder:** a Mac notification at the time you choose lists today's steps, overdue work, trials to decide and follow-ups. The app can open at login.
- **Contacts:** call status, follow-up dates and notes.
- **Weekly review** project by project (what moved, the next step and its date, one line on where it stands), then three questions. A **fund** tracked against a goal.

Your data is stored in one JSON file on your Mac (`~/Library/Application Support/Projects Tracker/data.json`), with a daily backup next to it. Nothing is sent over the internet: the app has no online features. `desktop/app/seed.js` is only sample data for the first launch.

## If a save fails

The sidebar shows "Saved on this Mac" with the time of the last save. If a save fails (a full disk, for example), a red bar stays at the top of the window and the sidebar says **Not saved** until a save works again; the app retries every few seconds, and the bar has **Try again now**. While changes are unsaved, closing the window or quitting is held back with a dialog: **Try saving again**, **Keep the window open**, or **Close without saving**, which loses only the changes since the last save.

## If the app cannot open your data

When `data.json` is empty, damaged, unreadable, from another format version, or missing while backups exist, the app does **not** replace it with sample data. It shows a recovery screen, keeps an exact extra copy of the file (`data.unreadable-<time>.json`), and turns saving off.

The screen lists the copies it found. Next to each one that can be opened there is a **Restore…** button: it asks first, then puts that copy in place of `data.json` and opens the app. The file that was there is kept as `data.before-restore-<time>.json`, and the backup itself is only read. The same list is in **Settings → Restore from a backup…**, for when the app opens fine but you want an earlier version back.

A daily backup (`backups/data-YYYY-MM-DD.json`) holds your data as it was before that day's first change; `data.prev.json` is the version before the last save.

To restore by hand instead (the screen shows these steps under **Or restore a backup by hand**):

1. Click **Show data folder** on that screen, then quit the app with ⌘Q.
2. Move `data.json` (if it is there) to your Desktop. Do not delete it.
3. Open `backups/` and copy the newest backup that can be opened into the data folder.
4. Rename the copy to `data.json` and open the app again.

Sample data is written automatically only on a true first launch: no `data.json` and no backups or other copies. If `data.json` is missing but backups exist, the screen also offers **Start with sample data instead**, which asks first and leaves the backups alone.

## Testing a new version

Follow [`TESTING-ON-MAC.md`](TESTING-ON-MAC.md) before using a new version with your real data.

## Protect your data in Git

This repository is public. After cloning, turn on the pre-commit guard once:

```bash
git config core.hooksPath .githooks
```

It refuses commits that contain the app's data file, backups, `key.bin`, `.env` files, an Anthropic API key, or any change to `desktop/app/seed.js`. The committed seed must stay sample data; never regenerate it from your own data inside this repository. `.gitignore` covers the same files, but it cannot protect a file Git already tracks, such as `seed.js`.

## Run from source

Requires [Node.js](https://nodejs.org) (LTS).

```
cd desktop
npm install
npm start
```

**`npm start` uses the same data folder as the installed app**, so on the Mac that holds your data it opens your real data. To try changes safely, point it at a test folder:

```bash
cd desktop && PROJECTS_TRACKER_TEST_DATA_DIR="$PWD/.test-environment/manual" npm start
```

The sidebar then reads **TEST DATA** in red, and the terminal prints the folder in use. The path must be absolute and inside a folder named `.test-environment`. It must not be inside your real data folder or contain it, including through symlinks. If any of that fails, the app does not start at all, rather than open your real data.

## Tests

```bash
cd desktop && npm test
```

The tests use Node's built-in test runner (no extra packages) and synthetic data only. Each test gets its own folder under `desktop/.test-environment/`, prints it in the output (`# data directory: …`), and is refused if that folder resolves outside `.test-environment` or looks like the real data folder. While a test runs, any file-system write outside its folder throws instead of happening. Electron is replaced by a fake.

## Build the Mac app

```bash
cd desktop && npm run pack:mac
```

This builds arm64 and x64 apps into `desktop/dist/` and leaves out `build/`, `dist/`, the tests, test data and `seed.private.js`. Whatever `desktop/app/seed.js` holds is bundled into the app and readable by anyone who has a copy of it.

The app is not signed with an Apple developer account, so the first time macOS asks you to allow it in System Settings → Privacy & Security → Open Anyway.

## Layout

- `desktop/main.js`: Electron main process (window, which data folder to use, single-instance lock, save gating, morning reminder)
- `desktop/storage.js`: the data folder's files: safe loading at startup, validated durable writes, backups
- `desktop/paths.js`: rules for the test-only data folder
- `desktop/preload.js`: safe bridge between the page and the main process
- `desktop/app/index.html`, `styles.css`, `app.js`: the interface
- `desktop/app/core.js`: logic shared by the page and the main process (data file checks, undo, waiting edits)
- `desktop/app/seed.js`: sample starting data
- `desktop/test/`: `npm test` (Node's built-in runner, isolated data folders)
- `audit/`: the production-readiness review's harnesses and the end-to-end UI check (see `REVIEW.md`)

Files the app may create in the data folder: `data.json`, `data.prev.json` (the version before the last save), `backups/data-YYYY-MM-DD.json` (one per day), `data.unreadable-<time>.json` (an exact copy of a file it could not open), and `reminder.json` (the day the last morning reminder was shown). A `key.bin` left by an earlier version with the assistant is deleted on start.

Built with Electron and plain HTML/CSS/JavaScript, with no runtime dependencies.
