# Obol

Offline-first spending tracker. React, TypeScript, Vite, Tailwind, Dexie, Supabase, Recharts. Installs to the Home Screen as a PWA.

<p><img src="docs/screenshots/home.png" width="24%" alt="Home screen with weekly and total budgets"> <img src="docs/screenshots/add.png" width="24%" alt="Adding an expense"> <img src="docs/screenshots/activity.png" width="24%" alt="Activity list"> <img src="docs/screenshots/charts.png" width="24%" alt="Weekly spending chart"></p>

Screenshots use made-up data.

**First-time setup: [docs/SETUP.md](docs/SETUP.md)**

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Local dev server |
| `npm run build` | Type-check and build (includes the service worker) |
| `npm test` | Money, week, spending-rule and sync tests |
| `npm run test:e2e` | Browser tests, including offline (first time: `npx playwright install chromium`) |

No Supabase account is needed for tests. They run `supabase/migrations/0001_init.sql` in a local Postgres (PGlite).

## How it works

- `src/lib`: money (integer cents only), dates (Monday weeks, plain calendar dates), spending rules, CSV
- `src/db`: local database. Every write saves the row and a queue entry in one transaction
- `src/sync/engine.ts`: push, then pull. `manager.ts` decides when to run it
- `supabase/migrations`: tables, row-level security, and the `push_changes` / `pull_changes` functions

**Sync rules**

- Each edit has its own ID, recorded by the server when applied, so a retry is recognized and not applied twice.
- Last write wins, by the time a change *reaches the server*. An offline edit that syncs late beats an earlier one from another device.
- A pull never overwrites a row with unsynced edits.
- Rejected changes stay queued with the reason shown in Settings, and don't block others.
- Deletes are soft. The local copy is erased only on sign-out with nothing pending.

**Spending rules**

- Total budget: every expense, any date. Refunds subtract.
- Weekly budget: excludes anything tagged to a trip and any category not marked "Everyday".
- ATM withdrawals and cash count corrections are transfers, never spending.
- Rate changes affect new entries only.

## Changing the database later

Add a new numbered file in `supabase/migrations` and run it in the Supabase SQL editor; don't edit one you've already run. For local tables, add `this.version(2)` in `src/db/db.ts` and leave version 1 in place.
