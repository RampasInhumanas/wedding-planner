# Wedding planner: notes for Claude

Rob and Ruth's private wedding planner: an installable web app (PWA). Master plan: the Claude Project "Wedding Planner", doc "Wedding Planner App - Project Brief". Read it first and update it when something ships or a decision is made.

## Working with Rob
- UK English, £, UK dates, Europe/London. He uses dictation, is new to GitHub, and wants short numbered steps.
- Replies: answer first, short and skimmable, keep important details, one question at the end.
- Never ask him to paste passwords or secret keys into chat.
- **Never touch the `weight-app` repo or its Supabase project.** This app is completely separate.
- Versions are modest: 0.1, 0.2… and 1.0 only when Rob says it does everything he wants.

## This repo is PUBLIC
- No data, names, emails, passwords or secret keys in the code or commits. Only the Supabase URL and publishable key (designed to be public).
- Backups must never be committed here: they go to the private Supabase storage bucket `backups`.

## Build and release
- Plain HTML, CSS and JavaScript in `app/` with no build step. Supabase JS is loaded from jsdelivr.
- Push to `main` → `.github/workflows/deploy.yml` publishes `app/` to GitHub Pages: https://rampasinhumanas.github.io/wedding-planner/
- The workflow stamps the version: `0.<minor>.<run number>` (edit the minor in `app/config.js`) and renames the service-worker cache.
- `.github/workflows/keep-awake.yml` pings Supabase on Mon and Thu so the free project doesn't pause.

## Supabase (project `yooubfjwbpihhijggjgm`, London, connector available)
- Tables: `members` (email, name rob/ruth, display_name; who may use the app), `settings` (single row: wedding_date, budget_total), `tasks`, `costs` (suppliers and other costs), `guests`, `ideas`.
- Row-level security on everything: only signed-in users whose email is in `members` (`public.is_member()`).
- Storage: private buckets `ideas` (photos, members only) and `backups` (no client access).
- Realtime is on for settings, tasks, costs, guests and ideas.
- Use `apply_migration` for schema changes and keep `supabase/*.sql` as the record.
- Users are created by Rob in the Supabase dashboard; sign-ups should be off.

## Code map (`app/`)
- `app.js`: everything. State `S`, data loading and realtime, views (`viewHome`, `viewPlan`/`viewTimeline`, `viewMoney`, `viewGuests`/`viewSeating`, `viewIdeas`), bottom-sheet editor driven by `FIELDS` (auto-saves), settings, CSV export.
- `styles.css`: look A (off-white, sage, Cormorant Garamond headings, Inter body).
- `sw.js`: network-first service worker. `manifest.webmanifest` + `icons/`.
- Design reference: Claude Design canvas "Wedding planner mock-ups".
