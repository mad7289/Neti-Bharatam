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

The `triggers` configuration is intentionally omitted for now. Cloudflare documents that when `triggers` / `crons` is undefined, a Wrangler deployment leaves currently deployed Cron Triggers in place. This is deliberate while the existing three schedules are being verified. Do not add an empty `crons = []` array.

After the story and quiz schedules have been verified and their exact expressions reconciled with the Worker `scheduled()` handler, manage them from this repository in a separate reviewed change.

## Deployment safety

Do not deploy this branch to the production Worker until the owner has reviewed the Cloudflare Workers Builds settings and approved the production connection. GitHub Pages changes and Worker deployments remain separate.

A documentation-only commit is being used to verify that pushes to `main` trigger the production Worker build. This test does not change Worker source code, bindings, secrets, or Cron schedules.
