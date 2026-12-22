# Testing this version on the Mac

This version has never run as a Mac app. Test it in this order, and stop at the first step that does not behave as described. Parts 1 to 3 never touch your real data; only part 4 does, after a full backup.

All commands run in Terminal, from the repository's `desktop/` folder unless a step says otherwise.

## 1. Get the new version

```bash
git status
```

If it lists changed files (for example `desktop/app/seed.js`), stop here and ask before going on: pulling could mix those changes with the new version.

```bash
git fetch origin && git checkout main && git pull --ff-only
```

```bash
git config core.hooksPath .githooks
```

```bash
cd desktop && npm install
```

## 2. An empty test folder

```bash
PROJECTS_TRACKER_TEST_DATA_DIR="$PWD/.test-environment/manual" npm start
```

The app uses only `desktop/.test-environment/manual`. It refuses to start if the folder is not inside a folder named `.test-environment`, or if it is inside your real data folder.

Check, one by one:

1. The sidebar shows **TEST DATA** in red, and the Terminal prints `TEST MODE: data folder is …/.test-environment/manual`.
2. Every screen opens: Today, Week, Projects, Contacts, Weekly review, Fund, Settings. There is no Assistant screen.
3. **Save on close:** type a few words in a task note and close the window at once with the red button at its top left (the app keeps running). Click the app in the Dock to open the window again: the words are there.
4. **One copy only:** with the app open, run the same `npm start` command in a second Terminal tab. The second copy quits and the first window comes forward.
5. **Dropped file:** drag any file from Finder onto the window. The app stays and shows "Files can't be added to Projects Tracker."
6. **Morning reminder:** Settings → Morning reminder → **Send a test reminder now**. A Mac notification appears (macOS may first ask to allow notifications). Clicking it opens the app on Today.
   Do not turn on "Open Projects Tracker when I log in" here: from `npm start` it would add the development copy of Electron to your login items. Test it in part 4.
7. **A failing save:** in a second Terminal tab, from `desktop/`, make the test folder read-only:

   ```bash
   chmod a-w .test-environment/manual
   ```

   Change something in the app. A red "Your latest changes are not saved" bar appears, and the sidebar says **Not saved**. Try to close the window: it stays open and asks what to do. Choose **Keep the window open**, then make the folder writable again:

   ```bash
   chmod u+w .test-environment/manual
   ```

   Within about 10 seconds the bar disappears and the sidebar shows "Saved on this Mac" with the time.

Quit with ⌘Q.

## 3. A copy of your real data

Quit the installed Projects Tracker with ⌘Q first, so the copy is complete. Then:

```bash
cp -R "$HOME/Library/Application Support/Projects Tracker" "$PWD/.test-environment/my-copy"
```

```bash
PROJECTS_TRACKER_TEST_DATA_DIR="$PWD/.test-environment/my-copy" npm start
```

Your real folder is only read by `cp`; the app works on the copy. `.test-environment/` is ignored by Git and blocked by the pre-commit hook, so the copy can never be committed.

Check:

1. The app opens (not the recovery screen) and the sidebar shows **TEST DATA**.
2. Your projects, tasks, contacts, weekly reviews and the fund total are all there, as in the old version.
3. **Restore:** Settings → **Restore from a backup…** lists your daily backups. Restore one: the app reloads with that day's data, and the test folder now has a `data.before-restore-….json` file.
4. **Recovery screen:** quit, then make a damaged test folder that has your backups:

   ```bash
   mkdir -p .test-environment/broken && cp -R .test-environment/my-copy/backups .test-environment/broken/ && printf '{broken' > .test-environment/broken/data.json
   ```

   ```bash
   PROJECTS_TRACKER_TEST_DATA_DIR="$PWD/.test-environment/broken" npm start
   ```

   The recovery screen appears instead of sample data. **Restore…** next to a backup, then **Restore this copy**, opens the app with that backup.

If anything is missing or wrong in this part, stop and report it before part 4.

## 4. Your real data

1. Quit the installed app with ⌘Q.
2. Back up the whole data folder to a place that is not synced to iCloud, and if you can, also to an external drive:

   ```bash
   cp -R "$HOME/Library/Application Support/Projects Tracker" "$HOME/Projects Tracker backup $(date +%F)"
   ```

   (Your Desktop and Documents folders may be synced to iCloud; your home folder itself is not.)
3. Build the app:

   ```bash
   npm run pack:mac
   ```

   The app is in `desktop/dist/Projects Tracker-darwin-arm64/` on Apple silicon Macs, or `desktop/dist/Projects Tracker-darwin-x64/` on Intel Macs. Test folders are not packed into it.
4. Replace the old app: drag the new `Projects Tracker.app` into Applications, choosing Replace.
5. Open it. The app is not signed with an Apple developer account, so macOS blocks the first launch: Control-click the app → Open, or, if that is not offered, System Settings → Privacy & Security → **Open Anyway**.
6. Check:
   - The sidebar says "Projects Tracker · Saved on this Mac" (not TEST DATA), and all your data is there.
   - After your first change, the time appears next to "Saved on this Mac".
   - Settings → Morning reminder: turn it on, set the time, and, if you want it, "Open Projects Tracker when I log in".

If the recovery screen appears instead of your data, do not press anything yet. Note what the screen says and report it; your file has not been changed.

## When you are done

`desktop/.test-environment/` only holds test copies. You can move it to the Trash from Finder. Keep the backup from part 4 until you have used the new version for a while.
