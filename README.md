# AimsInView · Personal Growth

English · [简体中文](README.zh-CN.md)

AimsInView is a local-first progressive web app (PWA) for personal growth. It has a dashboard, a daily task view with a date picker, a long-term task view, and settings. On first launch, seven optional growth categories are available and the task template list is empty.

## Try it online

**[Open AimsInView](https://personal-growth-vx.pages.dev/)**

Open the app in a browser on your Mac, iPad, or iPhone. Tasks and notes are stored in the current browser by default. Follow the steps below to add the app to your Dock or Home Screen.

To report a bug or suggest a feature, open an issue. [GitHub Issues](https://github.com/vincentxu0331-star/AimsInView/issues)

## Install on Mac, iPad, or iPhone

| Device | Installation |
| --- | --- |
| Mac · Safari | Open the hosted app. On macOS Sonoma 14 or later, choose **File → Add to Dock** and confirm. |
| Mac · Chrome | Open the hosted app. Use the install icon in the address bar or choose **Install page as app** in Chrome's menu. |
| iPad · Safari | Open the hosted HTTPS address and choose **Share → Add to Home Screen**. Enable **Open as Web App** if shown. Wide layouts use a sidebar, and narrow layouts use bottom navigation. |
| iPhone · Safari | Open the same HTTPS address and choose **Share → Add to Home Screen**. Enable **Open as Web App** if shown. |

Installation references. [Mac Safari](https://support.apple.com/en-ca/104996) · [Mac Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DDesktop&hl=en-global) · [iPad Safari](https://support.apple.com/en-gb/guide/ipad/ipad8f1f7a29/27/ipados/27) · [iPhone Safari](https://support.apple.com/en-ie/guide/iphone/iphea86e5236/27/ios/27)

After installation, open the app online once in the browser or installed app you plan to use. Before adding real records, create a temporary task, reload, and check that it persists. A standalone Safari web app can have separate storage. Use a JSON backup to transfer records from the browser if needed. [Safari web app storage](https://support.apple.com/en-gb/104996) · [Service worker security requirements](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)

## Daily use

1. Open **Today** and select **Add task**. Only the task name is required. New tasks are uncategorised by default. Choose a category and scheduled date to plan ahead or record earlier work.
2. Open **Advanced settings** to add a description, notes, priority, estimated or actual minutes, a deadline, or a repeat rule. Filter Today by all, completed, or incomplete tasks.
3. Check off a task to update progress, the completed count, and category statistics. Select it again to undo. On desktop, drag tasks between categories in the grouped view. On mobile, tablet, or with a keyboard, use the task menu to move a task to a category. The menu also supports marking a task in progress, skipping, postponing, and removing it.
4. Pick a past or future date to view, record, or edit tasks. The date you are viewing is selected by default for new tasks. **Long-Term Tasks** lists generated tasks scheduled for today and later. Select a date to open that day's view, or follow a postponement link to the new date. Ungenerated repeats appear when their scheduled date arrives and the app is opened.
5. Add categories from Today and edit, reorder, or delete them in Settings. Deleting a category moves current tasks and repeat rules to **Uncategorised**. Historical records retain their original category. Under **Settings → Task templates**, add, use, edit, delete, or clear templates. Tasks created from templates are retained.

Each column of the dashboard heatmap represents a week. Wide layouts show the most recent 26 weeks, and narrow phone layouts show 13. Select a cell or use the arrow keys to inspect its date and completion rate. Days with no eligible tasks have a different colour from days at 0%. Statistics use the scheduled date and eligible tasks.

The completion rate is completed tasks divided by eligible tasks. Not-started and in-progress tasks count towards the denominator. Skipped and removed records, and the original records of postponed tasks, keep their statuses and are excluded. A dash indicates that no rate can be calculated. The weekly average uses the daily rates for days with eligible tasks. A streak counts consecutive dates with at least one completed task and starts from yesterday if today has no completions. Streaks based on a habit's planned days are planned for a later release.

Repeats can run daily, on selected weekdays, on a day of each month, or at fixed day intervals, with an optional end date. If the chosen date does not exist in a given month, that occurrence is skipped. The app generates repeats on opening and detecting the current date. You can reopen it throughout the day. If you leave it closed all day, missing occurrences are not backfilled automatically. To log one, go back to its date in Today and add it manually. Postponing preserves the original schedule record and creates a separate one-off task. If the series also has a regular occurrence on the destination date, both are shown.

When editing a repeat, you can also update future occurrences. When deleting, choose **Delete this day** or **Delete all**. Deleting the entire series stops future repeats and permanently removes its records, including completed occurrences and one-off tasks created by postponing an occurrence.

## Data storage, backups, and migration

The browser uses Dexie to store task definitions, occurrence snapshots, categories, templates, day records, postponements, and preferences in separate IndexedDB tables. A unique task ID and date index prevents duplicates. Critical writes run in a single transaction. Timestamps use ISO UTC and task dates follow the time zone in Settings, which defaults to `Europe/London`. Changing a series rule or archiving a series keeps existing occurrence snapshots.

- **Back up.** Open **Settings → Data and backups → Export JSON backup** and keep the downloaded file somewhere you trust. It contains records and settings in plain-text JSON.
- **Restore.** First back up existing records in the destination browser, then select **Restore from JSON**. The app reads the file in batches, validates its version, format, and references, and shows counts for tasks, quick notes, and countdowns. On confirmation, it replaces the records and settings covered by the backup in one transaction. Cancelling or a failed restore preserves existing data. Large restores require sufficient local browser storage.
- **Move to a different device or address.** Export from the original app address, transfer the file using a trusted method such as AirDrop, and restore at the destination. Without sync, each device stores and updates its own data.
- **Clear data.** Enter `CLEAR` in the confirmation dialog. Clearing recreates the default categories and preferences and leaves the template list empty.

The app saves personal records in browser storage. The cache primarily holds application files, while backups are used to restore records. Clearing site data, browser storage eviction, some uninstall methods, and private browsing can affect how long data persists. [Browser storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

## Local development on Mac

Use Node.js 22.12 or later. Open a terminal in the root of your downloaded or cloned repository and run:

```bash
npm ci
npm run build
npm run preview
```

Open [http://localhost:4173](http://localhost:4173/) in Chrome or Safari. To restart the preview, run `npm run preview` from the same directory. Rebuild after changing the source. Press **Ctrl+C** to stop the server. After the production build loads successfully for the first time, the service worker caches the app files for offline startup while the cache remains available.

For live development, run `npm run dev` and open [http://localhost:5173](http://localhost:5173/). Ports 5173 and 4173 are different origins with separate storage. Use the same address, port, and browser profile when working with real records.

The localhost addresses are for previewing on the device running the server. The hosted HTTPS site has its own browser storage. To update the hosted site after pushing source code to GitHub, publish a new build separately.

## Free hosting

The local preview is enough if you only use the app on your Mac. To access it from an iPad or iPhone, you can deploy to Cloudflare Pages using its free static hosting plan. With access to the destination account, run `npm run build`, select **Direct Upload** in Cloudflare Pages, and upload the **`dist/`** folder so its contents are served from the site root. Open the resulting `pages.dev` HTTPS address on the target device to check installation and offline startup. The address serves public application files. Personal records remain in browser storage by default. Keep backups in trusted storage. For future updates, upload the new build to the same production domain. [Direct Upload documentation](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Plan limits](https://developers.cloudflare.com/pages/platform/limits/)

## Repository layout

```text
src/
  App.tsx              App navigation, date refresh, and task status
  components/          Task editor, lists, progress indicators, and dialogs
  pages/               Dashboard, Today, Long-Term Tasks, and Settings
  database/            IndexedDB schema, transactions, validation, and backups
  utils/               Calendar and statistics helpers
  i18n.ts              Shared English and Chinese text
  styles.css           Responsive layout, themes, and interaction styles
public/                PWA and Apple Home Screen icons
tests/                 Vitest and Playwright tests
vite.config.ts         Production build and service worker precache configuration
playwright.config.ts   Chrome and WebKit test configuration
dist/                  Generated production build
```

Dexie versions are defined in `src/database/db.ts`. Backup format and validation live in `src/database/schema.ts` and `src/database/backup.ts`. When changing the data model, increment the Dexie version and add migrations as needed, keeping older backups restorable. IndexedDB version 2 added sync state tables. Version 3 added a category index for task occurrences and removed unmodified preset templates. Older JSON backups can still be restored, and created tasks, custom templates, and edited presets are retained.

## Tests

```bash
npm ci
npm test -- tests/*.test.ts
npm run build
npx playwright install webkit
npm run test:e2e
```

End-to-end tests use locally installed Chrome and Playwright WebKit and start the production preview automatically. Stop any preview already running on port 4173. Tests cover persistence, reloads and reopening, completion rates, midnight rollover, repeat generation, archiving, postponing, backup validation and restoration, dark mode, responsive layouts, and offline saving. WebKit tests use the browser engine, and iPad and iPhone viewports are simulated. Home Screen installation, OS storage eviction, VoiceOver, and audio cues still need testing on physical devices.

## Roadmap

| Phase | Scope |
| --- | --- |
| Phase 1 · Implemented | Dashboard, completion heatmap, daily tasks, date browsing and backdated entry, repeat rules, categories, templates, themes, English and Chinese, IndexedDB, PWA, and JSON backup and restore. |
| Phase 2 | Habits, long-term goals and milestones, full month/week/day calendar views, daily/weekly/monthly reviews, and timestamp-based focus timing. |
| Phase 3 | Long-term trends, expanded heatmaps, time analysis, and CSV export. |
| Phase 4 · Optional cloud sync | Single-account multi-device sync, migration previews, and conflict handling are implemented. Automatic remote backups are planned for later. |
| Phase 5 · Opt-in | Optional AI-assisted analysis of real records. |

## Enable multi-device sync for one account

1. Use a project in your own Supabase account. If you select West Europe (London), the primary database and authentication service are based in London. For a new project, apply `202612060001_personal_sync.sql` followed by `202612060002_content_sync.sql`. For an existing project, apply any outstanding migrations. To use the incremental protocol, also apply `202612060003_incremental_sync.sql` and follow the per-account activation guide. [Incremental sync guide (中文)](docs/incremental-sync.md) · [Supabase regions](https://supabase.com/docs/guides/platform/regions)
2. In Authentication, set up an email and password account for yourself and disable public sign-ups. The app provides sign-in for existing accounts. Configure it with the project URL and an `sb_publishable_` key. Keep the database password and service credentials on the administrative side. [Authentication settings](https://supabase.com/docs/guides/auth/general-configuration)
3. Set the two build variables in [`.env.example`](.env.example), run `npm run build`, and publish `dist/` to the target Cloudflare Pages project. Without this configuration, the app runs locally.
4. Export a backup from the original app address on each Mac, iPhone, and iPad. Open the same hosted address on each device, go to **Settings → Cross-device sync**, and sign in with the same account. Select **Preview sync** on each device, check the record counts and conflicts, then enable sync. You can restore data from a previous local address in an empty browser profile with sync disabled before previewing sync there.
5. With sync enabled, the app checks roughly every 20 seconds in the foreground and also checks when you return to the app or reconnect. Tasks, occurrence history, postponements, categories, templates, quick notes and their task links, countdowns, and preferences are stored on the device and in the Supabase account. Sign-in sessions, caches, and temporary page state stay on each device.
6. When upgrading from older sync, open **Settings → Cross-device sync** and review the preview to confirm that existing quick notes and countdowns can be uploaded before automatic sync resumes. The first device to finish sets the account preferences. Additional devices adopt those preferences. Changes to different preference fields can merge automatically. Changes to the same field or record are resolved in the preview.

Older clients can still write legacy content on the original sync protocol. The server checks the same revision number and preserves newer fields omitted by older clients. Restoring an older JSON backup that lacks quick notes or countdowns preserves existing local items of those types. A JSON restore clears the sync binding. To re-enable sync, preview and confirm again.

Cloudflare Pages serves the app, and Supabase stores account and sync records. Inactive free Supabase projects may pause, while devices can retain their local data. Keep the JSON backups you exported before first enabling sync. [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)

## Quick notes and settings

Notes typed at the top of the dashboard are saved automatically in the current browser and appear below. Select the new-note button to start another. Notes appear newest first, and you can scroll within the list to see older ones. Open Today to read a long note in full. Use the bin icon to delete a note, and undo the most recent deletion before leaving or reloading the dashboard. Tasks already created from the note and their completion history are retained.

In Today, converting a note to a task creates an uncategorised task using the first line. Use the pencil icon on the dashboard to edit the original note. Notes that have not been converted do not count towards completion rates. With updated account sync enabled, the note, the task, and their link sync across devices.

JSON exports include local notes. Restoring a newer backup uses its notes, while restoring a backup made before the feature preserves existing notes. The six Settings sections can each be expanded or collapsed using their title or arrow.

## Deadline countdowns

Add or edit an event on the dashboard. The start time defaults to when you opened the form and can be changed. Enter dates and times in the configured time zone. Once saved, the countdown uses absolute time. Events that have yet to start still show time remaining, with zero elapsed progress. Upcoming deadlines are sorted by due time. The first three appear by default, and the rest and expired events can be expanded separately.

The indicator is green above 60% remaining, yellow above 50% through 60%, and red at 50% or below. During a daylight-saving transition, skipped local times cannot be saved. If a local time occurs twice, the first occurrence is used.

Countdowns are stored locally and included in JSON backups. With updated account sync enabled, additions, edits, and deletions sync across devices. Restoring an older backup without countdowns preserves existing local countdowns. Deleting a countdown requires confirmation and cannot be undone.

## Isolated sync preview on Mac

Run the following in the repository root. This preview uses a local in-memory PostgreSQL instance and a dedicated test account. Its browser storage is separate from the hosted app and the standard local preview. Use test data only.

```bash
VITE_SUPABASE_URL=http://127.0.0.1:4180 VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock_preview npm run build -- --outDir test-results/sync-preview-dist
node tests/sync-preview.mjs
```

Open the [isolated sync preview](http://127.0.0.1:4180/) and sign in with `preview@example.test` and `Preview-demo-only`. Use a regular window and a private window to simulate two devices. Each window keeps its own browser data, and restarting the mock server resets its in-memory records. To test first-time connection again, start with a new browser profile or private session.

Select the sync indicator in the header to open **Settings → Cross-device sync**. Preview and confirm the first sync. Once enabled, select **Sync now** to send local changes and receive account changes. Offline edits remain on the device and sync after reconnection. When a conflict appears, use the preview to select the version to keep.

With the server running, open a second terminal and run `node tests/device-sync-preview.mjs` to test three browser sessions and offline sync, or run `PLAYWRIGHT_SYNC_PREVIEW=1 npm run test:e2e -- --workers=1` for regression tests. Start the three-session test with an empty mock server.

For local setup, per-account activation, and rollback of incremental sync, see the [incremental sync guide (中文)](docs/incremental-sync.md).
