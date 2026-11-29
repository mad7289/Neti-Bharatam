-- NetiBharatam free Follow + in-site notifications.
-- Run once in the Cloudflare D1 Console for netibharatam-db.
CREATE TABLE IF NOT EXISTS site_followers (
  browser_id TEXT PRIMARY KEY,
  categories TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_site_followers_updated ON site_followers(updated_at);
