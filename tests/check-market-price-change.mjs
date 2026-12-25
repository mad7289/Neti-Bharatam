// Verifies the % change beside Bitcoin, Gold Spot, US 10-Year and WTI Crude on
// the homepage: correct figures, no wrong figure when a source fails, prices
// never affected, and no extra D1 reads. Runs the real Worker, providers mocked.
// Run: node --no-warnings tests/check-market-price-change.mjs
import assert from "node:assert/strict";

const errors = console.error;
console.error = () => {};
const store = new Map();
globalThis.caches = { default: {
  match: async request => store.get(request.url)?.clone(),
  put: async (request, response) => { store.set(request.url, response); },
  delete: async request => store.delete(request.url)
} };
const worker = (await import(new URL("../cloudflare-worker.js", import.meta.url))).default;

let reads = 0;
const statement = {
  bind() { return statement; },
  run: async () => ({ meta: { changes: 0 } }),
  first: async () => { reads++; return { enabled: 1 }; },
  all: async () => { reads++; return { results: [] }; }
};
const env = { DB: { prepare: () => statement }, ADMIN_TOKEN: "test-secret" };

// Real gold closes from the provider, 21-25 Dec 2026 (25 Dec: market shut).
const history = [
  { d: "2026-12-18", c: 3657.53, h: 3711.96, l: 3630.39 },
  { d: "2026-12-21", c: 3619.04, h: 3686.63, l: 3612.92 },
  { d: "2026-12-22", c: 3599.39, h: 3628.02, l: 3570.33 },
  { d: "2026-12-23", c: 3624.84, h: 3624.84, l: 3573.55 },
  { d: "2026-12-24", c: 3636.99, h: 3652.81, l: 3608.57 },
  { d: "2026-12-25", c: 3636.99, h: 3636.99, l: 3636.99 }
];
// Real Yahoo daily bars, 18-24 Dec 2026. After the session Yahoo's own
// chartPreviousClose equals the latest price, so it must not be used.
const yahoo = (price, gmtoffset, bars, latest = bars.at(-1)?.[0] ?? "2026-12-24T18:44:59Z") => ({ chart: { result: [{
  meta: { regularMarketPrice: price, chartPreviousClose: price, regularMarketTime: Date.parse(latest) / 1000, gmtoffset },
  timestamp: bars.map(([time]) => Date.parse(time) / 1000),
  indicators: { quote: [{ close: bars.map(([, close]) => close) }] }
}] } });
const oilBars = [["2026-12-21T05:00:00Z", 81.94], ["2026-12-22T05:00:00Z", 84.34], ["2026-12-23T05:00:00Z", 81.29]];
const yieldBars = [["2026-12-22T13:20:00Z", 5.011], ["2026-12-23T13:20:00Z", 5.028], ["2026-12-24T15:30:00Z", 5.028]];
const oil = (price, ...more) => yahoo(price, -18000, [...oilBars, ...more]);
const spot = (gold = 3636.99, asOf = "2026-12-25T07:30:00.000Z") => ({ xau: { price: 429.43 }, spot_usd_oz: gold, btc_usd: 49515, price_as_of: asOf, data_state: { status: "fresh" } });
const normal = {
  "/api/v1/spot": spot(),
  "/api/v1/history": { points: history },
  "BTC-USD/stats": { open: "47140.60", last: "48356.86" },
  "%5ETNX": yahoo(5.028, -21600, yieldBars),
  "CL%3DF": oil(80.93, ["2026-12-24T14:30:00Z", 80.93])
};
async function feed(changes = {}) {
  const sources = { ...normal, ...changes };
  globalThis.fetch = async input => {
    const url = String(input?.url || input);
    const key = Object.keys(sources).sort((a, b) => b.length - a.length).find(part => url.includes(part));
    const body = key && sources[key];
    if (body === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (!body) return new Response("", { status: 503 });
    return new Response(typeof body === "string" ? body : JSON.stringify(body));
  };
  store.clear();
  const response = await worker.fetch(new Request("https://api.test/live-feed"), env, { waitUntil() {} });
  assert.equal(response.status, 200);
  return (await response.json()).prices;
}

let prices = await feed();
assert.equal(prices.bitcoin_change_24h_pct, 2.58);
assert.equal(prices.us_10y_yield_change_pct, 0, "24 Dec closed level with 23 Dec");
assert.equal(prices.crude_oil_change_pct, -0.44, "24 Dec against 23 Dec close");
assert.equal(prices.gold_change_pct, 0.34, "holiday: last session's move (24 Dec over 23 Dec), not 0%");

// Gold across the trading week.
const gold = async (value, asOf, points = history, updated_at) => (await feed({ "/api/v1/spot": spot(value, asOf), "/api/v1/history": { points, updated_at } })).gold_change_pct;
assert.equal(await gold(3610, "2026-12-23T12:00:00Z", history.slice(0, 4)), 0.29, "open market: against 22 Dec close");
assert.equal(await gold(3650, "2026-12-23T22:30:00Z", history.slice(0, 4)), 0.69, "new session after 22:00 UTC: against 23 Dec close");
assert.equal(await gold(3636.99, "2026-12-26T10:00:00Z"), 0.34, "Saturday after a holiday: last real session");
assert.equal(await gold(3657.53, "2026-12-19T10:00:00Z", [{ d: "2026-12-17", c: 3695.24, h: 3719.04, l: 3657.13 }, history[0]]), -1.02, "Saturday: Friday's move");
assert.equal(await gold(3700, "2026-12-27T22:30:00Z"), 1.73, "Sunday-night reopening: against the last close");
// 25 Dec as it really was: shut, but the quote flickered between 3636.99 and 3638.10.
const flicker = [...history.slice(0, 5), { d: "2026-12-25", c: 3636.99, h: 3638.1, l: 3636.99 }];
assert.equal(await gold(3636.98999, "2026-12-25T13:06:00Z", flicker, "2026-12-25T10:01:04Z"), 0.34, "holiday with a flicker");
assert.equal(await gold(3638.1, "2026-12-25T13:06:00Z", flicker, "2026-12-25T10:01:04Z"), 0.37, "holiday, quote mid-flicker");
assert.equal(await gold(3636.99, "2026-12-26T10:00:00Z", flicker, "2026-12-25T22:01:00Z"), 0.34, "weekend after a flickering holiday");
assert.equal(await gold(3638.1, "2026-12-24T23:00:00Z", flicker, "2026-12-24T22:40:00Z"), 0.03, "first hour of a session: a small move is real");
assert.equal(await gold(3638.1, "2026-12-25T13:06:00Z", [...history.slice(0, 5), { d: "2026-12-25", c: 3638.1, h: 3650, l: 3620 }], "2026-12-25T10:01:04Z"), 0.03, "open market that came back near the last close");
assert.equal(await gold(3650, "2026-12-25T13:06:00Z", flicker, "2026-12-25T10:01:04Z"), 0.36, "price moved after the history was saved");
assert.equal(await gold(3636.99, "not a date"), null);
assert.equal(await gold(3636.99, "2026-12-25T07:30:00Z", []), null);

// Oil: the evening session belongs to the next day; repeated bars of one day and empty bars are skipped.
const crude = async quote => (await feed({ "CL%3DF": quote })).crude_oil_change_pct;
assert.equal(await crude(oil(82, ["2026-12-23T23:30:00Z", 82])), 0.87, "18:30 New York: against that day's close");
assert.equal(await crude(oil(80, ["2026-12-24T05:00:00Z", 80.93], ["2026-12-24T21:30:00Z", 80])), -1.59, "same day twice: against 23 Dec");
assert.equal(await crude(oil(80.93, ["2026-12-24T05:00:00Z", null], ["2026-12-24T14:30:00Z", 80.93])), -0.44);
assert.equal((await feed({ "%5ETNX": yahoo(5.1, -21600, yieldBars) })).us_10y_yield_change_pct, 1.43);

// A failed change source hides only that change; every price stays.
for (const failure of [null, "timeout", "not json"]) {
  prices = await feed({ "/api/v1/history": failure, "BTC-USD/stats": failure });
  assert.equal(prices.gold_change_pct, null);
  assert.equal(prices.bitcoin_change_24h_pct, null);
  assert.deepEqual([prices.bitcoin_usd, prices.gold_usd_oz, prices.us_10y_yield_pct, prices.crude_oil_usd_bbl], [49515, 3636.99, 5.028, 80.93]);
}
prices = await feed({ "%5ETNX": yahoo(5.03, -21600, []), "CL%3DF": yahoo(80.93, -18000, []) });
assert.deepEqual([prices.us_10y_yield_change_pct, prices.crude_oil_change_pct], [null, null], "no earlier bar: no change");

// Daily fallbacks compare with the observation before the latest one.
prices = await feed({ "%5ETNX?range=5d": null, "%5ETNX?range=1d": yahoo(5.028, -21600, yieldBars) });
assert.deepEqual([prices.us_10y_yield_pct, prices.us_10y_yield_change_pct], [5.028, null]);
prices = await feed({ "%5ETNX": null, "CL%3DF": null,
  "home.treasury.gov": "<entry><d:NEW_DATE>2026-12-23T00:00:00</d:NEW_DATE><d:BC_10YEAR>5.00</d:BC_10YEAR></entry><entry><d:NEW_DATE>2026-12-24T00:00:00</d:NEW_DATE><d:BC_10YEAR>5.03</d:BC_10YEAR></entry>",
  "DCOILWTICO": "observation_date,DCOILWTICO\n2026-12-21,80.00\n2026-12-22,82.00\n2026-12-23,.\n" });
assert.deepEqual([prices.us_10y_yield_pct, prices.us_10y_yield_as_of, prices.us_10y_yield_change_pct], [5.03, "2026-12-24", 0.6]);
assert.deepEqual([prices.crude_oil_usd_bbl, prices.crude_oil_as_on, prices.crude_oil_change_pct], [82, "2026-12-22", 2.5]);

// D1: still one settings read per cache refresh, none on a cached response.
reads = 0;
await feed();
assert.equal(reads, 1);
await worker.fetch(new Request("https://api.test/live-feed"), env, { waitUntil() {} });
assert.equal(reads, 1);
console.error = errors;
console.log("Market price change checks passed");
