// Trailing stop loss and automatic close of Bitcoin, Gold, Silver, Copper and Crude Oil trades:
// the real Worker code against a real SQLite database, with the texts of real posts.
// Run: node --no-warnings tests/check-global-auto-close.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

console.warn = () => {};
const worker = await import("../cloudflare-worker.js");
const source = readFileSync(new URL("../cloudflare-worker.js", import.meta.url), "utf8");
globalThis.window = {};
globalThis.document = { getElementById: () => null, documentElement: { lang: "en" } };
(0, eval)(readFileSync(new URL("../global-pnl.js", import.meta.url), "utf8"));
const page = window.NBGlobalPnl;

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`CREATE TABLE posts (id INTEGER PRIMARY KEY, slug TEXT, title TEXT, body TEXT, category TEXT, status TEXT DEFAULT 'published', trade_status TEXT, trade_started_on TEXT, trade_closed_on TEXT, parent_post_id INTEGER, created_at TEXT, updated_at TEXT);
CREATE INDEX idx_posts_stock_live ON posts(category,status,trade_status,parent_post_id);
CREATE INDEX idx_posts_parent_status_activity ON posts(parent_post_id, status, updated_at DESC, created_at DESC);`);
const statements = [];
const env = { DB: { prepare(sql) {
  let args = [];
  const st = { bind(...values) { args = values; return st; },
    async all() { statements.push(sql); return { results: sqlite.prepare(sql).all(...args) }; },
    async first() { statements.push(sql); return sqlite.prepare(sql).get(...args) ?? null; },
    async run() { statements.push(sql); return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; } };
  return st;
} } };
let prices = {}, clock = Date.parse("2026-12-31T17:00:00Z"), requests = 0;
globalThis.fetch = async url => {
  requests++;
  url = String(url);
  const asOf = new Date(prices.asOf || clock).toISOString();
  if (url.includes("xaus.com")) return Response.json({ btc_usd: prices.bitcoin, spot_usd_oz: prices.gold, silver_usd_oz: prices.silver, price_as_of: asOf, data_state: { status: prices.state || "fresh" } });
  const value = url.includes("CL%3DF") ? prices.oil : prices.copper;
  return Response.json({ chart: { result: [{ meta: { regularMarketPrice: value, regularMarketTime: Math.floor(Date.parse(asOf) / 1000) } }] } });
};
let id = 1;
const add = (category, body, parent = null, status = "active", at = clock) => { sqlite.prepare("INSERT INTO posts(id,slug,title,body,category,trade_status,parent_post_id,created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, "p" + id, "T", body, category, status, parent, new Date(at).toISOString().slice(0, 19).replace("T", " ")); return id++; };
const row = post => ({ ...sqlite.prepare("SELECT * FROM posts WHERE id=?").get(post) });
const minute = async next => { clock += 60000; prices = next; return await worker.closeGlobalTradesAtLevels(env, clock); };
const thread = root => sqlite.prepare("WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT p.id FROM posts p JOIN t ON p.parent_post_id=t.id) SELECT * FROM posts WHERE id IN (SELECT id FROM t)").all(root).map(item => ({ ...item }));
const shown = (root, category) => { const trade = page.readTrade(thread(root), category), result = page.calculate(trade, null, clock); return [page.pnlText(result), trade.exitKind, trade.auto]; };

// No open trade: one indexed read, no price request.
add("gold", "Fall", null, "educational_chart");
await worker.closeGlobalTradesAtLevels(env, clock);   // adds the new columns
statements.length = 0; requests = 0;
assert.deepEqual(await worker.closeGlobalTradesAtLevels(env, clock), { open: 0, closed: 0 });
assert.equal(statements.length, 1); assert.equal(requests, 0);
const plan = sqlite.prepare("EXPLAIN QUERY PLAN " + statements[0]).all().map(item => item.detail).join();
assert.match(plan, /SEARCH posts USING INDEX idx_posts_stock_live \(category=\? AND status=\? AND trade_status=\? AND parent_post_id=\?\)/);

// BTC-01: a sell trade whose stop loss moved from 53500 to 49850.
const btc = add("bitcoin", "Bitcoin/tether \n\nEntry price: 50946\nTarget : 46800\nStoploss : 53500 \n");
clock += 60000;
const moved = add("bitcoin", "Update #01\n\nTrailing stoploss :  49850 ", btc);
clock += 60000;
const last = add("bitcoin", "Update #02\nTime frame : 15 mins \nTrailing stoploss alert @49850 ", moved);
let trade = page.readTrade(thread(btc), "bitcoin");
assert.deepEqual([trade.stop, trade.trailing, trade.firstStop, trade.movedAt], [49850, true, 53500, Date.parse(row(moved).created_at.replace(" ", "T") + "Z")]);
assert.equal(page.pnlText(page.atStop(trade)), "+$1,096.00 · +2.15%");
await minute({ bitcoin: 49049 });                       // remembers the levels
await minute({ bitcoin: 49049 });                       // safe side seen
statements.length = 0;
await minute({ bitcoin: 49100 });
assert.ok(statements.every(sql => !/^UPDATE/.test(sql)), "a normal minute writes nothing");
await minute({ bitcoin: 49851 });
assert.equal(row(btc).trade_status, "active", "one price past the level is not enough");
await minute({ bitcoin: 49700 });
await minute({ bitcoin: 49860 });
const hitAt = new Date(clock).toISOString().slice(0, 19).replace("T", " ");
assert.equal((await minute({ bitcoin: 49870 })).closed, 1);
for (const post of [btc, moved, last]) assert.equal(row(post).trade_status, "trade_closed", "kept a profit: closed, not lost");
assert.deepEqual([row(btc).trade_closed_at, row(btc).trade_exit_price, row(btc).trade_exit_reason, row(btc).trade_watch], [hitAt, 49850, "trailing_stop", null]);
assert.equal(row(last).trade_closed_on, "2026-12-31");
assert.deepEqual(shown(btc, "bitcoin"), ["+$1,096.00 · +2.15%", "atTrailing", true]);
assert.equal((await minute({ bitcoin: 49870 })).open, 0);

// Every ending of a buy trade, and a market that opens past the level.
const ending = async (category, key, body, update, path) => {
  const root = add(category, body);
  if (update) { clock += 1000; add(category, update, root); }
  for (const price of path) await minute({ [key]: price });
  return root;
};
const oilText = "US OIL \n\nEntry price/current price : 76.88\nTarget : 77.94\nstoploss : 75.8\n";
let root = await ending("crude-oil", "oil", oilText, null, [76.9, 76.9, 77.95, 77.99]);
assert.deepEqual([row(root).trade_status, ...shown(root, "crude-oil")], ["target_hit_closed", "+$1.06 · +1.38%", "atTarget", true]);
root = await ending("crude-oil", "oil", oilText, null, [76.9, 76.9, 75.8, 75.7]);
assert.deepEqual([row(root).trade_status, ...shown(root, "crude-oil")], ["stop_loss", "−$1.08 · −1.40%", "atStop", true]);
root = await ending("crude-oil", "oil", oilText, "Trailing SL moved to 76.5", [76.9, 76.9, 76.45, 76.4]);
assert.deepEqual([row(root).trade_status, row(root).trade_exit_reason, ...shown(root, "crude-oil")], ["stop_loss", "trailing_stop", "−$0.38 · −0.49%", "atTrailing", true]);
root = await ending("gold", "gold", "Entry : 3500\nTarget : 3700\nStop loss : 3450", null, [3510, 3510, 3400, 3405]);
assert.deepEqual([row(root).trade_exit_price, ...shown(root, "gold")], [3400, "−$100.00 · −2.86%", "atExit", true]);
root = await ending("copper", "copper", "Entry : 6.02\nTarget : 6.4\nSL : 5.9", "TSL : 6.1", [6.2, 6.2, 6.1, 6.09]);
assert.deepEqual(shown(root, "copper"), ["+$0.08 · +1.33%", "atTrailing", true]);

// False closes.
const silver = "Entry : 42\nTarget : 46\nStop loss : 40";
const open = async (update, path, text = silver) => { const post = await ending("silver", "silver", text, update, path); const status = row(post).trade_status; sqlite.prepare("DELETE FROM posts WHERE category='silver'").run(); return status === "active"; };
assert.ok(await open("Trailing stop loss : 45", [42.5, 42.5, 42.4, 42.3, 42.5]), "a stop loss already on the wrong side");
assert.ok(await open("Trailing stop loss : 41 or 41.5", [43, 43, 40.9, 39, 38]), "an unclear newest stop loss does not fall back to the old one");
assert.ok(await open("Trailing stop loss : 4150", [43, 43, 41, 41]), "a typing mistake far from the entry");
assert.ok(await open(null, [43, 43, 39, 43, 39, 43]), "single wrong prices");
assert.ok(await open("Target 1 done", [43, 43, 43]), "a target number is not a price");
assert.ok(await open(null, [43, 43, 0.5, 0.5, 900, 900]), "prices of something else");
{
  const post = add("silver", silver);
  await minute({ silver: 43 }); await minute({ silver: 43 });
  const stuck = clock + 60000;
  for (let i = 0; i < 4; i++) await minute({ silver: 39, asOf: stuck });
  assert.equal(row(post).trade_status, "active", "the same old price again is not a second price");
  await minute({ silver: 39, state: "stale" }); await minute({ silver: 39, state: "stale" });
  assert.equal(row(post).trade_status, "active", "stale prices are not used");
  // Mamayya reopens a closed trade: it stays open until the price is safe and then past it again.
  await minute({ silver: 39 });
  assert.equal(row(post).trade_status, "stop_loss");
  const begin = source.indexOf("const CLOSED_TRADE_STATUSES_SQL"), setStatus = (0, eval)("(()=>{" + source.slice(begin, source.indexOf("// Build common post indexes", begin)) + "return setTradeStatusForThread;})()");
  await setStatus(env, post, "active");
  assert.deepEqual([row(post).trade_closed_at, row(post).trade_exit_price, row(post).trade_closed_on], [null, null, null]);
  for (let i = 0; i < 4; i++) await minute({ silver: 39 });
  assert.equal(row(post).trade_status, "active");
  await setStatus(env, post, "early_exit");
  assert.ok(row(post).trade_closed_at, "a close by Admin saves its time too");
  await minute({ silver: 43 }); await minute({ silver: 39 }); await minute({ silver: 39 });
  assert.equal(row(post).trade_status, "early_exit", "a trade closed by Admin is not touched");
}

// The Worker and the page must read the same levels from the same words.
for (const words of ["Trailing stoploss :  43", "Trailing stoploss alert @43 ", "Trailing stop loss: $43", "**Trailing SL** : 43", "TSL - 43", "Trailing stop-loss updated to 43$", "Trail SL 43", "Trailing stop loss moved from 41 to 43", "Stop loss : 43", "SL @ 43", "Trailing stop loss (TSL) : 43"]) {
  const posts = [{ id: 1, body: silver, trade_status: "active", created_at: "2026-12-30 10:00:00" }, { id: 2, parent_post_id: 1, body: "Update\n" + words, trade_status: "active", created_at: "2026-12-31 10:00:00" }];
  const a = worker.readGlobalTradeLevels(posts, "silver"), b = page.readTrade(posts, "silver");
  assert.deepEqual([a.stop, a.trailing, a.target, a.entry, a.side], [43, true, 46, 42, 1], words);
  assert.deepEqual([b.stop, b.trailing, b.target, b.entry, b.side], [43, true, 46, 42, 1], words);
}
assert.match(source, /if \(everyMinuteCron\) \{\s*ctx\.waitUntil\(runCronTask\(env, cron, "Global trades automatic close"/);
console.log("Global Markets trailing stop loss and automatic close checks passed.");
