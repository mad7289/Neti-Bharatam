# NetiBharatam API deployment

This directory's Worker entry point is `cloudflare-worker.js`.

## Git-based deployment

Cloudflare Workers Builds should use:

- Repository: `mad7289/Neti-Bharatam`
- Production branch: `main`
- Build/install command: `npm install`
- Deploy command: `npm run deploy`
- Root directory: repository root

The Wrangler configuration preserves the existing Worker name, D1 binding, Workers AI binding, compatibility date, and dashboard variables. Keep `ADMIN_TOKEN` and `GITHUB_TOKEN` as Cloudflare secrets; never add their values to Git.

## Cron triggers

`wrangler.toml` defines a single every-minute trigger (`* * * * *`). The Worker's `scheduled()` handler decides what runs on each tick (India time):

| Task | When |
| --- | --- |
| Post translation backfill (English → Telugu/Hindi) | every minute; logs only when it did work or failed |
| Global news sync | every 5 minutes |
| PIB news sync, US jobs data, news archive cleanup | every 15 minutes |
| Weekly quiz draft | Sundays 4 PM, retried each quarter hour |
| Stories / Science / Maths publish | 4 PM / 5 PM / 6 PM, retried at minutes 0–8 |
| Education 60-day cleanup, rate-limit cleanup, cron/audit log retention | daily at 00:15 |

Do not add an empty `crons = []` array: that would remove the trigger.

## Screenshot Total P&L extraction\n\n- Indian-market screenshot uploads (Nifty, Sensex and Bank Nifty) are checked with the existing Workers AI binding using `@cf/meta/llama-3.2-11b-vision-instruct`. Only a clearly readable field labelled `Total P&L` is accepted; other P&L fields and individual legs are ignored. If the label/value is missing or unclear, the existing value is left unchanged.\n- Before first use, the account owner must accept Meta's model license once by sending the documented `prompt: \"agree\"` request to the model in Cloudflare Workers AI. The application does not accept the license automatically. See [Cloudflare's Llama Vision setup guide](https://developers.cloudflare.com/workers-ai/guides/tutorials/llama-vision-tutorial/).\n- The Admin Posts panel includes a manual backfill action for existing Active/Running Indian-market trades. It updates only the existing `trade_display_value` field; it does not change post text/status, publish content, or send notifications. Manual entry remains available as a fallback.\n\n## Retention

- News: shown in the feed and deleted after 3 days (`NEWS_FEED_DAYS`, `NEWS_ARCHIVE_DAYS`). Kept short on purpose: D1 free-plan row-read limit. Older article links show a friendly "no longer available" page.

## D1 read budget

The site must stay under the D1 free-plan daily row-read limit. Rules for changes:
- Public reads go through the Worker Cache API; every variant of a feed (`?view=`, `?limit=`) shares one cache entry.
- Schema checks run once per isolate (`once()`), never per request.
- Do not add queries that scan whole tables on public or every-minute paths.
- Cron log: 7 days. Admin change log: 180 days.

## Public site deployment

The static site (Cloudflare Pages) serves every file in the repository root. Never commit drafts, quiz answers or secrets: anything in the repo is public.

## Deployment safety

Do not deploy this branch to the production Worker until the owner has reviewed the Cloudflare Workers Builds settings and approved the production connection. GitHub Pages changes and Worker deployments remain separate.

A documentation-only commit is being used to verify that pushes to `main` trigger the production Worker build. This test does not change Worker source code, bindings, secrets, or Cron schedules.

## Routes

Every endpoint is listed in the `ROUTES` table near the bottom of `cloudflare-worker.js`. Requests for any other path get `404`, and a known path with the wrong method gets `405`, before any cache or D1 work. When you add an endpoint, add a row to `ROUTES`; `npm run test:routes` (also run in CI) fails if a handler is missing from the table.

## Database migrations

Schema lives in `migrations/` (`migrations_dir` in `wrangler.toml`). `0001_baseline.sql` only contains `CREATE ... IF NOT EXISTS` statements, so applying it to the live database is a no-op for existing tables. Apply with `npm run db:migrate` from a machine logged in to Cloudflare. Add future schema changes as `0002_*.sql`, `0003_*.sql`, and so on. The deploy command does not apply migrations automatically.
