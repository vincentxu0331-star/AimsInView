# AimsInView

English · [简体中文](README.zh-CN.md)

AimsInView is a local-first personal growth app for planning tasks, keeping quick notes and tracking progress. It runs in your browser and can be installed as a progressive web app (PWA).

**[Try AimsInView online](https://personal-growth-vx.pages.dev/)** · [Report a bug or suggest a feature](https://github.com/vincentxu0331-star/AimsInView/issues)

## What you can do

- **Plan your day.** Add tasks, assign categories, and track their status. Browse past or future dates to log work or plan ahead. The Long-Term Tasks view lists upcoming scheduled tasks.
- **Build routines.** Schedule tasks daily, on selected weekdays or monthly dates, or at fixed day intervals. When editing a repeat, you can also update future occurrences. When deleting one, you can remove that occurrence or the whole series. Deleting a series permanently removes its history, including completed occurrences and tasks created by postponing an occurrence.
- **Capture ideas and keep deadlines in view.** Save quick notes, turn them into tasks, add deadline countdowns, and reuse task templates.
- **Review your progress.** Check completion rates, category totals, and the activity heatmap. Skipped tasks, removed tasks and the original records of postponed tasks are excluded from completion rates.
- **Work offline and back up your data.** After an initial online load and while the app cache is available, the installed app can open offline. Export or restore a JSON backup in Settings. An account configured for sync can also keep records up to date across devices.

## Install the app

Open the [online app](https://personal-growth-vx.pages.dev/) on the device you want to use.

| Device | How to install |
| --- | --- |
| Mac · Safari | On macOS Sonoma 14 or later, choose **File → Add to Dock**. |
| Mac · Chrome | Use the install icon in the address bar or the app installation option in Chrome's menu. |
| iPad or iPhone · Safari | Choose **Share → Add to Home Screen**. If **Open as Web App** appears, turn it on. |

Open the installed app online once. The hosted app and a local development preview use separate browser storage. To move existing records between them, export a JSON backup from the original address and restore it at the destination. Keep backups somewhere you trust, since they contain your records in plain text.

## Run locally

Use Node.js 22.12 or later. From the repository root, run:

```bash
npm ci
npm run build
npm run preview
```

Open [http://localhost:4173](http://localhost:4173/). This preview is local to your computer. For development with live updates, run `npm run dev` and open [http://localhost:5173](http://localhost:5173/). Each port has its own browser storage. Press **Ctrl+C** in the terminal to stop either server.

## Test

```bash
npm test -- tests/*.test.ts
npm run build
npx playwright install webkit
npm run test:e2e
```

The end-to-end suite uses installed Chrome and Playwright WebKit. Stop any existing preview on port 4173 before running the suite so Playwright can start its own server.

## Deploy and configure sync

- **Hosting.** Run `npm run build` and publish the generated `dist/` directory to an HTTPS static host such as Cloudflare Pages. Keep the production address stable so existing users can continue to access their browser data there.
- **Optional Supabase sync.** Apply the base migrations in [`supabase/migrations/`](supabase/migrations/), configure a sign-in account, and set the project URL and publishable key using [`.env.example`](.env.example) before building. Keep administrative credentials out of the frontend. On each device, open **Settings → Cross-device sync** and review the sync preview before enabling it.
- **Incremental sync.** The third Supabase migration adds the incremental protocol. See the [incremental sync guide (中文)](docs/incremental-sync.md) for per-account activation and rollback.

For the detailed usage guide, backup behaviour, and isolated sync test setup, see the [detailed user guide (中文)](docs/user-guide.zh-CN.md).
