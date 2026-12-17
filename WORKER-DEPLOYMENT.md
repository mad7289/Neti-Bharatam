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

## Retention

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


## Web Push notifications

The public site uses the root `sw.js` service worker and the Worker stores each browser's push subscription in D1. Published posts and published-post edits fan out notifications only to subscriptions whose saved follow categories include the post category. Push delivery is deduplicated per endpoint and post event; expired endpoints (HTTP 404/410) are removed.

Before enabling production Web Push, configure a VAPID P-256 key pair on the **Worker** (not Pages). Generate a key pair in a trusted local Node.js terminal:

```sh
node -e "const c=require('crypto').createECDH('prime256v1');c.generateKeys();console.log('VAPID_PUBLIC_KEY='+c.getPublicKey().toString('base64url'));console.log('VAPID_PRIVATE_KEY='+c.getPrivateKey().toString('base64url'))"
```

Keep the private key secret. Add these Worker secrets with Wrangler (paste the generated values when prompted):

```sh
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_SUBJECT
```

Set `VAPID_SUBJECT` to a valid contact URI such as `mailto:admin@neti-bharatam.pages.dev`. Configure the same public/private pair on the production Worker and any preview Worker used for end-to-end tests. Never commit key values to Git or expose the private key in Pages assets. After setting secrets, deploy the Worker and test from an HTTPS browser: save follow preferences, enable browser alerts, then publish a test post in a followed category. Web Push availability depends on browser/device support and notification permission; iOS requires an installed web app (Add to Home Screen) for Web Push.

## Routes

Every endpoint is listed in the `ROUTES` table near the bottom of `cloudflare-worker.js`. Requests for any other path get `404`, and a known path with the wrong method gets `405`, before any cache or D1 work. When you add an endpoint, add a row to `ROUTES`; `npm run test:routes` (also run in CI) fails if a handler is missing from the table.

## Database migrations

Schema lives in `migrations/` (`migrations_dir` in `wrangler.toml`). `0001_baseline.sql` only contains `CREATE ... IF NOT EXISTS` statements, so applying it to the live database is a no-op for existing tables. Apply with `npm run db:migrate` from a machine logged in to Cloudflare. Add future schema changes as `0002_*.sql`, `0003_*.sql`, and so on. The deploy command does not apply migrations automatically.
