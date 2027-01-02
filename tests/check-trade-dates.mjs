// Verifies that every closed trade saves and shows its opened and closed dates.
// Run: node --no-warnings tests/check-trade-dates.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const worker = read("cloudflare-worker.js");
const start = worker.indexOf("const CLOSED_TRADE_STATUSES_SQL");
const setStatus = runInNewContext("(()=>{" + worker.slice(start, worker.indexOf("// Build common post indexes", start)) + "return setTradeStatusForThread;})()");

const db = new DatabaseSync(":memory:");
db.exec("CREATE TABLE posts(id INTEGER PRIMARY KEY,parent_post_id INTEGER,status TEXT,trade_status TEXT,trade_started_on TEXT,trade_closed_on TEXT,created_at TEXT,trade_closed_at TEXT,trade_exit_price REAL,trade_exit_reason TEXT,trade_watch TEXT)");
const env = { DB: { prepare: sql => ({ bind: (...args) => ({ run: async () => db.prepare(sql).run(...args) }) }) } };
const add = (id, parent, tradeStatus, created, started = null, closed = null) => db.prepare("INSERT INTO posts(id,parent_post_id,status,trade_status,trade_started_on,trade_closed_on,created_at) VALUES(?,?,'published',?,?,?,?)").run(id, parent, tradeStatus, started, closed, created);
const dates = id => { const row = db.prepare("SELECT trade_started_on s,trade_closed_on c FROM posts WHERE id=?").get(id); return [row.s, row.c]; };
const today = db.prepare("SELECT date('now','+5 hours','+30 minutes') d").get().d;
const now = db.prepare("SELECT datetime('now') d").get().d;

let id = 100;
for (const status of ["target_hit_closed", "trade_closed", "completed", "stop_loss", "early_exit"]) {
  const root = id++, older = id++, latest = id++;
  add(root, null, "active", "2026-12-01 20:00:00", "2026-12-02");
  add(older, root, "active", "2026-12-05 05:00:00");
  add(latest, older, status, now); // a new update is inserted with the closing status first
  await setStatus(env, older, status);
  for (const post of [root, older, latest]) assert.deepEqual(dates(post), ["2026-12-02", today], status);
}

add(1, null, "trade_closed", "2026-12-02 07:00:00", "2026-12-02");
add(2, 1, "trade_closed", "2020-12-30 04:12:55");
add(3, 1, "trade_closed", now);
await setStatus(env, 1, "trade_closed");
assert.deepEqual(dates(1), ["2026-12-02", "2020-12-30"], "a trade closed earlier must not get today's date");

add(4, null, "trade_closed", "2026-12-02 07:00:00", "2026-12-02", "2026-12-10");
await setStatus(env, 4, "target_hit_closed");
assert.deepEqual(dates(4), ["2026-12-02", "2026-12-10"], "correcting the status keeps the closed date");
await setStatus(env, 4, "active");
assert.deepEqual(dates(4), ["2026-12-02", null], "a reopened trade has no closed date");
await setStatus(env, 4, "stop_loss");
assert.deepEqual(dates(4), ["2026-12-02", today]);
await setStatus(env, 4, null);
assert.deepEqual(dates(4), ["2026-12-02", today], "clearing the status changes no dates");

const element = () => ({ dataset: {}, style: {}, children: [], append(child) { this.children.push(child); } });
const page = { window: {}, document: { documentElement: { lang: "en" }, createElement: element, addEventListener() {} } };
runInNewContext(read("config.js"), page);
const show = (post, thread) => page.window.NBTradeDates(post, thread)?.children.map(line => line.textContent) ?? null;
const root = { id: 17, trade_status: "trade_closed", trade_started_on: "2026-12-02", created_at: "2026-12-02 07:06:36" };
const update = { id: 7000, parent_post_id: 17, trade_status: "trade_closed", created_at: "2026-12-30 04:12:55" };
assert.deepEqual(show(update, [update, root]), ["Trade Opened / Started on: 2 Dec 2026", "Trade closed on: 30 Dec 2026"]);
assert.deepEqual(show({ ...root, trade_started_on: null }, [{ ...root, trade_started_on: null }]), ["Trade Opened / Started on: 2 Dec 2026"], "no guess without an update");
assert.equal(show({ ...update, trade_status: "active" }, [update, root]), null);
assert.equal(show({ ...update, trade_status: "educational_chart" }, [update, root]), null);
const oil = { trade_status: "target_hit_closed", trade_started_on: "2026-12-15", trade_closed_on: "2026-12-17", created_at: "2026-12-17 03:44:18" };
assert.deepEqual(show(oil, [oil]), ["Trade Opened / Started on: 15 Dec 2026", "Target Hit and Trade closed on: 17 Dec 2026"]);

for (const file of ["nifty.html", "posts.js"]) assert.match(read(file), /window\.NBTradeDates\(post,datesThread\)/, file + " must show the trade dates");
console.log("Trade dates: every closed trade saves and shows its opened and closed dates.");
