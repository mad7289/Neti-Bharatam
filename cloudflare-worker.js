/* Admin posts API restored to the pre-trade-status implementation. */
// ============================================================
// 1. SITE CONFIGURATION AND COMMON RESPONSE HELPERS
// Site URL, CORS headers, JSON responses, IDs, and shared utilities.
// ============================================================
const SITE_ORIGIN = "https://neti-bharatam.pages.dev";
// Shared per-isolate promise prevents repeating index checks on every request.
let postIndexesPromise = null;
const SESSION_HOURS = 8;
// News stays in the public feed for NEWS_FEED_DAYS and is deleted after
// NEWS_ARCHIVE_DAYS. Both are 3 to keep D1 row reads low (free-plan limit).
const NEWS_FEED_DAYS = 3;
const NEWS_ARCHIVE_DAYS = 3; // Keep equal to NEWS_FEED_DAYS: a longer archive means more D1 rows read by full-table queries.
const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(data, status = 200, origin = SITE_ORIGIN) {
  const headers = { "Content-Type": "application/json; charset=utf-8", ...corsHeaders };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}
// Public edge-cache keys are built only from the path and the query values a
// route actually reads. Extra or reordered parameters (?x=random, &lang=,
// &view=, &limit=) and trailing slashes all map to the same cached entry, so
// they can never force a fresh D1 read.
function publicCacheKey(url, path, keep = {}) {
  const key = new URL(path, url.origin);
  for (const [name, value] of Object.entries(keep)) {
    if (value !== null && value !== undefined && value !== "") key.searchParams.set(name, String(value));
  }
  key.searchParams.sort();
  return new Request(key.toString(), { method: "GET" });
}
async function readPublicCache(request) {
  try { return await caches.default.match(request); } catch { return null; }
}
async function writePublicCache(request, response, ttlSeconds = 300) {
  try {
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "public, max-age=" + ttlSeconds + ", s-maxage=" + ttlSeconds);
    const cached = new Response(response.clone().body, { status: response.status, statusText: response.statusText, headers });
    await caches.default.put(request, cached.clone());
    return cached;
  } catch { return response; }
}
let commentIndexesPromise = null;
let autoApprovalTrackingSchemaPromise = null;
async function ensureCommentIndexes(env) {
  if (!commentIndexesPromise) {
    commentIndexesPromise = (async () => {
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_comments_post_status_created ON comments(post_id, status, created_at)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_slug_status ON posts(slug, status)").run();
    })().catch(error => { commentIndexesPromise = null; throw error; });
  }
  await commentIndexesPromise;
}
let liveFeedSchemaPromise = null;
let announcementSchemaPromise = null;
async function ensureAnnouncementSchema(env) {
  if (!announcementSchemaPromise) {
    announcementSchemaPromise = env.DB.prepare("CREATE TABLE IF NOT EXISTS site_announcements (id INTEGER PRIMARY KEY CHECK(id=1), message TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run()
      .catch(error => { announcementSchemaPromise = null; throw error; });
  }
  await announcementSchemaPromise;
}
async function ensureLiveFeedSchema(env) {
  if (!liveFeedSchemaPromise) {
    liveFeedSchemaPromise = (async () => {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS live_feed_settings (id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      await env.DB.prepare("INSERT OR IGNORE INTO live_feed_settings (id, enabled) VALUES (1, 0)").run();
    })().catch(error => { liveFeedSchemaPromise = null; throw error; });
  }
  await liveFeedSchemaPromise;
}
// Percentage move from a reference price, or null when either side is missing,
// so the homepage shows no change instead of a wrong one.
function percentChange(value, reference) {
  const current = Number(value);
  const base = Number(reference);
  if (!Number.isFinite(current) || !Number.isFinite(base) || current <= 0 || base <= 0) return null;
  return Math.round((current - base) / base * 10000) / 100;
}
// Close of the session before the one Yahoo's latest price belongs to, from daily
// bars. Yahoo's own previousClose is not used: it already equals the latest price
// once a session or holiday is over, which would show 0%. Oil futures start the
// next session at 18:00 New York time, hence the six-hour shift to a session date.
function yahooPreviousSessionClose(result) {
  const closes = result?.indicators?.quote?.[0]?.close;
  const timestamps = result?.timestamp;
  const latest = Number(result?.meta?.regularMarketTime);
  if (!Array.isArray(closes) || !Array.isArray(timestamps) || !(latest > 0)) return null;
  const sessionDay = seconds => Math.floor((seconds + (Number(result.meta.gmtoffset) || 0) + 6 * 3600) / 86400);
  for (let index = timestamps.length - 1; index >= 0; index--) {
    if (Number(closes[index]) > 0 && sessionDay(timestamps[index]) < sessionDay(latest)) return Number(closes[index]);
  }
  return null;
}
// Backup for the WTI previous close, used when the price source gives no daily
// bars, so the price is never shown without its change. latestSeconds is when
// the shown price was quoted.
async function fetchCrudeOilBackupChangePercent(value, latestSeconds) {
  try {
    const response = await fetch("https://xaus.com/api/v1/chart?symbol=oil&range=1mo&interval=1d", {
      headers: { "Accept": "application/json", "User-Agent": "NetiBharatam-Live-Market-Feed/1.0" },
      signal: AbortSignal.timeout(4000),
      cf: { cacheTtl: 900, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const points = (await response.json())?.points || [];
    return percentChange(value, yahooPreviousSessionClose({
      meta: { regularMarketTime: latestSeconds, gmtoffset: -5 * 3600 },
      timestamp: points.map(point => point.t),
      indicators: { quote: [{ close: points.map(point => point.c) }] }
    }));
  } catch (error) {
    console.error("WTI daily change unavailable:", error.message || error);
    return null;
  }
}
async function fetchUs10YearChangePercent(value) {
  try {
    const response = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?range=1mo&interval=1d", {
      headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
      signal: AbortSignal.timeout(4000),
      cf: { cacheTtl: 300, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return percentChange(value, yahooPreviousSessionClose((await response.json())?.chart?.result?.[0]));
  } catch (error) {
    console.error("US 10-year daily change unavailable:", error.message || error);
    return null;
  }
}
// Bitcoin trades all day with no close, so its change is over the last 24 hours.
async function fetchBitcoinChangePercent() {
  try {
    const response = await fetch("https://api.exchange.coinbase.com/products/BTC-USD/stats", {
      headers: { "Accept": "application/json", "User-Agent": "NetiBharatam-Live-Market-Feed/1.0" },
      signal: AbortSignal.timeout(4000),
      cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const stats = await response.json();
    return percentChange(stats?.last, stats?.open);
  } catch (error) {
    console.error("Bitcoin 24-hour change unavailable:", error.message || error);
    return null;
  }
}
// The gold provider's trading day runs 22:00 to 22:00 UTC and is labelled with
// the date it ends on. While the market is shut (weekend or holiday) the price
// only flickers by a few cents, so keep showing the last session's move, not 0%.
const GOLD_SHUT_RANGE = 0.001; // a real session always moves more than 0.1%
function goldPreviousClose(points, spot, asOf, historyUpdatedAt) {
  const time = Date.parse(asOf || "");
  if (!Array.isArray(points) || !Number.isFinite(time)) return null;
  const session = new Date(time + 2 * 60 * 60 * 1000);
  const sessionDate = session.toISOString().slice(0, 10);
  const today = points.find(point => point?.d === sessionDate);
  const earlier = points.filter(point => point?.d < sessionDate && Number(point.c) > 0).sort((a, b) => a.d < b.d ? -1 : 1);
  const last = earlier[earlier.length - 1];
  if (!last) return null;
  const weekend = [0, 6].includes(session.getUTCDay());
  const shutDay = point => Number(point.h) - Number(point.l) < Number(point.c) * GOLD_SHUT_RANGE;
  // A quiet first few hours is normal, so until the history covers three hours
  // of this session only a price that has not moved at all counts as shut.
  const covered = Date.parse(historyUpdatedAt || "") - (Date.parse(sessionDate) - 2 * 60 * 60 * 1000);
  const drift = Math.abs(Number(spot) - Number(last.c));
  // By then a shut day has either a nearly flat entry or no entry at all.
  const unmoved = covered >= 3 * 60 * 60 * 1000
    ? (!today || shutDay(today)) && drift < Number(last.c) * GOLD_SHUT_RANGE
    : (!today || today.h === today.l) && drift < 0.005;
  if (!weekend && !unmoved) return Number(last.c);
  // Step back past any earlier shut days to the last real session.
  let index = earlier.length - 1;
  while (index > 0 && shutDay(earlier[index])) index--;
  return index > 0 ? Number(earlier[index - 1].c) : null;
}
async function fetchGoldChangePercent(spot, asOf) {
  try {
    const response = await fetch("https://xaus.com/api/v1/history?days=30", {
      headers: { "Accept": "application/json", "User-Agent": "NetiBharatam-Live-Market-Feed/1.0" },
      signal: AbortSignal.timeout(4000),
      cf: { cacheTtl: 900, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const history = await response.json();
    return percentChange(spot, goldPreviousClose(history?.points, spot, asOf, history?.updated_at));
  } catch (error) {
    console.error("Gold daily change unavailable:", error.message || error);
    return null;
  }
}
function latestFredObservation(csv) {
  const rows = String(csv || "").replace(/^\uFEFF/, "").trim().split(/\r?\n/).slice(1).reverse();
  let latest = null;
  for (const row of rows) {
    const match = row.match(/^(\d{4}-\d{2}-\d{2}),\s*"?([0-9]+(?:\.[0-9]+)?)"?\s*$/);
    if (match) {
      const value = Number(match[2]);
      if (Number.isFinite(value) && value > 0) {
        if (latest) return { ...latest, previous: value };
        latest = { value, date: match[1] };
      }
    }
  }
  return latest;
}
async function fetchUs10YearYield() {
  const failures = [];
  // Prefer the intraday CBOE 10-year Treasury yield index. Yahoo Finance
  // distributes Cboe index data with a 15-minute delay; the timestamp below
  // is the provider's market timestamp, not the time this Worker fetched it.
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url = "https://" + host + "/v8/finance/chart/%5ETNX?range=1d&interval=5m";
      const response = await fetch(url, {
        headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      const result = data?.chart?.result?.[0];
      if (data?.chart?.error) throw new Error(data.chart.error.description || "Yahoo chart error");
      const metaValue = Number(result?.meta?.regularMarketPrice);
      const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
      const closes = result?.indicators?.quote?.[0]?.close;
      let lastBar = -1;
      if (Array.isArray(closes)) {
        for (let index = closes.length - 1; index >= 0; index--) {
          if (Number.isFinite(Number(closes[index])) && Number(closes[index]) > 0) {
            lastBar = index;
            break;
          }
        }
      }
      const barValue = lastBar >= 0 ? Number(closes[lastBar]) : NaN;
      const value = Number.isFinite(metaValue) && metaValue > 0 ? metaValue : barValue;
      const timestamp = Number(result?.meta?.regularMarketTime) || (lastBar >= 0 ? Number(timestamps[lastBar]) : 0);
      if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(timestamp) || timestamp <= 0) {
        throw new Error("No valid ^TNX quote and market timestamp in Yahoo response");
      }
      const asOf = new Date(timestamp * 1000).toISOString();
      return {
        value,
        change_pct: await fetchUs10YearChangePercent(value),
        as_of: asOf,
        source: "Yahoo Finance · CBOE 10-Year Treasury Yield Index (^TNX), 15-min delayed",
        diagnostics: {
          status: "available",
          provider: "Yahoo Finance / Cboe Indices",
          instrument: "^TNX",
          delay_minutes: 15,
          quote_as_of: asOf
        }
      };
    } catch (error) {
      failures.push(host + " ^TNX: " + (error.message || "request or parse failed"));
    }
  }

  // Fallback to the official daily Treasury par-yield curve when intraday
  // market data is unavailable (for example, provider outage or closed feed).
  const year = new Date().getUTCFullYear();
  const treasuryUrl = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=" + year;
  try {
    const response = await fetch(treasuryUrl, {
      headers: { "Accept": "application/xml,text/xml,*/*", "User-Agent": "NetiBharatam-MarketFeed/3.0" },
      cf: { cacheTtl: 900, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const xml = await response.text();
    const entries = [...xml.matchAll(/<(?:\w+:)?entry\b[^>]*>([\s\S]*?)<\/(?:\w+:)?entry>/gi)];
    let latest = null;
    for (const entry of entries.reverse()) {
      const block = entry[1];
      const date = block.match(/<(?:\w+:)?NEW_DATE\b[^>]*>([^<]+)</i)?.[1]?.trim();
      const raw = block.match(/<(?:\w+:)?BC_10YEAR\b[^>]*>([^<]+)</i)?.[1]?.trim();
      const value = Number(raw);
      if (date && raw && Number.isFinite(value) && value > 0) {
        if (latest) return { ...latest, change_pct: percentChange(latest.value, value) };
        const parsedDate = new Date(date);
        const asOf = Number.isNaN(parsedDate.getTime()) ? date : parsedDate.toISOString().slice(0, 10);
        latest = { value, as_of: asOf, source: "US Department of the Treasury · Daily Par Yield Curve (daily fallback)", diagnostics: { status: "available", provider: "US Treasury", fallback_used: true, fallback_reason: "Intraday ^TNX quote unavailable", previous_provider_errors: failures } };
      }
    }
    if (latest) return latest;
    throw new Error("No valid BC_10YEAR observation found in Treasury XML");
  } catch (error) {
    failures.push("US Treasury: " + (error.message || "request or parse failed"));
  }
  try {
    const response = await fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10", {
      headers: { "Accept": "text/csv,*/*", "User-Agent": "NetiBharatam-MarketFeed/3.0" },
      cf: { cacheTtl: 900, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const observation = latestFredObservation(await response.text());
    if (!observation) throw new Error("No numeric DGS10 observation in CSV");
    return { value: observation.value, change_pct: percentChange(observation.value, observation.previous), as_of: observation.date, source: "FRED · DGS10 (daily fallback)", diagnostics: { status: "available", provider: "FRED DGS10", fallback_used: true, fallback_reason: "Intraday ^TNX and Treasury XML unavailable", previous_provider_errors: failures } };
  } catch (error) {
    failures.push("FRED DGS10: " + (error.message || "request or parse failed"));
    console.error("US 10-year Treasury yield unavailable:", failures.join("; "));
    return { value: null, as_of: null, source: null, diagnostics: { status: "unavailable", providers_checked: ["Yahoo Finance ^TNX", "US Treasury", "FRED DGS10"], errors: failures } };
  }
}
async function fetchCrudeOilQuote() {
  const failures = [];
  // Yahoo's chart endpoint supplies the WTI front-month continuous futures quote.
  // Ask for a month: from midnight New York time Yahoo can answer shorter ranges
  // with the price but no daily bars, which left the price without its change.
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    try {
      const url = "https://" + host + "/v8/finance/chart/CL%3DF?range=1mo&interval=1d";
      const response = await fetch(url, {
        headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      const result = data?.chart?.result?.[0];
      const metaValue = Number(result?.meta?.regularMarketPrice);
      const quote = result?.indicators?.quote?.[0];
      const closes = Array.isArray(quote?.close) ? quote.close.filter(value => Number.isFinite(Number(value)) && Number(value) > 0) : [];
      const value = Number.isFinite(metaValue) && metaValue > 0 ? metaValue : (closes.length ? Number(closes[closes.length - 1]) : NaN);
      const timestamps = Array.isArray(result?.timestamp) ? result.timestamp : [];
      const timestamp = Number(result?.meta?.regularMarketTime) || Number(timestamps[timestamps.length - 1]);
      if (Number.isFinite(value) && value > 0) {
        const change = percentChange(value, yahooPreviousSessionClose(result)) ?? await fetchCrudeOilBackupChangePercent(value, timestamp);
        return { value, change_pct: change, as_on: timestamp > 0 ? new Date(timestamp * 1000).toISOString() : null, source: "Yahoo Finance · WTI front-month futures (CL=F)", diagnostics: { status: "available", provider: host } };
      }
      throw new Error("No valid CL=F price in chart response");
    } catch (error) {
      failures.push(host + ": " + (error.message || "request or parse failed"));
    }
  }
  // Stooq CSV fallback. Resolve columns by header name instead of assuming a fixed order.
  try {
    const response = await fetch("https://stooq.com/q/l/?s=cl.f&f=sd2t2ohlcv&h&e=csv", {
      headers: { "Accept": "text/csv,*/*", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
      cf: { cacheTtl: 300, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const rows = (await response.text()).trim().split(/\r?\n/);
    if (rows.length > 1) {
      const headers = rows[0].split(",").map(value => value.trim().toLowerCase());
      const cols = rows[1].split(",");
      const closeIndex = headers.indexOf("close");
      const dateIndex = headers.indexOf("date");
      const timeIndex = headers.indexOf("time");
      const value = Number(cols[closeIndex]);
      if (closeIndex >= 0 && Number.isFinite(value) && value > 0) {
        // Stooq dates the quote by its trading session; noon keeps it on that day.
        const change = await fetchCrudeOilBackupChangePercent(value, Date.parse(cols[dateIndex] + "T12:00:00Z") / 1000);
        return { value, change_pct: change, as_on: dateIndex >= 0 ? cols[dateIndex] + (timeIndex >= 0 && cols[timeIndex] ? " " + cols[timeIndex] : "") : null, source: "Stooq · WTI continuous futures", diagnostics: { status: "available", provider: "Stooq", fallback_used: true, previous_provider_errors: failures } };
      }
    }
    throw new Error("No valid WTI close price in CSV");
  } catch (error) {
    failures.push("Stooq: " + (error.message || "request or parse failed"));
  }
  // Last-resort official daily EIA WTI spot series, republished by FRED (not an intraday CFD).
  try {
    const response = await fetch("https://fred.stlouisfed.org/graph/fredgraph.csv?id=DCOILWTICO", {
      headers: { "Accept": "text/csv,*/*", "User-Agent": "NetiBharatam-MarketFeed/3.0" },
      cf: { cacheTtl: 3600, cacheEverything: true }
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const observation = latestFredObservation(await response.text());
    if (!observation) throw new Error("No numeric DCOILWTICO observation in CSV");
    return { value: observation.value, change_pct: percentChange(observation.value, observation.previous), as_on: observation.date, source: "US EIA WTI spot · via FRED (daily)", diagnostics: { status: "available", provider: "FRED DCOILWTICO", fallback_used: true, previous_provider_errors: failures } };
  } catch (error) {
    failures.push("FRED/EIA WTI: " + (error.message || "request or parse failed"));
    console.error("Crude-oil quote unavailable from all providers:", failures.join("; "));
    return { value: null, as_on: null, source: null, diagnostics: { status: "unavailable", providers_checked: ["Yahoo Finance query1", "Yahoo Finance query2", "Stooq", "FRED/EIA DCOILWTICO"], errors: failures } };
  }
}
// COMEX silver or copper futures. Yahoo's general symbol (SI=F, HG=F) gives the
// price of the busiest month but daily bars of the nearest, hardly traded one, and
// comparing the two is about 1% wrong. So the busiest month is read from the general
// symbol ("Copper Mar 27") and its own price and daily bars (HGH27.CMX) are used.
const FUTURES_MONTH_CODES = { jan: "F", feb: "G", mar: "H", apr: "J", may: "K", jun: "M", jul: "N", aug: "Q", sep: "U", oct: "V", nov: "X", dec: "Z" };
async function fetchMetalFuturesQuote(symbol, name) {
  const failures = [];
  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    const read = async ticker => {
      const response = await fetch("https://" + host + "/v8/finance/chart/" + encodeURIComponent(ticker) + "?range=1mo&interval=1d", {
        headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
        signal: AbortSignal.timeout(4000),
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) throw new Error(ticker + " HTTP " + response.status);
      const result = (await response.json())?.chart?.result?.[0];
      const value = Number(result?.meta?.regularMarketPrice), time = Number(result?.meta?.regularMarketTime);
      if (!(value > 0) || !(time > 0)) throw new Error("No valid " + ticker + " price and time");
      return { result, value, time };
    };
    try {
      const general = await read(symbol + "=F");
      const month = String(general.result.meta.shortName || "").match(/\b([A-Z][a-z]{2}) (\d{2})$/);
      const code = month && FUTURES_MONTH_CODES[month[1].toLowerCase()];
      let quote = general, change = null;
      if (code) {
        try {
          quote = await read(symbol + code + month[2] + ".CMX");
          change = percentChange(quote.value, yahooPreviousSessionClose(quote.result));
        } catch (error) {
          // The price stays; no change is shown instead of a wrong one.
          console.error(name + " daily change unavailable:", error.message || error);
        }
      }
      return { value: quote.value, change_pct: change, as_on: new Date(quote.time * 1000).toISOString(), source: "Yahoo Finance · COMEX " + name + " futures" + (month ? " (" + month[0] + ")" : ""), diagnostics: { status: "available", provider: host } };
    } catch (error) {
      failures.push(host + ": " + (error.message || "request or parse failed"));
    }
  }
  console.error(name + " quote unavailable:", failures.join("; "));
  return { value: null, change_pct: null, as_on: null, source: null, diagnostics: { status: "unavailable", providers_checked: ["Yahoo Finance query1", "Yahoo Finance query2"], errors: failures } };
}
async function fetchLiveMarketPrices() {
  const response = await fetch("https://xaus.com/api/v1/spot?currency=AED&unit=gram", {
    headers: { "Accept": "application/json", "User-Agent": "NetiBharatam-Live-Market-Feed/1.0" },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) throw new Error("Market price provider returned HTTP " + response.status);
  const data = await response.json();
  const gold24Aed = Number(data?.xau?.price);
  const goldUsdOz = Number(data?.spot_usd_oz);
  const bitcoinUsd = Number(data?.btc_usd);
  if (![gold24Aed, goldUsdOz, bitcoinUsd].every(Number.isFinite) || gold24Aed <= 0 || goldUsdOz <= 0 || bitcoinUsd <= 0) {
    throw new Error("Market price provider returned incomplete price data");
  }
  const [us10y, crudeOil, bitcoinChange, goldChange, silver, copper] = await Promise.all([
    fetchUs10YearYield(),
    fetchCrudeOilQuote(),
    fetchBitcoinChangePercent(),
    fetchGoldChangePercent(goldUsdOz, data.price_as_of || data.data_state?.as_of || data.updated_at),
    fetchMetalFuturesQuote("SI", "silver"),
    fetchMetalFuturesQuote("HG", "copper")
  ]);
  // Silver shows the spot price, like gold. Its day's change is the futures' own move,
  // because the spot source keeps no daily closes.
  const silverSpot = Number(data?.silver_usd_oz) > 0 ? Number(data.silver_usd_oz) : null;
  return {
    enabled: true,
    prices: {
      uae_24k_aed_g: gold24Aed,
      uae_22k_aed_g: gold24Aed * 22 / 24,
      bitcoin_usd: bitcoinUsd,
      gold_usd_oz: goldUsdOz,
      us_10y_yield_pct: us10y?.value ?? null,
      us_10y_yield_as_of: us10y?.as_of ?? null,
      crude_oil_usd_bbl: crudeOil?.value ?? null,
      crude_oil_as_on: crudeOil?.as_on ?? null,
      silver_usd_oz: silverSpot ?? silver.value,
      silver_as_on: silverSpot ? data.price_as_of || data.data_state?.as_of || null : silver.as_on,
      copper_usd_lb: copper.value,
      copper_as_on: copper.as_on,
      bitcoin_change_24h_pct: bitcoinChange,
      gold_change_pct: goldChange,
      us_10y_yield_change_pct: us10y?.change_pct ?? null,
      crude_oil_change_pct: crudeOil?.change_pct ?? null,
      silver_change_pct: silver.change_pct,
      copper_change_pct: copper.change_pct
    },
    data_state: data.data_state || { status: data.stale ? "stale" : "fresh", as_of: data.price_as_of || null },
    price_as_of: data.price_as_of || data.data_state?.as_of || null,
    updated_at: data.updated_at || null,
    source: "XAUS spot market data",
    additional_sources: {
      us_10y_yield: us10y?.source || "Unavailable",
      crude_oil: crudeOil?.source || "Unavailable",
      silver: silverSpot ? "XAUS spot silver" : silver.source || "Unavailable",
      copper: copper.source || "Unavailable"
    },
    market_data_status: {
      us_10y_yield: us10y?.diagnostics || { status: "unavailable", errors: ["No provider result"] },
      crude_oil: crudeOil?.diagnostics || { status: "unavailable", errors: ["No provider result"] },
      silver: silver.diagnostics,
      copper: copper.diagnostics
    },
    disclaimer: "Gold, Silver and Bitcoin are indicative spot references. Copper is a COMEX futures quote in US dollars per pound. US 10-year yield uses the 15-minute-delayed CBOE ^TNX market index when available, with the official daily Treasury par-yield curve and FRED DGS10 as fallbacks. WTI crude is a front-month futures quote when available, with official daily EIA WTI spot as fallback; it is not an MCX quote or a guaranteed Moneycontrol CFD quote."
  };
}
// Per-IP fixed-window rate limiter stored in D1. The IP is hashed with the
// admin secret so raw visitor IPs are never stored.
let rateLimitSchemaPromise = null;
async function rateLimited(env, request, bucket, limit, windowSeconds) {
  try {
    if (!rateLimitSchemaPromise) {
      rateLimitSchemaPromise = env.DB.prepare("CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0)").run()
        .catch(error => { rateLimitSchemaPromise = null; throw error; });
    }
    await rateLimitSchemaPromise;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const key = bucket + ":" + await sha256(ip + String(env.ADMIN_TOKEN || ""));
    const windowStart = Math.floor(Date.now() / 1000 / windowSeconds) * windowSeconds;
    const row = await env.DB.prepare(
      "INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN window_start = excluded.window_start THEN count + 1 ELSE 1 END, window_start = excluded.window_start RETURNING count"
    ).bind(key, windowStart).first();
    return Number(row?.count || 0) > limit;
  } catch (error) {
    // Fail open: a limiter problem must never take the public site down.
    console.error("Rate limiter failed:", error);
    return false;
  }
}
async function cleanupRateLimits(env) {
  const cutoff = Math.floor(Date.now() / 1000) - 86400;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0)").run();
  const result = await env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(cutoff).run();
  return { deleted: result.meta?.changes || 0 };
}
// Run a schema/DDL task at most once per Worker isolate instead of on every
// request. A failed attempt is forgotten so the next request retries it.
const onceTasks = new Map();
function once(key, task) {
  if (!onceTasks.has(key)) {
    onceTasks.set(key, Promise.resolve().then(task).catch(error => { onceTasks.delete(key); throw error; }));
  }
  return onceTasks.get(key);
}
function onceSchema(name, ensure) {
  return (env) => once(name, () => ensure(env));
}
function getOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  return origin === SITE_ORIGIN ? SITE_ORIGIN : "";
}
function getPath(url) { return url.pathname.replace(/\/+$/, "") || "/"; }
function getId(value) { return /^\d+$/.test(String(value)) ? Number(value) : null; }
async function readJson(request) { try { return await request.json(); } catch { return null; } }
function slugify(value) {
  return String(value || "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
}
function hex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i % (x.length || 1)] || 0) ^ (y[i % (y.length || 1)] || 0);
  return diff === 0;
}
// ============================================================
// 2. ADMIN AUTHENTICATION AND SESSION MANAGEMENT
// Validates admin sessions stored in the existing D1 database.
// ============================================================
async function getSession(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer ([a-f0-9]{64})$/i);
  if (!match) return null;
  const tokenHash = await sha256(match[1]);
  const row = await env.DB.prepare(
    "SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > datetime('now')"
  ).bind(tokenHash).first();
  return row ? { tokenHash } : null;
}
async function requireAdmin(request, env) { return await getSession(request, env); }
// Audit trail of every admin change (who = session, since admins share one secret).
async function ensureAuditLogSchema(env) {
  await once("admin_audit_log", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, ip_hash TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run());
}
async function writeAuditLog(env, request, session, method, path) {
  try {
    await ensureAuditLogSchema(env);
    const ipHash = (await sha256((request.headers.get("CF-Connecting-IP") || "unknown") + String(env.ADMIN_TOKEN || ""))).slice(0, 16);
    await env.DB.prepare("INSERT INTO admin_audit_log (session_id, method, path, ip_hash) VALUES (?, ?, ?, ?)")
      .bind(session.tokenHash.slice(0, 12), method, path.slice(0, 200), ipHash).run();
  } catch (error) {
    console.error("Could not write admin audit log:", error);
  }
}
function validCategory(value) {
  return ["nifty","stocks","sensex","bank-nifty","stories","science","maths","career-guidance","bitcoin","gold","silver","copper","crude-oil","news"].includes(value);
}
// ============================================================
// 3. IMAGE CLEANUP HELPERS
// Removes GitHub-hosted images only when no remaining post uses them.
// ============================================================
async function deleteUnusedGithubImages(env, postBodies, deletedPostIds) {
  if (!env.GITHUB_TOKEN) return { deleted: 0, skipped: 0 };
  const managedPrefix = "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/";
  const paths = new Set();
  for (const body of postBodies) {
    const text = String(body || "");
    const pattern = /https:\/\/raw\.githubusercontent\.com\/mad7289\/Neti-Bharatam\/media\/(uploads\/[A-Za-z0-9_./%-]+?\.(?:webp|png|jpe?g))(?:[?#][^\s"'<>)]*)?/gi;
    for (const match of text.matchAll(pattern)) {
      try {
        const path = decodeURIComponent(match[1].split("?")[0]);
        if (path.startsWith("uploads/") && /\.(?:webp|png|jpe?g)$/i.test(path)) paths.add(path);
      } catch {}
    }
  }
  if (!paths.size) return { deleted: 0, skipped: 0 };

  const allRemaining = await env.DB.prepare("SELECT body FROM posts").all();
  const remainingBodies = (allRemaining.results || []).map(row => String(row.body || ""));
  const deletedIds = new Set(deletedPostIds.map(Number));
  let deleted = 0, skipped = 0;

  for (const imagePath of paths) {
    const imageUrl = managedPrefix + imagePath;
    if (remainingBodies.some(body => body.includes(imageUrl))) { skipped++; continue; }
    try {
      const apiPath = imagePath.split("/").map(encodeURIComponent).join("/");
      const headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + env.GITHUB_TOKEN,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "NetiBharatam-Image-Cleanup"
      };
      const fileResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + apiPath + "?ref=media", { headers });
      if (fileResponse.status === 404) { skipped++; continue; }
      if (!fileResponse.ok) {
        console.error("GitHub image cleanup lookup failed:", fileResponse.status, imagePath);
        skipped++; continue;
      }
      const fileData = await fileResponse.json();
      if (!fileData?.sha) { skipped++; continue; }
      const deleteResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + apiPath, {
        method: "DELETE",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Remove image after its final post was deleted",
          sha: fileData.sha,
          branch: "media"
        })
      });
      if (deleteResponse.ok) deleted++;
      else {
        const detail = await deleteResponse.text().catch(() => "");
        console.error("GitHub image cleanup failed:", deleteResponse.status, imagePath, detail.slice(0, 200));
        skipped++;
      }
    } catch (error) {
      console.error("GitHub image cleanup error:", imagePath, String(error));
      skipped++;
    }
  }
  return { deleted, skipped };
}

function errorMessage(error) {
  const message = String(error && error.message || "");
  if (message.includes("UNIQUE constraint failed")) return "That URL slug is already in use. Change the slug and try again.";
  return "Internal server error";
}


// ============================================================
// 4. PIB NEWS FEED, ARTICLE EXTRACTION, AND TELUGU TRANSLATION
// Reads official PIB releases, removes page markup, and prepares bilingual news.
// ============================================================
function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\s+/g, " ").trim();
}
function rssField(item, name) {
  const match = item.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"));
  return match ? decodeXml(match[1]) : "";
}
async function translateHeadlineToTelugu(title, env) {
  return translateTextToLanguage(title, "te", "en", env);
}
async function getPibNews(origin, env) {
  const feedUrl = "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3&reg=3";
  const response = await fetch(feedUrl, {
    headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!response.ok) throw new Error("PIB news feed returned " + response.status);
  const xml = await response.text();
  const items = [];
  const itemMatches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    const item = match[1];
    const title = rssField(item, "title");
    const link = rssField(item, "link");
    const pubDate = rssField(item, "pubDate");
    const parsedDate = pubDate ? new Date(pubDate) : null;
    if (!title || !link) continue;
    let safeUrl;
    try { safeUrl = new URL(link); } catch { continue; }
    if (!["pib.gov.in", "www.pib.gov.in"].includes(safeUrl.hostname)) continue;
    safeUrl.protocol = "https:";
    items.push({
      title: title.slice(0, 500),
      title_te: "",
      url: safeUrl.toString(),
      published_at: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null,
      source: "Press Information Bureau, Government of India"
    });
    if (items.length >= 12) break;
  }
  if (!items.length) throw new Error("No valid PIB news items found");
  await Promise.all(items.map(async item => { item.title_te = await translateHeadlineToTelugu(item.title, env); }));
  return new Response(JSON.stringify({
    source: "Press Information Bureau, Government of India",
    updated_at: new Date().toISOString(),
    items
  }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": origin || SITE_ORIGIN,
      ...corsHeaders
    }
  });
}


// D1 table used to track PIB release IDs and prevent duplicate news posts.
async function ensurePibNewsSchema(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pib_news_registry (
    prid TEXT PRIMARY KEY,
    canonical_url TEXT NOT NULL UNIQUE,
    title_key TEXT NOT NULL UNIQUE,
    post_id INTEGER NOT NULL,
    title_te TEXT DEFAULT '',
    body_te TEXT DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
  // The article page and the clean-up look a release up by its post.
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_pib_news_registry_post ON pib_news_registry(post_id)").run();
}
// Every news item names and links the publisher it came from. The source
// columns are read in the same article query, so this adds no D1 reads.
const NEWS_SOURCE_NAMES = {
  "bloomberg.com":"Bloomberg","wsj.com":"The Wall Street Journal","cnbc.com":"CNBC","ft.com":"Financial Times",
  "moneycontrol.com":"Moneycontrol","ndtvprofit.com":"NDTV Profit","business-standard.com":"Business Standard",
  "coindesk.com":"CoinDesk","cointelegraph.com":"Cointelegraph","kitco.com":"Kitco","bbc.co.uk":"BBC News","bbc.com":"BBC News",
  "dw.com":"DW","aljazeera.com":"Al Jazeera","reuters.com":"Reuters","apnews.com":"AP News","livemint.com":"Mint",
  "economictimes.indiatimes.com":"The Economic Times","thehindu.com":"The Hindu","hindustantimes.com":"Hindustan Times",
  "indiatoday.in":"India Today","khaleejtimes.com":"Khaleej Times",
  "pib.gov.in":"Press Information Bureau (PIB)","dol.gov":"U.S. Department of Labor"
};
function newsSourceName(host) {
  const clean = String(host || "").toLowerCase().replace(/^www\./, "");
  const known = Object.keys(NEWS_SOURCE_NAMES).find(domain => clean === domain || clean.endsWith("." + domain));
  return known ? NEWS_SOURCE_NAMES[known] : clean;
}
function withNewsSources(post) {
  const { pib_source_url, global_source_urls, us_jobs_report, ...rest } = post || {};
  let urls = [];
  if (pib_source_url) urls = [pib_source_url];
  else if (global_source_urls) { try { urls = JSON.parse(global_source_urls); } catch { urls = []; } }
  else if (us_jobs_report) urls = ["https://oui.doleta.gov/unemploy/claims.asp"];
  const sources = [];
  for (const value of Array.isArray(urls) ? urls : []) {
    let link; try { link = new URL(String(value)); } catch { continue; }
    if (!["http:", "https:"].includes(link.protocol)) continue;
    const name = newsSourceName(link.hostname);
    if (name && !sources.some(item => item.name === name)) sources.push({ name, url: link.toString() });
    if (sources.length >= 3) break;
  }
  return { ...rest, sources };
}
function normalizeNewsTitle(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}
const HTML_ENTITIES = { nbsp:" ", ndash:"–", mdash:"—", lsquo:"‘", rsquo:"’", ldquo:"“", rdquo:"”", hellip:"…", bull:"•", middot:"·", rupee:"₹", pound:"£", euro:"€", deg:"°", times:"×", frac12:"½", amp:"&", lt:"<", gt:">", quot:'"', apos:"'" };
function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+\d*);/gi, (all, name) => HTML_ENTITIES[name.toLowerCase()] ?? all);
}
// Turns the page of one PIB release into plain text and keeps its paragraphs.
// The whole PIB page sits inside one <form>, so forms must not be removed: doing
// that left no text at all and no PIB release was ever published.
export function htmlToPibText(html) {
  let source = String(html || "").replace(/<!--[\s\S]*?-->/g, " ");
  // The release text lies between the "Posted On" line and the "Release ID" line.
  const posted = source.search(/id=["']PrDateTime["']/i);
  if (posted >= 0) {
    const blockEnd = source.indexOf("</div>", posted);
    if (blockEnd >= 0) source = source.slice(blockEnd + 6);
  }
  const releaseEnd = source.search(/\(?\s*Release\s*ID\s*:/i);
  if (releaseEnd > 0) source = source.slice(0, releaseEnd);
  const text = decodeHtmlEntities(source
    .replace(/<(script|style|nav|header|footer|aside|blockquote|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*$/, " ")
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|tr|h[1-6]|ul|ol|table)\s*>/gi, "\n\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, " – ")
    .replace(/<[^>]*>/g, " "))
    .replace(/Read this release in:[\s\S]*$/i, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/[ \t\u00a0\u200b]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/^•\s*$/gm, "")
    // Closing marks such as "***" and the staff initials ("RK/VV") after them.
    .replace(/\n[*_#•\s]{3,}(?:\n[\s\S]{0,120})?$/, "")
    .replace(/\n(?:PR-\d+-)?[A-Z][A-Za-z]{0,4}(?:\s*\/\s*[A-Z][A-Za-z]{0,4})+\s*$/, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  return text.slice(0, 50000);
}
const TRANSLATION_ENGINE_VERSION = "nb-contextual-ai-v6";
// Values that must survive translation unchanged. Market words count only in
// capitals and "Rs" only as a word of its own: otherwise ordinary words such as
// "hold", "buy" and the end of "covers 7.5" were kept in English.
const NUMBER_PATTERN = "(?:₹|\\bRs\\.?\\s*)?\\d+(?:,\\d+)*(?:\\.\\d+)?%?";
const MARKET_SYMBOL_PATTERN = "\\b(?:NIFTY|BANKNIFTY|SENSEX|FINNIFTY|MIDCPNIFTY|BTC|ETH|SOL|XRP|CE|PE|BUY|SELL|HOLD|SL|TP|NSE|BSE|NASDAQ|NYSE|INR|USD|EUR|GBP|JPY|XAUUSD|XAGUSD)\\b";
// Sentences are translated one by one, so an abbreviation must not end one.
const ABBREVIATION_END = /(?:^|[\s/("“‘'])(?:Mr|Mrs|Ms|Dr|Shri|Smt|Sh|Prof|Gen|Col|Lt|Maj|Capt|Sr|Jr|St|Rs|No|Nos|vs|Ltd|Inc|Co|Corp|Govt|Dept|approx|etc|i\.e|e\.g|a\.m|p\.m|(?:[A-Za-z]\.)*[A-Za-z])\.$/;
export function splitSentences(text) {
  const sentences = [];
  let current = "";
  for (const piece of String(text || "").split(/(?<=[.!?…।]["'”’)\]]*)\s+/)) {
    current = current ? current + " " + piece : piece;
    if (ABBREVIATION_END.test(current)) continue;
    sentences.push(current);
    current = "";
  }
  if (current.trim()) sentences.push(current);
  return sentences.map(sentence => sentence.trim()).filter(Boolean);
}
// The model reads about 250 words at most, so a very long sentence is given in parts.
function splitLongSentence(sentence, limit = 600) {
  const parts = [];
  let rest = sentence;
  while (rest.length > limit) {
    const head = rest.slice(0, limit);
    let at = Math.max(head.lastIndexOf("; "), head.lastIndexOf(", "));
    if (at < limit / 3) at = head.lastIndexOf(" ");
    if (at < 1) break;
    parts.push(rest.slice(0, at + 1).trim());
    rest = rest.slice(at + 1).trim();
  }
  parts.push(rest);
  return parts.filter(Boolean);
}
// Every amount must reach the translation unchanged. A bare number up to ten may
// be written as a word ("3 people"), but never a percentage or a decimal.
export function numbersMatch(source, translated) {
  const read = text => (String(text || "").replace(/[०-९]/g, d => d.charCodeAt(0) - 0x0966).replace(/[౦-౯]/g, d => d.charCodeAt(0) - 0x0C66)
    .match(/\d+(?:,\d+)*(?:\.\d+)?(?:\s*(?:%|per ?cent))?/gi) || []).map(token => ({ value: token.replace(/[^\d.]/g, ""), percent: /[^\d.,\s]/.test(token) }));
  const left = read(translated).map(token => token.value);
  for (const { value, percent } of read(source)) {
    const at = left.indexOf(value);
    if (at >= 0) left.splice(at, 1);
    else if (percent || value.includes(".") || Number(value) > 10) return false;
  }
  return !left.length;
}
// "9.4 million" must not become "9.4 lakh": the same digits with another unit are
// another amount. Units that follow each other multiply, as in "2 lakh crore".
const AMOUNT_UNITS = [
  [1e3, "thousand|వేల|వెయ్యి|हज़ार|हजार"], [1e5, "lakhs?|lacs?|లక్ష|लाख"], [1e6, "million|మిలియన్|मिलियन"],
  [1e7, "crores?|కోట్|కోటి|करोड़|करोड"], [1e9, "billion|బిలియన్|बिलियन|अरब"], [1e12, "trillion|ట్రిలియన్|ट्रिलियन"]
].map(([size, words]) => [size, new RegExp("^[\\s-]*(?:" + words.normalize("NFC") + ")[\\p{L}\\p{M}\\u200c]*", "iu")]);
function amountsWithUnits(text) {
  const amounts = [];
  const plain = String(text || "").normalize("NFC").replace(/[०-९]/g, d => d.charCodeAt(0) - 0x0966).replace(/[౦-౯]/g, d => d.charCodeAt(0) - 0x0C66);
  for (const match of plain.matchAll(/\d+(?:,\d+)*(?:\.\d+)?/g)) {
    let rest = plain.slice(match.index + match[0].length), size = 1;
    for (let unit; (unit = AMOUNT_UNITS.map(([value, pattern]) => [value, rest.match(pattern)]).find(([, found]) => found));) {
      size *= unit[0]; rest = rest.slice(unit[1][0].length);
    }
    if (size > 1) amounts.push({ digits: match[0].replace(/,/g, ""), size });
  }
  return amounts;
}
export function unitsMatch(source, translated) {
  const found = amountsWithUnits(translated);
  return amountsWithUnits(source).every(({ digits, size }) => {
    const same = found.filter(amount => amount.digits === digits);
    return !same.length || same.some(amount => amount.size === size);
  });
}
const INDIC_TRANSLATION_MODEL = "@cf/ai4bharat/indictrans2-en-indic-1B";
const INDIC_LANGUAGE_CODES = { te: "tel_Telu", hi: "hin_Deva" };
function mostlyInLanguage(text, lang) {
  const letters = Array.from(String(text || "")).filter(character => /\p{L}/u.test(character));
  if (letters.length < 8) return true;
  const script = lang === "hi" ? /[\u0900-\u097F]/ : /[\u0C00-\u0C7F]/;
  return letters.filter(character => script.test(character)).length / letters.length >= 0.25;
}
function isUsableTranslation(source, text, lang, keepSymbols) {
  const symbols = !keepSymbols || translationSymbols(source).sort().join("|") === translationSymbols(text).sort().join("|");
  // Under a third of the source length means that part of it was dropped.
  return Boolean(text) && text.length >= source.length / 3 && symbols && numbersMatch(source, text) && unitsMatch(source, text) && mostlyInLanguage(text, lang);
}
// Microsoft Translator is used first when the Worker has the secret
// AZURE_TRANSLATOR_KEY. Its free tier (F0) gives 2,000,000 characters a month
// and then refuses requests, without a charge. The daily share below keeps a
// busy week from using up the month; after it, Workers AI takes over.
// AZURE_TRANSLATOR_DAILY_CHARACTERS changes the share (for a paid tier), and
// AZURE_TRANSLATOR_REGION is needed only if the resource is not in "Global".
const AZURE_DAILY_CHARACTERS = 64000;
async function reserveAzureCharacters(env, count) {
  const limit = Number(env.AZURE_TRANSLATOR_DAILY_CHARACTERS) || AZURE_DAILY_CHARACTERS;
  if (count > limit) return false;
  await once("translation_usage", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS translation_usage (service_day TEXT PRIMARY KEY, characters INTEGER NOT NULL DEFAULT 0)").run());
  const day = "azure:" + new Date().toISOString().slice(0, 10);
  const saved = await env.DB.prepare("INSERT INTO translation_usage (service_day, characters) VALUES (?1, ?2) ON CONFLICT(service_day) DO UPDATE SET characters=characters+excluded.characters WHERE characters+excluded.characters<=?3").bind(day, count, limit).run();
  return Number(saved?.meta?.changes || 0) > 0;
}
// Returns "" when the service is not set up, has no characters left for today,
// or gave no correct translation. Throws when the service does not answer.
async function translateWithAzure(input, lang, env, keepSymbols, options) {
  if (!env?.AZURE_TRANSLATOR_KEY || !env.DB) return "";
  // A line stays whole, so the translator sees its context.
  const lines = input.split("\n").map(line => {
    const bullet = line.match(/^\s*(?:[•*-]\s+|\d+[.)]\s+|#+\s+)?/)[0];
    return { bullet, text: line.slice(bullet.length).trim() };
  });
  const sources = [...new Set(lines.map(line => line.text).filter(text => /\p{L}/u.test(text)))];
  const size = sources.reduce((total, text) => total + text.length, 0);
  if (!size || !await reserveAzureCharacters(env, size)) return "";
  const headers = { "Content-Type": "application/json", "Ocp-Apim-Subscription-Key": env.AZURE_TRANSLATOR_KEY };
  if (env.AZURE_TRANSLATOR_REGION) headers["Ocp-Apim-Subscription-Region"] = env.AZURE_TRANSLATOR_REGION;
  const translated = new Map();
  for (let start = 0; start < sources.length;) {
    const batch = [];
    for (let length = 0; start < sources.length && batch.length < 25 && (!batch.length || length + sources[start].length <= 5000); start++) {
      batch.push(sources[start]); length += sources[start].length;
    }
    const response = await fetch("https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en&to=" + lang, {
      method: "POST", headers, body: JSON.stringify(batch.map(Text => ({ Text }))), signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error("Microsoft Translator returned " + response.status + " " + (await response.text()).slice(0, 200));
    const output = await response.json();
    if (!Array.isArray(output) || output.length !== batch.length) throw new Error("Unexpected answer from Microsoft Translator");
    batch.forEach((source, index) => translated.set(source, String(output[index]?.translations?.[0]?.text || "").replace(/\s+/g, " ").trim()));
  }
  if (sources.some(source => !isUsableTranslation(source, translated.get(source), lang, keepSymbols))) {
    options.rejected = true;
    return "";
  }
  return lines.map(line => line.bullet + (translated.get(line.text) || line.text)).join("\n").trim();
}
// English to Telugu or Hindi with a small model made for Indian languages. It
// uses a fraction of the free daily Workers AI allowance that AI_MODEL needs.
// Each sentence is checked; only those that fail go to AI_MODEL. Returns "" when
// a complete, correct translation could not be made. Throws when the AI fails.
async function translateWithIndicModel(input, lang, env, keepSymbols) {
  if (typeof env?.AI?.run !== "function") throw new Error("Workers AI binding AI is missing");
  const lines = input.split("\n").map(line => {
    const bullet = line.match(/^\s*(?:[•*-]\s+|\d+[.)]\s+|#+\s+)?/)[0];
    return { bullet, sentences: splitSentences(line.slice(bullet.length)).flatMap(sentence => splitLongSentence(sentence)) };
  });
  const sources = [...new Set(lines.flatMap(line => line.sentences).filter(sentence => /\p{L}/u.test(sentence)))];
  const translated = new Map();
  for (let start = 0; start < sources.length;) {
    const batch = [];
    for (let size = 0; start < sources.length && batch.length < 16 && (!batch.length || size + sources[start].length <= 2500); start++) {
      batch.push(sources[start]); size += sources[start].length;
    }
    const result = await env.AI.run(INDIC_TRANSLATION_MODEL, { text: batch, target_language: INDIC_LANGUAGE_CODES[lang] });
    const output = result?.translations;
    if (!Array.isArray(output) || output.length !== batch.length) throw new Error("Unexpected answer from the Indian-language model");
    batch.forEach((source, index) => {
      const text = String(output[index] || "").replace(/\s+/g, " ").trim();
      if (isUsableTranslation(source, text, lang, keepSymbols)) translated.set(source, text);
    });
  }
  const failed = sources.filter(source => !translated.has(source));
  if (failed.length > Math.max(3, sources.length / 3)) return "";
  for (const source of failed) {
    const text = await translateWithLanguageModel(source, lang, "en", env);
    if (!text || !numbersMatch(source, text) || !unitsMatch(source, text)) return "";
    translated.set(source, text);
  }
  return lines.map(line => line.bullet + line.sentences.map(sentence => translated.get(sentence) || sentence).join(" ")).join("\n").trim();
}
// options.keepSymbols=false lets News write NSE or BUY in the reader's script.
// options.aiFailed is set to true when Workers AI itself gave no answer.
// options.azure=true uses Microsoft Translator first (News and posts, not the
// texts that visitors send to /translate). options.rejected is set to true when
// it answered, but the numbers or the language of its translation were wrong.
export async function translateTextToLanguage(value, targetLang, sourceLang = "en", env = null, options = {}) {
  const input = String(value || "");
  const plainText = !/https?:\/\/|\]\(|^\s*\|/m.test(input);
  if (input.trim() && sourceLang === "en" && INDIC_LANGUAGE_CODES[targetLang] && plainText) {
    if (options.azure) {
      try {
        const text = await translateWithAzure(input, targetLang, env, options.keepSymbols !== false, options);
        if (text) return text;
      } catch (error) { console.error("Microsoft Translator failed:", String(error?.message || error)); }
    }
    try {
      const text = await translateWithIndicModel(input, targetLang, env, options.keepSymbols !== false);
      if (text) return text;
    } catch (error) {
      lastTranslationError = String(error?.message || error);
      console.error("Indian-language model failed:", lastTranslationError);
      if (input.length > (options.fallbackLimit || Infinity)) options.aiFailed = true;
    }
    // A long text would use up AI_MODEL's allowance and be cut at its answer limit.
    if (input.length > (options.fallbackLimit || Infinity)) return "";
  }
  return translateWithLanguageModel(value, targetLang, sourceLang, env, options);
}
// The last error of the translation service, shown in Admin > Cron Health.
let lastTranslationError = "";
function translationWaitReason() {
  return "Waiting for the translation service" + (lastTranslationError ? ": " + lastTranslationError.slice(0, 200) : "");
}
async function translateWithLanguageModel(value, targetLang, sourceLang = "en", env = null, options = {}) {
  const input = String(value || "");
  if (!input.trim() || !["en", "te", "hi"].includes(targetLang)) return "";
  if (targetLang === "en" && sourceLang === "en") return input;
  if (!env?.AI || typeof env.AI.run !== "function") {
    console.error("Contextual translation unavailable: Workers AI binding AI is missing.");
    return "";
  }
  const protectedValues = [];
  const protectedInput = input.replace(new RegExp("https?:\\/\\/[^\\s)]+|" + NUMBER_PATTERN + "|" + MARKET_SYMBOL_PATTERN, "g"), token => {
    const marker = "ZXQPH" + String(protectedValues.length).padStart(5, "0") + "QXZ";
    protectedValues.push(token);
    return marker;
  });
  const chunks = [];
  let remaining = protectedInput;
  while (remaining.length) {
    if (remaining.length <= 6500) { chunks.push(remaining); break; }
    let cut = remaining.lastIndexOf("\n\n", 6500);
    if (cut < 1800) cut = remaining.lastIndexOf("\n", 6500);
    if (cut < 1800) cut = remaining.lastIndexOf(" ", 6500);
    if (cut < 1800) cut = 6500;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut);
  }
  const languageName = targetLang === "te" ? "Telugu" : targetLang === "hi" ? "Hindi" : "English";
  const sourceName = sourceLang === "auto" ? "the detected source language" : sourceLang === "en" ? "English" : sourceLang;
  const translated = [];
  for (const chunk of chunks) {
    try {
      const result = await env.AI.run(AI_MODEL, {
        messages: [
          { role: "system", content: "You are a professional native-language editor and translator for a trusted Indian news and knowledge publication. Translate meaning and context, not individual words. Produce fluent, natural, idiomatic " + languageName + " suitable for educated native readers. Never summarize, shorten, omit, reorder, simplify away, or add facts. Translate the complete supplied text faithfully. Preserve every paragraph, heading, bullet, numbered item, Markdown table, link, line break, date, number, currency amount, ticker, technical term and placeholder. Translate all ordinary English prose; retain proper names and standard technical symbols where appropriate. For Telugu, write polished, idiomatic newspaper Telugu with natural Telugu sentence order and grammar; do not produce literal word-for-word English syntax, and do not leave ordinary English phrases untranslated. Keep the original tone and factual nuance. Return only the complete translation, with no commentary or quotation marks." },
          { role: "user", content: "Translate the following complete content from " + sourceName + " into natural " + languageName + ". Preserve its full meaning and all details. Preserve every ZXQPH#####QXZ marker exactly as written so it can be restored after translation. Never output explanatory placeholder text.\n\nSOURCE TEXT:\n" + chunk }
        ],
        max_tokens: 4096,
        temperature: 0.1
      });
      let raw = result;
      for (let depth = 0; depth < 5 && raw && typeof raw === "object"; depth++) {
        const key = ["response", "output_text", "generated_text", "text", "content", "result"].find(name => raw[name] !== undefined && raw[name] !== null);
        if (!key) break;
        raw = raw[key];
      }
      const part = typeof raw === "string" ? raw.trim() : "";
      if (!part) return "";
      for (let index = 0; index < protectedValues.length; index++) {
        const marker = "ZXQPH" + String(index).padStart(5, "0") + "QXZ";
        if (part.includes(marker) !== chunk.includes(marker)) return "";
      }
      translated.push(part);
    } catch (error) {
      lastTranslationError = String(error?.message || error);
      console.error("Workers AI " + languageName + " translation failed:", lastTranslationError);
      options.aiFailed = true;
      return "";
    }
  }
  let output = translated.join("");
  for (let index = 0; index < protectedValues.length; index++) {
    const marker = "ZXQPH" + String(index).padStart(5, "0") + "QXZ";
    if (!output.includes(marker)) return "";
    output = output.replaceAll(marker, protectedValues[index]);
  }
  output = output.replace(/(?:NBKEEP|ZXQPH)(?:#+|\d+)?(?:TOKEN|QXZ)/gi, "").trim();
  if (/NBKEEP|ZXQPH/i.test(output)) return "";
  const letters = Array.from(output).filter(character => /\p{L}/u.test(character)).length;
  const expected = Array.from(output).filter(character => {
    const code = character.codePointAt(0);
    return targetLang === "hi" ? code >= 0x0900 && code <= 0x097F : code >= 0x0C00 && code <= 0x0C7F;
  }).length;
  if (targetLang !== "en" && letters >= 8 && expected / letters < 0.25) return "";
  return output.trim();
}
async function translateTextToTelugu(value, env = null) {
  return translateTextToLanguage(value, "te", "en", env);
}
async function fetchPibArticle(item, env) {
  const match = String(item.url || "").match(/[?&]PRID=(\d+)/i);
  if (!match) return null;
  const prid = match[1];
  // PIB's standard PressReleasePage endpoint returns 403 to Cloudflare Workers.
  // Use the public iframe release page format confirmed to open in a normal browser.
  const canonicalUrl = "https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=" + prid + "&reg=48&lang=1";
  const candidates = ["https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=" + prid + "&reg=48&lang=1"];
  let body = "";
  for (const articleUrl of candidates) {
    try {
      const response = await fetch(articleUrl, {
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        redirect: "follow",
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) continue;
      const html = await response.text();
      const extracted = htmlToPibText(html);
      if (extracted.length >= 100) { body = extracted; break; }
    } catch (error) {
      console.error("PIB iframe article fetch failed:", articleUrl, String(error));
    }
  }
  if (body.length < 100) return null;
  const title = String(item.title || "").trim().slice(0, 200);
  if (!title) return null;
  const cleanBody = cleanNewsText(body);
  return {
    prid, canonicalUrl, title: cleanNewsTitle(title), body: cleanBody,
    titleKey: normalizeNewsTitle(cleanNewsTitle(title)),
    publishedAt: item.published_at || new Date().toISOString()
  };
}
// PIB releases are long and official in tone. They are written again in simple
// words, with a link to the full release. They cost the most AI, so only this many are published a day, spread over the day, to stay inside the
// free Workers AI allowance.
const PIB_DAILY_LIMIT = 20;
const PIB_MAX_LENGTH = 9000;
export async function syncPibNews(env, now = Date.now()) {
  await ensurePibNewsSchema(env);
  await ensureTradeStatusSchema(env); // adds posts.news_translations, read below
  const feedUrl = "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3&reg=3";
  const response = await fetch(feedUrl, {
    headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) throw new Error("PIB RSS returned " + response.status);
  const xml = await response.text();
  const items = [];
  for (const match of [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 20)) {
    const title = cleanNewsTitle(rssField(match[1], "title")).slice(0, 200);
    let url;
    try { url = new URL(rssField(match[1], "link")); } catch { continue; }
    const prid = url.searchParams.get("PRID") || "";
    if (!title || !["pib.gov.in", "www.pib.gov.in"].includes(url.hostname) || !/^\d+$/.test(prid)) continue;
    items.push({ prid, title, key: "pib:" + prid, titleKey: normalizeNewsTitle(title) });
  }
  const outcome = { published: 0, checked: items.length, completed_at: new Date(now).toISOString() };
  if (!items.length) return { ...outcome, status: "waiting", reason: "The PIB feed is empty" };
  const known = await env.DB.prepare("SELECT prid FROM pib_news_registry WHERE prid IN (" + items.map(() => "?").join(",") + ")").bind(...items.map(item => item.prid)).all();
  const knownIds = new Set((known.results || []).map(row => row.prid));
  let fresh = items.filter(item => !knownIds.has(item.prid));
  if (!fresh.length) return { ...outcome, status: "waiting", reason: "No new PIB releases" };

  // One read of the recent headlines serves both the daily limit and the duplicate check.
  const recent = (await env.DB.prepare(
    "SELECT slug, COALESCE(json_extract(news_translations,'$.source_title'),title) AS title, created_at FROM posts WHERE category='news' AND status='published' AND created_at>=? ORDER BY created_at DESC LIMIT 300"
  ).bind(new Date(now - 86400000).toISOString().slice(0, 19).replace("T", " ")).all()).results || [];
  const today = new Date(now).toISOString().slice(0, 10);
  const publishedToday = recent.filter(row => String(row.slug).startsWith("pib-") && String(row.created_at).startsWith(today)).length;
  const allowedSoFar = Math.min(PIB_DAILY_LIMIT, 1 + Math.floor((now % 86400000) / 86400000 * PIB_DAILY_LIMIT));
  if (publishedToday >= allowedSoFar) return { ...outcome, status: "waiting", reason: "Enough PIB releases for this time of the day" };
  const recentKeys = new Set(recent.map(row => normalizeNewsTitle(row.title)));
  const attempts = await readNewsAttempts(env, fresh.map(item => item.key));
  fresh = fresh.filter(item => !recentKeys.has(item.titleKey) && (attempts.get(item.key)?.attempts || 0) < NEWS_MAX_ATTEMPTS)
    .sort((a, b) => attempts.turn(a.key) - attempts.turn(b.key));

  // One release a run. Pages that cannot be used are passed over, three at most.
  for (const item of fresh.slice(0, 3)) {
    const canonicalUrl = "https://www.pib.gov.in/PressReleasePage.aspx?PRID=" + item.prid + "&lang=1";
    const article = await fetchPibArticle({ title: item.title, url: canonicalUrl }, env);
    if (!article) { await countNewsAttempt(env, item.key); continue; }
    const letters = (article.body.match(/\p{L}/gu) || []).length, latin = (article.body.match(/[A-Za-z]/g) || []).length;
    if (article.body.length > PIB_MAX_LENGTH || latin < letters * 0.8) { await countNewsAttempt(env, item.key, NEWS_MAX_ATTEMPTS); continue; }
    const result = await publishTranslatedNews(env, {
      slug: "pib-" + item.prid, title: article.title, body: article.body, key: item.key, domains: ["pib.gov.in"],
      registrySql: "INSERT OR IGNORE INTO pib_news_registry (post_id, prid, canonical_url, title_key) SELECT id, ?, ?, ? FROM posts WHERE slug=?",
      registryArgs: [item.prid, canonicalUrl, item.titleKey]
    });
    if (result.published) return { ...outcome, published: 1, slug: "pib-" + item.prid };
    if (result.aiFailed) return { ...outcome, status: "waiting", reason: translationWaitReason() };
  }
  return { ...outcome, status: "waiting", reason: "No PIB release was ready" };
}
// News appears only when its Telugu and Hindi are ready. Items that could not be
// translated are tried again later, and given up after NEWS_MAX_ATTEMPTS.
const NEWS_MAX_ATTEMPTS = 3;
async function ensureNewsAttemptsSchema(env) {
  await once("news_translation_attempts", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS news_translation_attempts (item_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, ai_failures INTEGER NOT NULL DEFAULT 0, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run());
}
async function readNewsAttempts(env, keys) {
  await ensureNewsAttemptsSchema(env);
  const attempts = new Map();
  attempts.turn = key => { const row = attempts.get(key); return row ? row.attempts * 1000 + row.failures : 0; };
  for (let i = 0; i < keys.length; i += 80) {
    const batch = keys.slice(i, i + 80);
    const rows = await env.DB.prepare("SELECT item_key, attempts, ai_failures FROM news_translation_attempts WHERE item_key IN (" + batch.map(() => "?").join(",") + ")").bind(...batch).all();
    for (const row of rows.results || []) attempts.set(row.item_key, { attempts: Number(row.attempts), failures: Number(row.ai_failures) });
  }
  return attempts;
}
// A failed translation counts against the item. When the AI gave no answer (the
// daily allowance is used up) the item only moves behind the others.
async function countNewsAttempt(env, key, attempts = 1, aiFailures = 0) {
  await ensureNewsAttemptsSchema(env);
  await env.DB.prepare("INSERT INTO news_translation_attempts (item_key, attempts, ai_failures) VALUES (?, ?, ?) ON CONFLICT(item_key) DO UPDATE SET attempts=attempts+excluded.attempts, ai_failures=ai_failures+excluded.ai_failures, updated_at=CURRENT_TIMESTAMP").bind(key, attempts, aiFailures).run();
}
async function translateNews(env, title, body) {
  const options = { azure: true, keepSymbols: false, fallbackLimit: 1500 }, translations = {};
  for (const lang of ["te", "hi"]) {
    // The body first: it is the harder one, so a failure costs the least.
    const translatedBody = await translateTextToLanguage(body, lang, "en", env, options);
    const translatedTitle = translatedBody && await translateTextToLanguage(title, lang, "en", env, options);
    const source = title + "\n" + body, translated = translatedTitle + "\n" + translatedBody;
    if (!translatedTitle || !numbersMatch(source, translated) || !unitsMatch(source, translated)) {
      // A rejected answer counts as an attempt, so one item cannot use up the characters.
      return { translations: null, aiFailed: Boolean(options.aiFailed && !options.rejected) };
    }
    translations[lang] = { title: translatedTitle, body: translatedBody };
  }
  return { translations, aiFailed: false };
}
async function saveNewsTranslationStatements(env, slug, title, body, translations, sourceTitle = "") {
  await ensurePostTranslationsSchema(env);
  await ensureTradeStatusSchema(env);
  const hash = await sha256(postTranslationHashInput(splitPostTranslationSource({ title, body })));
  // A copy inside the post itself: the News page then reads one row for each
  // post, not three. post_translations_v2 still serves notifications.
  const copy = env.DB.prepare("UPDATE posts SET news_translations=? WHERE slug=?").bind(JSON.stringify({ hash, ...translations, ...(sourceTitle ? { source_title: sourceTitle } : {}) }), slug);
  return [copy, ...Object.entries(translations).map(([lang, text]) => env.DB.prepare(
    "INSERT INTO post_translations_v2 (post_id,lang,title,body,source_hash,updated_at) SELECT id,?,?,?,?,CURRENT_TIMESTAMP FROM posts WHERE slug=? ON CONFLICT(post_id,lang) DO UPDATE SET title=excluded.title,body=excluded.body,source_hash=excluded.source_hash,updated_at=CURRENT_TIMESTAMP"
  ).bind(lang, text.title, text.body, hash, slug))];
}
// Writes the item again in simple words and translates it, then saves the post,
// its source and both translations together, so a reader never meets a news item
// without its Telugu and Hindi. rewrite=false is for text that is already simple.
async function publishTranslatedNews(env, { slug, title, body, key, registrySql, registryArgs, domains = [], rewrite = true }) {
  if (await env.DB.prepare("SELECT id FROM posts WHERE slug=? LIMIT 1").bind(slug).first()) return { published: false, duplicate: true };
  // The publisher's own headline is kept with the post, unseen by readers: the
  // same story from another publisher is recognised by it.
  const sourceTitle = title;
  if (rewrite) {
    const simple = await rewriteNews(env, { title, body, domains });
    if (!simple.title) {
      if (simple.problem) console.warn("News item not used:", slug, simple.problem);
      await countNewsAttempt(env, key, simple.aiFailed ? 0 : 1, simple.aiFailed ? 1 : 0);
      return { published: false, aiFailed: Boolean(simple.aiFailed) };
    }
    ({ title, body } = simple);
  }
  const { translations, aiFailed } = await translateNews(env, title, body);
  if (!translations) {
    await countNewsAttempt(env, key, aiFailed ? 0 : 1, aiFailed ? 1 : 0);
    return { published: false, aiFailed };
  }
  await env.DB.batch([
    env.DB.prepare("INSERT INTO posts (slug,title,body,category,status,parent_post_id,created_at) VALUES (?,?,?,'news','published',NULL,CURRENT_TIMESTAMP)").bind(slug, title, body),
    env.DB.prepare(registrySql).bind(...registryArgs, slug),
    ...await saveNewsTranslationStatements(env, slug, title, body, translations, sourceTitle)
  ]);
  return { published: true, title };
}

// ---- News in simple words ----
// Every news item is written again in new, easy words (a child of 10 should
// understand it) before it is translated. The publisher is not named in the
// article; the page shows one small source line at the end. The rewritten text
// is checked against the original, and an item that fails is not published.
// Gemma 4 writes well and is cheap (about 9 neurons an item); its thinking step is
// switched off, as it would cost more than the article. Llama is the reserve.
const NEWS_REWRITE_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const NEWS_REWRITE_RESERVE_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
const NEWS_SOURCE_ALIASES = {
  "bloomberg.com":["Bloomberg"],"wsj.com":["The Wall Street Journal","Wall Street Journal","WSJ"],"cnbc.com":["CNBC"],"ft.com":["Financial Times","FT"],
  "moneycontrol.com":["Moneycontrol"],"ndtvprofit.com":["NDTV Profit","NDTV"],"business-standard.com":["Business Standard"],
  "coindesk.com":["CoinDesk"],"cointelegraph.com":["Cointelegraph"],"kitco.com":["Kitco NewsWire","Kitco News","Kitco"],
  "bbc.co.uk":["BBC News","BBC"],"bbc.com":["BBC News","BBC"],"dw.com":["Deutsche Welle","DW"],"aljazeera.com":["Al Jazeera"],
  "indiatoday.in":["India Today"],"khaleejtimes.com":["Khaleej Times","KT"],"pib.gov.in":["Press Information Bureau","PIB"]
};
function newsSourceAliases(domains) {
  const names = [];
  for (const domain of domains || []) {
    const clean = String(domain || "").toLowerCase().replace(/^www\./, "");
    const known = Object.keys(NEWS_SOURCE_ALIASES).find(item => clean === item || clean.endsWith("." + item));
    if (known) names.push(...NEWS_SOURCE_ALIASES[known]);
  }
  return [...new Set(names)];
}
function aliasPattern(aliases, before = "", after = "", flags = "g") {
  return new RegExp(before + "(?<![\\p{L}\\p{N}])(?:" + aliases.map(name => name.replace(/ /g, "\\s+")).join("|") + ")(?![\\p{L}\\p{N}])" + after, flags + "u");
}
// "(Kitco NewsWire) - Gold rose", "Gold rises – Kitco PM Report", "told CNBC".
export function removeSourceMentions(value, domains) {
  const aliases = newsSourceAliases(domains);
  let text = String(value || "");
  if (!aliases.length) return text;
  text = text.replace(aliasPattern(aliases, "^\\s*[(\\[]?\\s*", "[^)\\]\\n]{0,20}[)\\]]\\s*[-–—:]*\\s*", "gm"), "")
    .replace(aliasPattern(aliases, "\\s+[-–—|]\\s+", "[^.!?\\n]{0,24}$", "gm"), "")
    .replace(aliasPattern(aliases, ",?\\s+(?:according to|as reported by|reported by)\\s+"), "")
    .replace(aliasPattern(aliases, "\\b(told|tells)\\s+"), (_, verb) => verb === "told" ? "said" : "says")
    .replace(aliasPattern(aliases, "\\s+(?:in an interview (?:with|to)|speaking to|in comments to)\\s+"), "");
  return text.replace(/[ \t]{2,}/g, " ").trim();
}
// "$11M", "$7.3bn" and "$50K" in full, so that the unit can be read and checked.
export function spellOutUnits(value) {
  const words = { k: "thousand", m: "million", mn: "million", b: "billion", bn: "billion", t: "trillion", tn: "trillion" };
  return String(value || "").replace(/([$€£₹]\s?\d[\d,]*(?:\.\d+)?)\s?(K|M|B|T|mn|bn|tn)(?![\p{L}\p{N}])/gu, (_, amount, unit) => amount + " " + words[unit.toLowerCase()])
    .replace(/(?<![\p{L}\p{N}])(\d[\d,]*(?:\.\d+)?)\s?(mn|bn|tn)(?![\p{L}\p{N}])/gu, (_, amount, unit) => amount + " " + words[unit]);
}
const SMALL_NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NEWS_CURRENCIES = [["rupees", /₹|\brs\b|\binr\b|rupee/i], ["dollars", /\$|\busd\b|dollar/i], ["euros", /€|\beuros?\b/i], ["pounds", /£|\bpounds?\b|sterling/i], ["dirhams", /\bdhs?\.?\s?\d|\baed\b|dirham/i]];
// Meanings given to the writer, so that it does not have to invent them.
const NEWS_WORD_MEANINGS = [
  [/\bbitcoin\b/i, "Bitcoin", "a kind of digital money that exists only on computers"],
  [/\b(?:crypto|cryptocurrenc(?:y|ies))\b/i, "cryptocurrency", "digital money that exists only on computers"],
  [/\bETFs?\b/, "ETF", "a fund that many people put money into together"],
  [/\bhedge funds?\b/i, "hedge fund", "a company that invests money for rich people and big groups"],
  [/\binflation\b/i, "inflation", "when prices of everyday things go up"],
  [/\binterest rates?\b/i, "interest rate", "the extra money paid when you borrow"],
  [/\btariffs?\b/i, "tariff", "a tax on goods that come from another country"],
  [/\bbankrupt(?:cy)?\b/i, "bankrupt", "not able to pay back the money it owes"],
  [/\bsanctions\b/i, "sanctions", "punishments that stop trade with a country"],
  [/\bcasualt(?:y|ies)\b/i, "casualties", "people who were hurt or killed"],
  [/\bceasefire\b/i, "ceasefire", "when both sides agree to stop fighting"],
  [/\bmemorand(?:um|a) of understanding\b|\bMoUs?\b/i, "memorandum of understanding", "a written promise to work together"],
  [/\bGDP\b/, "GDP", "the value of everything a country makes in a year"],
  [/\bIPO\b/, "IPO", "when a company sells its shares to the public for the first time"],
  [/\bsubsid(?:y|ies)\b/i, "subsidy", "money the government gives to make something cheaper"],
  [/\brepo rate\b/i, "repo rate", "the interest rate at which the central bank lends to banks"]
];
const NEWS_NAMES_ALWAYS_ALLOWED = new Set(("i us usa uk uae eu un united states america american kingdom arab emirates european union nations india indian " +
  "reserve bank monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december " +
  "mr mrs ms dr rs am pm bitcoin etf etfs gdp ipo new year middle east").split(" "));
const plainWords = value => String(value || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
// Says what is wrong with a rewritten item, or "" when it can be published.
export function newsRewriteProblem(source, rewritten, domains = []) {
  // "12.26am" and "12:26 AM" are the same time, not a decimal number.
  const splitTimes = value => String(value || "").replace(/(?<![\d.,])(\d{1,2})[.:](\d{2})(?=\s*(?:[ap]\.?m\b|IST\b))/gi, "$1 $2");
  source = splitTimes(source);
  const text = splitTimes(rewritten);
  const aliases = newsSourceAliases(domains);
  if (aliases.length && aliasPattern(aliases).test(text)) return "it names the news company " + text.match(aliasPattern(aliases))[0];
  if (/\b(?:this article|the article|this report says|news agency|10[- ]year[- ]old|rewritten|original text)\b/i.test(text)) return "it talks about the article itself";
  // Numbers: nothing new, and the same unit as in the original.
  const numbers = value => (String(value || "").match(/\d+(?:,\d+)*(?:\.\d+)?/g) || []).map(number => String(Number(number.replace(/,/g, ""))));
  const known = new Set(numbers(source));
  for (const word of plainWords(source)) { const at = SMALL_NUMBER_WORDS.indexOf(word); if (at >= 0) known.add(String(at)); }
  const sourceAmounts = amountsWithUnits(source), textAmounts = amountsWithUnits(text);
  for (const { digits, size } of sourceAmounts) known.add(String(Math.round(Number(digits) * size)));
  const wrongNumber = numbers(text).find(number => !known.has(number));
  if (wrongNumber) return "the number " + wrongNumber + " is not in the original";
  const wrongWord = plainWords(text).find(word => SMALL_NUMBER_WORDS.indexOf(word) > 2 && !known.has(String(SMALL_NUMBER_WORDS.indexOf(word))));
  if (wrongWord) return "the number " + wrongWord + " is not in the original";
  const sameAmount = (a, b) => Number(a.digits) * a.size === Number(b.digits) * b.size;
  const plainAmounts = numbers(source).map(number => ({ digits: number, size: 1 }));
  const wrongUnit = textAmounts.find(amount => ![...sourceAmounts, ...plainAmounts].some(other => sameAmount(amount, other)));
  if (wrongUnit) return "the amount " + wrongUnit.digits + " has another unit in the original";
  const unitless = sourceAmounts.find(({ digits }) => numbers(text).includes(String(Number(digits))) && !textAmounts.some(amount => Number(amount.digits) === Number(digits)) && !plainAmounts.filter(item => Number(item.digits) === Number(digits))[1]);
  if (unitless) return "the amount " + unitless.digits + " lost its unit";
  const percents = value => new Set((String(value || "").match(/\d+(?:,\d+)*(?:\.\d+)?(?=\s*(?:%|per ?cent))/gi) || []).map(number => String(Number(number.replace(/,/g, "")))));
  const sourcePercents = percents(source), wrongPercent = [...percents(text)].find(number => !sourcePercents.has(number));
  if (wrongPercent) return wrongPercent + "% is not in the original";
  const currency = NEWS_CURRENCIES.find(([, pattern]) => pattern.test(text) && !pattern.test(source));
  if (currency) return "the original does not speak of " + currency[0];
  // Something that is only alleged must not become a fact.
  if (/\balleged(?:ly)?\b/i.test(source) && !/\b(?:alleged(?:ly)?|accused of|said to|claim(?:s|ed)?|may have|might have|police (?:say|said|think|believe)|according to)\b/i.test(text)) return "the original says alleged, which means that it is not proven; say so";
  // Names: a capital letter inside a sentence must come from the original.
  const sourceWords = new Set(plainWords(source));
  const starts = new Set([...sourceWords].filter(word => word.length >= 4).map(word => word.slice(0, 4)));
  for (const sentence of text.split(/\n+/).flatMap(splitSentences)) {
    for (const match of [...sentence.matchAll(/(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}]*/gu)].filter(match => match.index > 1)) {
      const [word] = plainWords(match[0]);
      if (word && !sourceWords.has(word) && !sourceWords.has(word + "s") && !starts.has(word.slice(0, 4)) && !NEWS_NAMES_ALWAYS_ALLOWED.has(word)) return "the name " + match[0] + " is not in the original";
    }
  }
  return "";
}
// The longest run of words that stands in both texts. (Not checked for PIB, whose
// releases may be reprinted freely.)
export function longestSharedRun(source, text) {
  const a = plainWords(source), b = plainWords(text);
  let best = 0, row = new Uint16Array(b.length + 1);
  for (const word of a) {
    const next = new Uint16Array(b.length + 1);
    for (let i = 0; i < b.length; i++) if (b[i] === word) { next[i + 1] = row[i] + 1; if (next[i + 1] > best) best = next[i + 1]; }
    row = next;
  }
  return best;
}
const NEWS_STYLE = "Use short sentences of at most 15 words and everyday words that a child of 10 knows. Use your own words, in a new sentence order; never copy a phrase of the original. Write calmly and naturally, as a teacher explains the news to a class.";
const NEWS_FACTS = "Use only facts from the original. Do not add causes, opinions, lessons, questions, greetings or guesses. Keep every name, number, date and currency exactly as given; you may leave out small details. If something is only claimed, planned or possible, say so.";
// "Copper Prices Rise In London" and "COPPER PRICES RISE" as a normal sentence;
// words keep the capitals that they have in the original text.
// The new article shows best how a word is written; the original comes second.
const ORDINARY_WORDS_IN_NAMES = /^(?:new|year|middle|east|reserve|bank|united|states|union|nations|kingdom|may|march|us|i)$/;
export function headlineCase(title, sourceBody, newBody = "") {
  const spelling = new Map(), inArticle = new Map();
  for (const sentence of splitSentences(newBody)) {
    for (const word of (sentence.match(/[\p{L}\p{N}]+/gu) || []).slice(1)) if (!inArticle.has(word.toLowerCase())) inArticle.set(word.toLowerCase(), word);
  }
  for (const word of String(sourceBody || "").match(/[\p{L}\p{N}]+/gu) || []) {
    const key = word.toLowerCase();
    if (!spelling.has(key) || word === key) spelling.set(key, word);
  }
  const words = String(sourceBody || "").match(/[\p{L}\p{N}]+/gu) || [];
  const namePairs = new Set(words.slice(1).map((word, i) => words[i] + " " + word).filter(pair => /^\p{Lu}.* \p{Lu}/u.test(pair)));
  let first = true, previous = "";
  return String(title || "").replace(/[\p{L}\p{N}]+/gu, word => {
    // "Binance Wallet" is a name, although "wallet" is also an ordinary word.
    const inName = namePairs.has(previous + " " + word);
    previous = word;
    const small = /^(?:a|an|the|in|on|of|to|for|and|or|at|by|as|with|from|after)$/i.test(word) ? word.toLowerCase() : "";
    const known = small || (inName ? word : inArticle.get(word.toLowerCase()) || spelling.get(word.toLowerCase()));
    const plain = known || (NEWS_NAMES_ALWAYS_ALLOWED.has(word.toLowerCase()) && (word === "US" || !ORDINARY_WORDS_IN_NAMES.test(word.toLowerCase())) ? word : word.toLowerCase());
    const shown = first ? plain[0].toUpperCase() + plain.slice(1) : plain;
    first = false;
    return shown;
  });
}
function parseNewsRewrite(value) {
  const text = String(value || "").replace(/\*\*|^#+\s*/gm, "").replace(/\r/g, "").trim();
  // The small model often leaves out the labels: the first line is the headline.
  const match = text.match(/^(?:(?:TITLE|HEADLINE)\s*:\s*)?(.+?)\s*\n+\s*(?:(?:ARTICLE|BODY)\s*:\s*)?([\s\S]+)$/i);
  if (!match || match[1].length > 160) return null;
  const title = match[1].replace(/^["“]|["”]$/g, "").replace(/\.$/, "").trim();
  const paragraphs = match[2].split(/\n+/).map(line => line.replace(/^\s*[•*-]\s+/, "").trim()).filter(Boolean);
  // An answer that was cut off ends at its last whole sentence.
  const last = paragraphs.at(-1) || "";
  if (!/[.!?]["”’)]*$/.test(last)) {
    const whole = splitSentences(last).filter(sentence => /[.!?]["”’)]*$/.test(sentence));
    paragraphs.splice(-1, 1, ...(whole.length ? [whole.join(" ")] : []));
  }
  return title && paragraphs.length ? { title, body: paragraphs.join("\n\n") } : null;
}
// Returns { title, body }, or { aiFailed: true } when Workers AI gave no answer,
// or { problem } when its answers could not be used.
export async function rewriteNews(env, { title, body, domains = [] }) {
  const sourceTitle = spellOutUnits(removeSourceMentions(title, domains)), sourceBody = spellOutUnits(removeSourceMentions(body, domains));
  const source = sourceTitle + "\n" + sourceBody;
  const long = sourceBody.length > 1200;
  const headlineOnly = normalizeNewsTitle(sourceBody) === normalizeNewsTitle(sourceTitle);
  const meanings = NEWS_WORD_MEANINGS.filter(([pattern]) => pattern.test(source)).slice(0, 2);
  const size = long ? "Write 8 to 12 sentences in 3 or 4 short paragraphs. Tell what happened first, then the most important points and how people are affected. Leave out lists of guests and officials."
    : headlineOnly ? "Only the headline is known, so write 1 or 2 sentences and nothing that it does not say."
    : "Write " + (sourceBody.length < 220 ? "2 or 3" : "3 to 5") + " sentences in one paragraph.";
  const messages = [
    { role: "system", content: "You write the news for children. " + NEWS_STYLE + " " + NEWS_FACTS + " Never name a newspaper, website, news agency or reporter, and do not use direct quotes. Answer in exactly this form:\nTITLE: a short, clear headline\nARTICLE:\nthe article" },
    { role: "user", content: size + (meanings.length ? "\nExplain in a few words: " + meanings.map(([, word, meaning]) => word + " = " + meaning).join("; ") + "." : "") + "\n\nORIGINAL HEADLINE: " + sourceTitle + "\nORIGINAL TEXT:\n" + sourceBody }
  ];
  let problem = "", model = NEWS_REWRITE_MODEL;
  for (let attempt = 0; attempt < 2; attempt++) {
    let answer;
    try {
      const limit = long ? 900 : 400;
      const result = await env.AI.run(model, { messages, temperature: attempt ? 0.5 : 0.3, ...(model === NEWS_REWRITE_MODEL
        ? { max_completion_tokens: limit, chat_template_kwargs: { enable_thinking: false } } : { max_tokens: limit }) });
      answer = typeof result === "string" ? result : result?.choices?.[0]?.message?.content ?? result?.response;
      if (!String(answer || "").trim()) throw new Error("The news writer gave an empty answer");
    } catch (error) {
      lastTranslationError = String(error?.message || error);
      console.error("News rewriting failed:", lastTranslationError);
      // 4006: the free daily allowance is used up, so another model cannot answer either.
      if (attempt || model !== NEWS_REWRITE_MODEL || /4006|daily free allocation/i.test(lastTranslationError)) return { aiFailed: true };
      model = NEWS_REWRITE_RESERVE_MODEL;
      continue;
    }
    const rewritten = parseNewsRewrite(answer);
    if (!rewritten) { problem = "the answer was not in the asked form"; continue; }
    rewritten.title = headlineCase(rewritten.title, sourceBody + "\n" + sourceTitle + "\n" + rewritten.body, rewritten.body);
    const text = rewritten.title + "\n" + rewritten.body;
    problem = newsRewriteProblem(source + "\n" + meanings.map(([, word, meaning]) => word + " " + meaning).join(" "), text, domains);
    if (!problem && !headlineOnly && !domains.includes("pib.gov.in") && longestSharedRun(sourceBody, rewritten.body) > 9) problem = "a sentence is copied from the original";
    if (!problem) return { title: cleanNewsTitle(rewritten.title).slice(0, 220), body: cleanNewsText(rewritten.body) };
    messages.splice(2, 2, { role: "assistant", content: String(answer).slice(0, 4000) }, { role: "user", content: "Write it again and correct this: " + problem + ". Use the same form." });
  }
  return { problem };
}

// GLOBAL NEWS: corroborated international news briefs.

// "YYYY-MM-DD HH:MM:SS" (UTC), the format SQLite's CURRENT_TIMESTAMP stores.
// Comparing created_at directly against this string lets D1 use the
// created_at indexes; wrapping the column in datetime() forces a full scan.
function d1Timestamp(date) {
  return new Date(date).toISOString().slice(0, 19).replace("T", " ");
}
export function d1DaysAgo(days) {
  return d1Timestamp(Date.now() - days * 86400000);
}
// Source URLs already used for Global News, one row per URL. The 5-minute sync
// looks up only the URLs it is about to consider, instead of loading three
// days of registry rows on every run.
let globalNewsSeenUrlsReady = false;
export async function ensureGlobalNewsSeenUrls(env) {
  if (globalNewsSeenUrlsReady) return;
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS global_news_seen_urls (url TEXT PRIMARY KEY, created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_global_news_seen_urls_created ON global_news_seen_urls(created_at)").run();
  const any = await env.DB.prepare("SELECT 1 AS found FROM global_news_seen_urls LIMIT 1").first();
  // One-time fill from the existing registry, so no recent story repeats.
  if (!any) await env.DB.prepare("INSERT OR IGNORE INTO global_news_seen_urls (url, created_at) SELECT j.value, g.created_at FROM global_news_registry g, json_each(g.source_urls_json) j WHERE g.created_at >= ?").bind(d1DaysAgo(NEWS_ARCHIVE_DAYS)).run();
  globalNewsSeenUrlsReady = true;
}
export async function findSeenGlobalNewsUrls(env, urls) {
  const seen = new Set();
  const unique = [...new Set(urls.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 90) {
    const batch = unique.slice(i, i + 90);
    const rows = await env.DB.prepare("SELECT url FROM global_news_seen_urls WHERE url IN (" + batch.map(() => "?").join(",") + ")").bind(...batch).all();
    for (const row of rows.results || []) seen.add(row.url);
  }
  return seen;
}
async function rememberGlobalNewsUrls(env, urls) {
  for (const url of [...new Set(urls.filter(Boolean))]) {
    await env.DB.prepare("INSERT OR IGNORE INTO global_news_seen_urls (url) VALUES (?)").bind(url).run();
  }
}
async function ensureGlobalNewsSchema(env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS global_news_registry (story_key TEXT PRIMARY KEY, post_id INTEGER NOT NULL UNIQUE, source_urls_json TEXT NOT NULL DEFAULT '[]', source_domains_json TEXT NOT NULL DEFAULT '[]', title_te TEXT DEFAULT '', body_te TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS global_news_ai_usage (utc_date TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS global_news_api_state (id INTEGER PRIMARY KEY CHECK (id = 1), consecutive_429 INTEGER NOT NULL DEFAULT 0, next_allowed_at TEXT, last_status INTEGER, last_error TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS global_news_rss_state (id INTEGER PRIMARY KEY CHECK (id = 1), last_attempt_at TEXT, last_result TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
}
function newsDomainLabel(domain) {
  const d=String(domain||"").toLowerCase().replace(/^www\./,"");
  const labels={"bbc.com":"BBC News","bbc.co.uk":"BBC News","aljazeera.com":"Al Jazeera","dw.com":"Deutsche Welle","france24.com":"France 24","theguardian.com":"The Guardian","apnews.com":"AP News","reuters.com":"Reuters","npr.org":"NPR","abcnews.go.com":"ABC News","cbsnews.com":"CBS News","sky.com":"Sky News","nytimes.com":"The New York Times","washingtonpost.com":"The Washington Post","coindesk.com":"CoinDesk","cointelegraph.com":"Cointelegraph","kitco.com":"Kitco","cnbc.com":"CNBC","ft.com":"Financial Times","bloomberg.com":"Bloomberg","wsj.com":"The Wall Street Journal"};
  return labels[d] || d;
}
function newsTitleSimilarity(a,b) {
  const words=v=>new Set(normalizeNewsTitle(v).split(" ").filter(x=>x.length>2));
  const x=words(a),y=words(b);
  if(!x.size||!y.size)return 0;
  let common=0;for(const w of x)if(y.has(w))common++;
  return common/Math.min(x.size,y.size);
}
function cleanRssText(value) {
  return decodeHtmlEntities(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ([,.;:!?])(?=\s|$)/g, "$1").trim();
}
// Publishers' feeds stop in the middle of a sentence. Show only whole sentences.
export function endAtSentence(value, limit) {
  const text = String(value || "").trim();
  const finished = /[.!?…।]["'”’)\]]*$/;
  if (text.length <= limit && finished.test(text) && !/(?:\.\.\.|…)$/.test(text)) return text;
  // A short line without a full stop is a complete caption, not a cut-off article.
  if (text.length < 400 && !/(?:\.\.\.|…)$/.test(text)) return text ? text.replace(/[\s,;:–—-]+$/, "") + "." : "";
  const whole = splitSentences(text.slice(0, limit)).filter((sentence, index, all) => index < all.length - 1 || (text.length <= limit && finished.test(sentence) && !/(?:\.\.\.|…)$/.test(sentence)));
  if (whole.length) return whole.join(" ");
  return text.slice(0, limit).replace(/(?:\.\.\.|…)$/, "").replace(/\s+\S*$/, "").replace(/[\s,;:–—-]+$/, "") + "…";
}
// The opening sentences of an article that a feed carries in full.
export function newsExcerpt(value, limit) {
  const text = cleanNewsText(cleanRssText(value)).replace(/^\[\s*Editor['’]s Note[^\]]*\]\s*/i, "");
  let excerpt = "";
  for (const sentence of splitSentences(text)) {
    if (excerpt && excerpt.length + sentence.length + 1 > limit) break;
    excerpt = excerpt ? excerpt + " " + sentence : sentence;
  }
  return endAtSentence(excerpt, Math.max(limit, 600));
}
async function fetchGlobalRssHeadlines(env) {
  await env.DB.prepare("INSERT OR IGNORE INTO global_news_rss_state (id,last_attempt_at,last_result) VALUES (1,NULL,NULL)").run();
  const state=await env.DB.prepare("SELECT last_attempt_at FROM global_news_rss_state WHERE id=1").first();
  const lastAttempt=Date.parse(state?.last_attempt_at||"")||0;
  // Supplement feeds every 5 minutes to match the Global News polling cadence.
  if(lastAttempt && Date.now()-lastAttempt<5*60*1000) return {status:"waiting",articles:[],feeds_ok:0};
  await env.DB.prepare("UPDATE global_news_rss_state SET last_attempt_at=?,last_result='fetching',updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(new Date().toISOString()).run();
  const feeds=[
    // Indian national and financial coverage. Keep every item in the same News feed.
    {url:"https://www.indiatoday.in/rss/1206578",host:"www.indiatoday.in",region:"india"},
    {url:"https://www.business-standard.com/rss/india-news-216.rss",host:"www.business-standard.com",region:"india"},
    {url:"https://www.moneycontrol.com/rss/latestnews.xml",host:"www.moneycontrol.com",region:"india"},
    {url:"https://www.ndtvprofit.com/stories.rss",host:"www.ndtvprofit.com",region:"india"},
    {url:"https://www.business-standard.com/rss/latest.rss",host:"www.business-standard.com",region:"india"},
    {url:"https://www.business-standard.com/rss/finance-103.rss",host:"www.business-standard.com",region:"india"},
    {url:"https://www.business-standard.com/rss/markets-106.rss",host:"www.business-standard.com",region:"india"},
    // UAE news. The feed carries whole articles; only the opening is used (excerpt).
    {url:"https://www.khaleejtimes.com/api/v1/collections/uae.rss",host:"www.khaleejtimes.com",region:"uae",excerpt:400},
    {url:"https://www.khaleejtimes.com/api/v1/collections/business.rss",host:"www.khaleejtimes.com",region:"uae",excerpt:400},
    // Global financial markets, commodities, gold and digital assets.
    {url:"https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20409666",host:"www.cnbc.com",region:"world"},
    {url:"https://www.cnbc.com/id/10001147/device/rss/rss.html",host:"www.cnbc.com",region:"world"},
    {url:"https://feeds.bloomberg.com/markets/news.rss",host:"www.bloomberg.com",region:"world"},
    {url:"https://feeds.content.dowjones.io/public/rss/RSSMarketsMain",host:"www.wsj.com",region:"world"},
    {url:"https://www.coindesk.com/arc/outboundfeeds/rss/?outputType=xml",host:"www.coindesk.com",region:"world"},
    {url:"https://cointelegraph.com/rss",host:"cointelegraph.com",region:"world"},
    {url:"https://www.kitco.com/news/rss/kitconewsfeedextended.xml",host:"www.kitco.com",region:"world"},
    {url:"https://www.ft.com/markets?format=rss",host:"www.ft.com",region:"world"},
    // Existing international sources.
    {url:"https://feeds.bbci.co.uk/news/world/rss.xml",host:"feeds.bbci.co.uk",region:"world"},
    {url:"https://rss.dw.com/rdf/rss-en-world",host:"rss.dw.com",region:"world"},
    {url:"https://www.aljazeera.com/xml/rss/all.xml",host:"www.aljazeera.com",region:"world"}
  ];
  const results=await Promise.allSettled(feeds.map(async feed=>{
    const response=await fetch(feed.url,{headers:{"Accept":"application/rss+xml, application/xml, text/xml","User-Agent":"NetiBharatam-News/1.0"},cf:{cacheTtl:120,cacheEverything:true}});
    if(!response.ok) throw new Error("RSS HTTP "+response.status+" from "+feed.host);
    const xml=await response.text();
    if(!/<(?:rss|feed|rdf:RDF)\b/i.test(xml)) throw new Error("Invalid RSS/XML from "+feed.host);
    const entries=[...xml.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)].map(m=>m[1]);
    const items=[];
    for(const entry of entries.slice(0,18)) {
      const title=rssField(entry,"title");
      let link=rssField(entry,"link");
      if(!link) {
        const linkTag=entry.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
        if(linkTag) link=decodeXml(linkTag[1]);
      }
      const date=rssField(entry,"pubDate")||rssField(entry,"published")||rssField(entry,"updated");
      // Yesterday's news is still news; a week-old item is not.
      if(Date.now()-Date.parse(date)>36*60*60*1000) continue;
      const summary=feed.excerpt
        ? newsExcerpt(rssField(entry,"content:encoded")||rssField(entry,"description"),feed.excerpt)
        : endAtSentence(cleanNewsText(cleanRssText(rssField(entry,"description")||rssField(entry,"summary")||rssField(entry,"content:encoded"))),1000);
      let parsed;
      try { parsed=new URL(link); } catch { continue; }
      if(!title||!["http:","https:"].includes(parsed.protocol)) continue;
      const host=parsed.hostname.toLowerCase().replace(/^www\./,"");
      const expected=feed.host.toLowerCase().replace(/^www\./,"");
      if(host!==expected && !(expected==="feeds.bbci.co.uk"&&(host==="bbc.co.uk"||host==="bbc.com")) && !(expected==="rss.dw.com"&&host==="dw.com") && !(expected==="www.aljazeera.com"&&host==="aljazeera.com")) continue;
      items.push({title:cleanRssText(title).slice(0,300),summary,domain:host,url:parsed.toString(),seendate:date,region:feed.region});
    }
    return items;
  }));
  const articles=[],seen=new Set();
  let feedsOk=0;
  for(const result of results) {
    if(result.status!=="fulfilled") continue;
    feedsOk++;
    for(const item of result.value) {
      if(seen.has(item.url)) continue;
      seen.add(item.url);
      articles.push(item);
    }
  }
  await env.DB.prepare("UPDATE global_news_rss_state SET last_result=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind("feeds_ok="+feedsOk+"; headlines="+articles.length).run();
  return {status:"ok",articles,feeds_ok:feedsOk};
}
function globalNewsPost(storyKey,title,body,sources) {
  return {
    slug:"world-"+storyKey.slice(0,20),title,body,key:"world:"+storyKey,domains:sources.map(x=>x.domain),
    registrySql:"INSERT OR IGNORE INTO global_news_registry (post_id,story_key,source_urls_json,source_domains_json) SELECT id,?,?,? FROM posts WHERE slug=?",
    registryArgs:[storyKey,JSON.stringify(sources.map(x=>x.url)),JSON.stringify([...new Set(sources.map(x=>x.domain))])]
  };
}
export function newsSecondRegions(now) {
  return Math.floor(now/600000)%2?["uae","world","india"]:["world","uae","india"];
}
// Publishes up to two publisher summaries a run, without the editor step: one
// from India, then one from the UAE or the world in turn. A region with nothing
// new gives its place to the next one.
async function publishRssBriefs(env,briefs,checked,now=Date.now()) {
  const outcome={status:"rss_direct",source:"rss",checked,new_candidates:briefs.length,published:0,skipped:0,completed_at:new Date(now).toISOString()};
  if(!briefs.length)return outcome;
  const recentTitles=await env.DB.prepare("SELECT title,json_extract(news_translations,'$.source_title') AS source_title FROM posts WHERE category='news' AND status='published' AND created_at>=? ORDER BY created_at DESC LIMIT 300").bind(d1DaysAgo(3)).all();
  // The publishers' own headlines are compared; the rewritten ones share fewer words.
  const existingTitles=(recentTitles.results||[]).flatMap(row=>[row.title,row.source_title]).filter(Boolean);
  const attempts=await readNewsAttempts(env,briefs.map(item=>item.url));
  // Some feeds (India Today) give only the headline, so the article would repeat
  // its own title. Those wait until no other item of the region has a summary.
  const headlineOnly=item=>normalizeNewsTitle(item.summary)===normalizeNewsTitle(item.title);
  const waiting=briefs.filter(item=>(attempts.get(item.url)?.attempts||0)<NEWS_MAX_ATTEMPTS).sort((a,b)=>headlineOnly(a)-headlineOnly(b)||attempts.turn(a.url)-attempts.turn(b.url));
  // The feeds are read on every second five-minute run, so the turn changes every
  // ten minutes: with five, the same region came first each time.
  const second=newsSecondRegions(now);
  for(const order of [["india","uae","world"],second]) {
    let done=false;
    for(const region of order) {
      while(!done) {
        const at=waiting.findIndex(item=>item.region===region);
        if(at<0)break;
        const [item]=waiting.splice(at,1),headline=cleanNewsTitle(item.title).slice(0,220),summary=cleanNewsText(item.summary);
        if(!headline||!summary||existingTitles.some(title=>newsTitleSimilarity(title,headline)>=0.58)){outcome.skipped++;continue;}
        const storyKey=await sha256(normalizeNewsTitle(headline));
        const result=await publishTranslatedNews(env,{...globalNewsPost(storyKey,headline,summary,[item]),key:item.url});
        if(result.aiFailed)return {...outcome,...(outcome.published?{}:{status:"waiting"}),reason:translationWaitReason()};
        if(result.published) {
          await rememberGlobalNewsUrls(env,[item.url]);
          existingTitles.push(headline);
          outcome.published++;
        } else outcome.skipped++;
        // One try for each place, so a run never spends much of the AI allowance.
        done=true;
      }
      if(done)break;
    }
  }
  return outcome;
}
const NEWS_EDITOR_DAILY_CALLS = 8;
export async function syncGlobalNews(env) {
  await ensureGlobalNewsSchema(env);
  await ensureTradeStatusSchema(env); // adds posts.news_translations, read below
  const query='(war OR conflict OR ceasefire OR election OR earthquake OR flood OR hurricane OR explosion OR diplomacy OR summit OR sanctions OR tariff OR "trade deal" OR "central bank" OR "interest rate" OR inflation OR "oil prices" OR "stock market" OR "government resignation" OR president OR "prime minister" OR volcano OR tsunami OR outbreak OR "climate change" OR "artificial intelligence" OR "space mission" OR "cyber attack" OR "major accident" OR Nifty OR Sensex OR "Bank Nifty" OR NSE OR BSE OR "Indian stock market" OR "Indian markets" OR "market closing" OR "quarterly results" OR earnings OR "Reserve Bank of India" OR RBI OR "repo rate" OR "Federal Reserve" OR "Dow Jones" OR Nasdaq OR "S&P 500" OR "bond yields" OR "gold prices" OR "gold market" OR bullion OR "precious metals" OR "gold ETF" OR Bitcoin OR cryptocurrency OR crypto OR "digital assets" OR "Bitcoin ETF" OR Ethereum OR "crypto market" OR "cryptocurrency regulation" OR "mining difficulty")';
  const endpoint=new URL("https://api.gdeltproject.org/api/v2/doc/doc");
  endpoint.search=new URLSearchParams({query,mode:"ArtList",format:"json",maxrecords:"50",timespan:"1h",sort:"DateDesc"}).toString();
  await env.DB.prepare("INSERT OR IGNORE INTO global_news_api_state (id,consecutive_429,next_allowed_at,last_status,last_error) VALUES (1,0,NULL,NULL,NULL)").run();
  const apiState=await env.DB.prepare("SELECT consecutive_429,next_allowed_at,last_status,updated_at FROM global_news_api_state WHERE id=1").first();
  let raw=[],sourceMode="gdelt",fallbackInfo=null;
  const useRssFallback=async reason=>{
    const fallback=await fetchGlobalRssHeadlines(env);
    fallbackInfo={reason,feeds_ok:fallback.feeds_ok||0};
    if(fallback.status==="waiting") return {status:"waiting",reason:"RSS backup was checked within the last 15 minutes",published:0,source:"rss"};
    raw=fallback.articles||[];
    sourceMode="rss";
    return null;
  };
  if(apiState?.next_allowed_at && Date.parse(apiState.next_allowed_at)>Date.now()) {
    const waiting=await useRssFallback("GDELT cooldown");
    if(waiting)return waiting;
  } else {
    const lastSuccessfulAt=Date.parse(String(apiState?.updated_at||"").replace(" ","T")+"Z")||0;
    if(Number(apiState?.last_status)===200 && Date.now()-lastSuccessfulAt<15*60*1000) {
      // During GDELT's 15-minute cooldown, use the 15-minute RSS supplement
      // so Indian business/financial headlines are not ignored between GDELT polls.
      const waiting=await useRssFallback("scheduled RSS supplement during GDELT cooldown");
      if(waiting)return waiting;
    } else {
    let response=null,requestError="";
    try {
      response=await fetch(endpoint.toString(),{headers:{"Accept":"application/json","User-Agent":"NetiBharatam-News/1.0"},cf:{cacheTtl:60,cacheEverything:true}});
    } catch(error) { requestError=String(error?.message||error); }
    if(response?.status===429) {
      const previous=Number(apiState?.consecutive_429||0);
      const retryHeader=Number(response.headers.get("Retry-After")||0);
      const delaySeconds=retryHeader>0?Math.min(retryHeader,21600):Math.min(900*Math.pow(2,previous),21600);
      const nextAllowed=new Date(Date.now()+delaySeconds*1000).toISOString();
      const detail=(await response.text()).slice(0,500);
      await env.DB.prepare("UPDATE global_news_api_state SET consecutive_429=?,next_allowed_at=?,last_status=429,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(previous+1,nextAllowed,detail).run();
      const waiting=await useRssFallback("GDELT HTTP 429");
      if(waiting)return waiting;
    } else if(!response || !response.ok) {
      const detail=response?("HTTP "+response.status+" "+(await response.text()).slice(0,250)):requestError;
      await env.DB.prepare("UPDATE global_news_api_state SET last_status=?,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(response?.status||0,detail||"GDELT request failed").run();
      const waiting=await useRssFallback("GDELT unavailable");
      if(waiting)return waiting;
    } else {
      const contentType=String(response.headers.get("content-type")||"").toLowerCase();
      if(!contentType.includes("json")) {
        const detail=(await response.text()).slice(0,250);
        await env.DB.prepare("UPDATE global_news_api_state SET last_status=0,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind("GDELT non-JSON response: "+detail).run();
        const waiting=await useRssFallback("GDELT returned invalid content");
        if(waiting)return waiting;
      } else {
        await env.DB.prepare("UPDATE global_news_api_state SET consecutive_429=0,next_allowed_at=NULL,last_status=200,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=1").run();
        const payload=await response.json();
        raw=Array.isArray(payload.articles)?payload.articles:[];
      }
    }
    }
  }
  // Poll RSS publishers alongside successful GDELT results; the RSS state throttles this to one batch per 15 minutes.
  if(sourceMode==="gdelt") {
    const supplement=await fetchGlobalRssHeadlines(env);
    if(supplement.status==="ok" && Array.isArray(supplement.articles) && supplement.articles.length) {
      const existingUrls=new Set(raw.map(item=>{try{return new URL(String(item.url||"")).toString();}catch{return "";}}));
      const additions=supplement.articles.filter(item=>!existingUrls.has(item.url)).map(item=>({...item,source_type:"rss"}));
      raw=[...raw,...additions];
      fallbackInfo={reason:"scheduled RSS supplement",feeds_ok:supplement.feeds_ok||0};
    }
  }
  await ensureGlobalNewsSeenUrls(env);
  const seenUrls=await findSeenGlobalNewsUrls(env,raw.map(item=>{try{return new URL(String(item.url||"")).toString();}catch{return "";}}));
  const articles=[],briefs=[];
  for(const item of raw){
    const title=String(item.title||"").trim();
    const domain=String(item.domain||"").toLowerCase().replace(/^www\./,"");
    let url;try{url=new URL(String(item.url||""));}catch{continue;}
    if(!title||!domain||!["http:","https:"].includes(url.protocol)||seenUrls.has(url.toString()))continue;
    if(url.hostname.toLowerCase().replace(/^www\./,"")!==domain)continue;
    const article={title:title.slice(0,300),summary:String(item.summary||""),domain,url:url.toString(),seen_date:String(item.seendate||""),source_type:String(item.source_type||sourceMode),region:item.region||"world"};
    if(articles.length<30)articles.push(article);
    if(article.source_type==="rss"&&article.summary.length>=40)briefs.push(article);
  }
  if(articles.length<(sourceMode==="rss"?1:2))return {status:sourceMode==="rss"?"rss_fallback":"ok",source:sourceMode,checked:raw.length,new_candidates:articles.length,published:0,reason:"No new usable headlines"};
  const mixedSources=articles.some(a=>a.source_type==="rss")&&articles.some(a=>a.source_type==="gdelt");
  const input=articles.map((a,i)=>({index:i,title:a.title,summary:(a.summary||"").slice(0,900),source:a.domain,source_type:a.source_type,seen:a.seen_date}));
  const prompt=[
    "You are the cautious international news desk of NetiBharatam, and you choose the news. Input contains article headlines, optional short RSS feed summaries, and publisher domains. Do not assume you have read full articles.",
    mixedSources ? "Group headlines that clearly describe the SAME real-world event. Return at most 2 genuinely important stories. A story supported by GDELT items MUST cite at least 2 distinct publisher domains; an RSS-only story may use one established publisher. Never combine unrelated items." : sourceMode==="rss" ? "Choose up to 2 stories from the RSS headlines and supplied feed summaries. A single established publisher is acceptable. Never combine unrelated items." : "Group headlines that clearly describe the SAME real-world event. Return at most 2 genuinely important international stories. Each MUST be supported by at least 2 distinct publisher domains.",
    "Select up to 2 distinct high-value stories. Give strong coverage to Indian business, financial markets, companies, banking, RBI, economy and global finance. Actively consider Bitcoin and major cryptocurrency developments, gold and silver prices, bullion, precious metals, commodity markets, US and Asian stock markets, central-bank decisions, inflation, interest rates and major listed-company results. When a credible, newsworthy gold or crypto item is present, prefer including it rather than filling both slots with general political stories. Also include major geopolitics, conflict, disasters, diplomacy, science or technology when genuinely important. Do not force a topic when the supplied headline/summary does not support it. Ignore routine price tickers without meaningful news, promotional, sports, celebrity and low-importance items.",
    "If the supplied headlines and summaries do not establish what happened, omit the story.",
    "Return JSON exactly: {stories:[{source_indexes:[number]}]}. source_indexes must refer only to supplied input indexes, with the clearest headline first. For any story using GDELT items, include at least 2 distinct publisher domains; an RSS-only story may use one established publisher. Do not invent indexes. If no reliable story qualifies return {stories:[]}.",
    "INPUT HEADLINES:",
    JSON.stringify(input)
  ].join("\n");
  const utcDate=new Date().toISOString().slice(0,10);
  await env.DB.prepare("INSERT OR IGNORE INTO global_news_ai_usage (utc_date,calls) VALUES (?,0)").bind(utcDate).run();
  const usage=await env.DB.prepare("SELECT calls FROM global_news_ai_usage WHERE utc_date = ?").bind(utcDate).first();
  if(Number(usage?.calls||0)>=NEWS_EDITOR_DAILY_CALLS) {
    // The rest of the free AI allowance is kept for the translations.
    return publishRssBriefs(env,briefs,raw.length);
  }
  await env.DB.prepare("UPDATE global_news_ai_usage SET calls = calls + 1 WHERE utc_date = ?").bind(utcDate).run();
  let generated=null;
  try { generated=await runAutomationAI(env,prompt,300,STORY_TRANSLATION_MODEL); }
  catch(error) { console.warn("News editor step gave no answer:",String(error?.message||error)); }
  const stories=Array.isArray(generated?.stories)?generated.stories:[];
  const recent=await env.DB.prepare("SELECT p.title,json_extract(p.news_translations,'$.source_title') AS source_title FROM posts p JOIN global_news_registry g ON g.post_id=p.id WHERE p.category='news' AND p.status='published' AND p.created_at >= ? ORDER BY p.created_at DESC LIMIT 100").bind(d1DaysAgo(3)).all();
  let published=0,skipped=0;
  for(const story of stories.slice(0,2)){
    const indexes=Array.isArray(story?.source_indexes)?[...new Set(story.source_indexes.filter(n=>Number.isInteger(n)&&n>=0&&n<articles.length))]:[];
    const selected=indexes.map(i=>articles[i]);
    const domains=[...new Set(selected.map(x=>x.domain))];
    const needsCorroboration=selected.some(x=>x.source_type==="gdelt");
    // The editor step only chooses. The article is written from the publishers' own
    // headlines and summaries, so that its facts can be checked against them.
    const headline=cleanNewsTitle(selected[0]?.title).slice(0,220);
    const facts=selected.slice(0,3).map(x=>cleanNewsText(x.summary)||x.title);
    if(!headline||domains.length<(needsCorroboration?2:1)){skipped++;continue;}
    if((recent.results||[]).some(row=>[row.title,row.source_title].some(title=>title&&newsTitleSimilarity(title,headline)>=0.58))){skipped++;continue;}
    const fullBody=[...new Set(facts)].join("\n\n");
    const storyKey=await sha256(normalizeNewsTitle(headline));
    const result=await publishTranslatedNews(env,globalNewsPost(storyKey,headline,fullBody,selected));
    if(result.aiFailed)break;
    if(!result.published){skipped++;continue;}
    await rememberGlobalNewsUrls(env,selected.map(x=>x.url));
    // Include this newly published story in the in-memory duplicate check immediately.
    // This prevents a second AI result in the SAME sync run from publishing the same event again.
    recent.results.push({title:headline});
    published++;
  }
  // The editor step found nothing: publish the publishers' own summaries, so that
  // the page does not stand still.
  if(!published)return publishRssBriefs(env,briefs,raw.length);
  return {status:sourceMode==="rss"?"rss_fallback":"ok",source:sourceMode,feeds_ok:fallbackInfo?.feeds_ok,checked:raw.length,new_candidates:articles.length,published,skipped,completed_at:new Date().toISOString()};
}


async function ensureUSJobsSchema(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS us_jobs_news_registry (
    report_month TEXT PRIMARY KEY, post_id INTEGER NOT NULL UNIQUE,
    data_signature TEXT NOT NULL, title_te TEXT DEFAULT '',
    body_te TEXT DEFAULT '', checked_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
}
function usJobsMonthLabel(period) {
  const names = {M01:"January",M02:"February",M03:"March",M04:"April",M05:"May",M06:"June",M07:"July",M08:"August",M09:"September",M10:"October",M11:"November",M12:"December"};
  return (names[period] || period) + " ";
}
async function fetchDOLInitialClaims(year) {
  const body = new URLSearchParams({
    level:"us",
    strtdate:"01/01/" + String(year-1),
    enddate:"12/31/" + String(year),
    filetype:"xml"
  });
  const response = await fetch("https://oui.doleta.gov/unemploy/claims.asp", {
    method:"POST",
    headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"application/xml,text/xml"},
    body:body.toString()
  });
  if (!response.ok) throw new Error("DOL weekly claims endpoint returned HTTP " + response.status);
  const xml = await response.text();
  if (!/<(?:\w+:)?InitialClaims\b/i.test(xml) || !/<(?:\w+:)?weekEnded\b/i.test(xml)) {
    throw new Error("DOL weekly claims XML did not contain expected national series");
  }
  const rows = [];
  const datePattern = /<(?:\w+:)?weekEnded\b[^>]*>([^<]+)<\/(?:\w+:)?weekEnded>/gi;
  const dates = [];
  let dateMatch;
  while ((dateMatch = datePattern.exec(xml)) !== null) dates.push({date:dateMatch[1].trim(),start:dateMatch.index,end:datePattern.lastIndex});
  for (let i=0;i<dates.length;i++) {
    const block = xml.slice(dates[i].end, dates[i+1]?.start ?? xml.length);
    const weeklyMatch = block.match(/<(?:\w+:)?SA\b[^>]*>([^<]+)</i);
    const averageMatch = block.match(/<(?:\w+:)?SA4WK\b[^>]*>([^<]+)</i);
    const weekly = weeklyMatch ? Number(String(weeklyMatch[1]).replace(/,/g,"").trim()) : NaN;
    const average = averageMatch ? Number(String(averageMatch[1]).replace(/,/g,"").trim()) : NaN;
    if (Number.isFinite(weekly) && Number.isFinite(average)) rows.push({weekEnding:dates[i].date,weeklyInitialClaims:weekly,fourWeekAverage:average});
  }
  if (!rows.length) throw new Error("DOL XML did not include parseable national initial-claims values");
  rows.sort((a,b)=>Date.parse(b.weekEnding)-Date.parse(a.weekEnding));
  return rows[0];
}
async function fetchADPEmploymentData() {
  const response = await fetch("https://adpemploymentreport.com/Default.aspx", {
    headers:{"Accept":"text/html,application/xhtml+xml"}
  });
  if (!response.ok) throw new Error("ADP report page returned HTTP " + response.status);
  const html = await response.text();
  const text = html.replace(/<script\b[\s\S]*?<\/script>/gi," ")
    .replace(/<style\b[\s\S]*?<\/style>/gi," ")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&")
    .replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16)))
    .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
    .replace(/\s+/g," ").trim();
  const match = text.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\s+(?:Change in U\.S\. private employment|Change in US private employment)\s+([+-]?[\d,]+)/i);
  if (!match) throw new Error("ADP official page did not expose the latest monthly private-employment figure");
  return {month:match[1]+" "+match[2],jobs:Number(match[3].replace(/,/g,""))};
}

async function syncUSJobsData(env) {
  await ensureUSJobsSchema(env);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS us_jobs_sync_state (id INTEGER PRIMARY KEY CHECK (id=1), last_attempt_at TEXT, last_success_at TEXT, last_error TEXT)").run();
  await env.DB.prepare("INSERT OR IGNORE INTO us_jobs_sync_state (id) VALUES (1)").run();
  const state = await env.DB.prepare("SELECT last_attempt_at FROM us_jobs_sync_state WHERE id=1").first();
  const lastAttempt = Date.parse(state?.last_attempt_at || "") || 0;
  if (lastAttempt && Date.now() - lastAttempt < 6 * 60 * 60 * 1000) return {status:"waiting",reason:"BLS data check runs once every six hours"};
  const year = new Date().getUTCFullYear();
  const response = await fetch("https://api.bls.gov/publicAPI/v1/timeseries/data/", {
    method:"POST", headers:{"Content-Type":"application/json","Accept":"application/json"},
    body:JSON.stringify({seriesid:["CES0000000001","LNS14000000","CES0500000003","JTS000000000000000JOL"],startyear:String(year-1),endyear:String(year)})
  });
  if (!response.ok) throw new Error("BLS public API returned HTTP " + response.status);
  const payload = await response.json();
  if (payload.status !== "REQUEST_SUCCEEDED" || !Array.isArray(payload.Results?.series)) throw new Error("BLS public API did not return a successful response");
  const map = new Map(payload.Results.series.map(item => [item.seriesID,item.data || []]));
  const monthly = id => (map.get(id) || []).filter(row => /^M(0[1-9]|1[0-2])$/.test(row.period || ""));
  const payroll = monthly("CES0000000001"), unemployment = monthly("LNS14000000"), earnings = monthly("CES0500000003"), jolts = monthly("JTS000000000000000JOL");
  if (!payroll.length || !unemployment.length || !earnings.length || !jolts.length) throw new Error("BLS response is missing required employment series");
  let initialClaims = null, adpEmployment = null;
  const sourceErrors = [];
  try { initialClaims = await fetchDOLInitialClaims(year); } catch (error) { sourceErrors.push("DOL claims: " + (error?.message || String(error))); }
  try { adpEmployment = await fetchADPEmploymentData(); } catch (error) { sourceErrors.push("ADP: " + (error?.message || String(error))); }
  if (!initialClaims || !adpEmployment) throw new Error("Combined US Jobs report skipped because all official feeds are not available: " + sourceErrors.join("; "));
  const latest = payroll[0];
  const monthKey = String(latest.year) + "-" + String(latest.period).slice(1);
  const same = rows => rows.find(row => row.year === latest.year && row.period === latest.period);
  const previous = rows => rows.find(row => Number(row.year)*100+Number(String(row.period).slice(1)) < Number(latest.year)*100+Number(String(latest.period).slice(1)));
  const unemp = same(unemployment), wage = same(earnings), priorPayroll = previous(payroll), priorUnemp = previous(unemployment), priorWage = previous(earnings);
  if (!unemp || !wage) throw new Error("BLS series do not share the latest payroll reporting month");
  const payrollLevel = Number(latest.value), unemploymentRate = Number(unemp.value), hourlyEarnings = Number(wage.value);
  if (![payrollLevel,unemploymentRate,hourlyEarnings].every(Number.isFinite)) throw new Error("BLS returned a non-numeric figure");
  const payrollChange = priorPayroll ? payrollLevel-Number(priorPayroll.value) : null;
  const unemploymentChange = priorUnemp ? unemploymentRate-Number(priorUnemp.value) : null;
  const wageChange = priorWage && Number(priorWage.value)!==0 ? (hourlyEarnings/Number(priorWage.value)-1)*100 : null;
  const monthLabel = usJobsMonthLabel(latest.period) + latest.year;
  const fmt = (v,d=1) => Number(v).toFixed(d);
  const joltsLatest = jolts[0];
  // The figures come in thousands; readers get them in full.
  const people = thousands => Math.abs(thousands) >= 1000 ? (Math.abs(thousands)/1000).toFixed(1) + " million" : Math.round(Math.abs(thousands)*1000).toLocaleString("en-US");
  const moved = (change, up, down) => change > 0 ? up : down;
  const joltsText = "Companies had about " + people(Number(joltsLatest.value)) + " open jobs to fill in " + usJobsMonthLabel(joltsLatest.period) + joltsLatest.year + ".";
  const payrollText = "About " + people(payrollLevel) + " people had a job in the United States, not counting farm workers." + (payrollChange===null || !payrollChange ? "" : " That is " + people(payrollChange) + " " + moved(payrollChange,"more","fewer") + " than the month before.");
  const unemploymentText = "The unemployment rate was " + fmt(unemploymentRate) + "%. It is the share of people who want to work but have no job." + (unemploymentChange===null ? "" : Math.abs(unemploymentChange)<0.05 ? " It did not change from the month before." : " It went " + moved(unemploymentChange,"up","down") + " by " + fmt(Math.abs(unemploymentChange)) + " percentage points in a month.");
  const earningsText = "Workers in private companies earned $" + fmt(hourlyEarnings,2) + " an hour on average." + (wageChange===null || Math.abs(wageChange)<0.005 ? "" : " That is " + fmt(Math.abs(wageChange),2) + "% " + moved(wageChange,"more","less") + " than the month before.");
  const title = "US jobs report for " + monthLabel + ": " + (payrollChange===null ? people(payrollLevel) + " people at work" : people(payrollChange) + " jobs " + moved(payrollChange,"added","lost")) + ", unemployment rate " + fmt(unemploymentRate) + "%";
  const additionalLines = [];
  if (initialClaims) additionalLines.push("In the week that ended on " + (Number.isNaN(Date.parse(initialClaims.weekEnding)) ? initialClaims.weekEnding : new Date(initialClaims.weekEnding).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric"})) + ", " + Math.round(initialClaims.weeklyInitialClaims).toLocaleString("en-US") + " people asked the government for help because they had lost their job.");
  if (adpEmployment) additionalLines.push("Another count, of private companies only, shows " + Math.abs(Math.round(adpEmployment.jobs)).toLocaleString("en-US") + " jobs " + moved(adpEmployment.jobs,"added","lost") + " in " + adpEmployment.month + ".");
  const body = payrollText + "\n\n" + unemploymentText + "\n\n" + earningsText + "\n\n" + [joltsText, ...additionalLines].join(" ") + "\n\nThese numbers can change a little when more information comes in.";
  const signature = await sha256([latest.value,unemp.value,wage.value,joltsLatest.value,initialClaims?.weekEnding||"",initialClaims?.fourWeekAverage??"",adpEmployment?.month||"",adpEmployment?.jobs??"",priorPayroll?.value||"",priorUnemp?.value||"",priorWage?.value||""].join("|"));
  const existing = await env.DB.prepare("SELECT post_id,data_signature FROM us_jobs_news_registry WHERE report_month=?").bind(monthKey).first();
  if (existing && existing.data_signature===signature) {
    const checkedAt = new Date().toISOString();
    await env.DB.prepare("UPDATE us_jobs_sync_state SET last_attempt_at=?,last_success_at=?,last_error=NULL WHERE id=1").bind(checkedAt,checkedAt).run();
    return {status:"ok",published:0,updated:0,report_month:monthKey,reason:"BLS figures unchanged"};
  }
  let postId;
  const slug = "us-jobs-" + monthKey;
  if (existing) {
    postId = Number(existing.post_id);
    const { translations } = await translateNews(env, title, body);
    if (!translations) return {status:"waiting",published:0,updated:0,report_month:monthKey,reason:"Waiting for the translation service"};
    await env.DB.batch([
      env.DB.prepare("UPDATE posts SET title=?,body=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND category='news'").bind(title,body,postId),
      env.DB.prepare("UPDATE us_jobs_news_registry SET data_signature=?,checked_at=CURRENT_TIMESTAMP WHERE report_month=?").bind(signature,monthKey),
      ...await saveNewsTranslationStatements(env, slug, title, body, translations)
    ]);
  } else {
    const result = await publishTranslatedNews(env, {
      slug, title, body, key: slug + ":" + signature, rewrite: false,
      registrySql: "INSERT OR IGNORE INTO us_jobs_news_registry (post_id,report_month,data_signature) SELECT id,?,? FROM posts WHERE slug=?",
      registryArgs: [monthKey, signature]
    });
    if (!result.published) return {status:"waiting",published:0,updated:0,report_month:monthKey,reason:"Waiting for the translation service"};
    postId = Number((await env.DB.prepare("SELECT id FROM posts WHERE slug=?").bind(slug).first())?.id);
  }
  const checkedAt = new Date().toISOString();
  await env.DB.prepare("UPDATE us_jobs_sync_state SET last_attempt_at=?,last_success_at=?,last_error=NULL WHERE id=1").bind(checkedAt,checkedAt).run();
  return {status:"ok",published:existing?0:1,updated:existing?1:0,report_month:monthKey,post_id:postId,source:"US Bureau of Labor Statistics"};
}


function cleanNewsText(value) {
  const safeValue = String(value || "").replace(/(?:NBKEEP|ZXQPH)(?:#+|\d+)?(?:TOKEN|QXZ)/gi, "");
  const filtered = safeValue.split(/\r?\n/).filter(line => {
    const text = line.trim();
    if (!text) return true;
    return !/(?:sources? reviewed|sources?\s*(?:used|consulted|checked|reviewed)?\s*[:：-]|source\s*(?:url|link|domain)?\s*[:：-]|published\s*(?:on|at|date)?\s*[:：-]|updated\s*(?:on|at)?\s*[:：-]|byline\s*[:：-]|originally published|read the full (?:story|article)|official release|press release|global news monitoring data|gdeltproject\.com|మూలాలు పరిశీల|మూలాల వివరాలు|మూలం\s*[:：-]|ప్రచురించిన తేదీ\s*[:：-]|ప్రచురణ సమయం\s*[:：-]|నవీకరించిన తేదీ\s*[:：-]|అధికారిక విడుదల|పత్రికా ప్రకటన|జిడెల్ట్|గ్లోబల్ న్యూస్ మానిటరింగ్ డేటా)/i.test(text);
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // Remove exact repeated paragraphs (including repeats separated by blank lines) while preserving order.
  const seen = new Set();
  return filtered.split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(paragraph => {
    if (!paragraph) return false;
    const key = paragraph.toLocaleLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join("\n\n");
}
function cleanNewsTitle(value) {
  return String(value || "").replace(/(?:NBKEEP|ZXQPH)(?:#+|\d+)?(?:TOKEN|QXZ)/gi, "").replace(/^\s*(?:official release|press release|source\s*[:：-])\s*/i, "").trim();
}

// Fill missing Telugu translations for older news records when they are requested.
// Successful translations are saved so later page views do not repeat the work.
async function ensureNewsTranslation(env, post, includeBody = false) {
  // Do not rewrite the canonical source during a public read. Translation rows
  // are keyed by a hash of the exact source title/body; cleaning here changes
  // that hash and makes valid saved Telugu/Hindi translations disappear.
  // Sanitize source content in the ingestion/publishing pipeline instead.
  return post;
}
function indiaClockParts(date = new Date()) {
 const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 return Object.fromEntries(p.map(x=>[x.type,x.value]));
}
function quizWeekStart(date = new Date()) {
 const p=indiaClockParts(date), d=new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)));
 d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7); return d.toISOString().slice(0,10);
}
function quizWindowOpen(date = new Date()) {
 const p=indiaClockParts(date), mins=Number(p.hour)*60+Number(p.minute);
 return p.weekday==="Sun" && mins>=1200 && mins<1320;
}
async function ensureQuizSchema(env) {
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS weekly_quizzes (id INTEGER PRIMARY KEY AUTOINCREMENT, week_start TEXT NOT NULL UNIQUE, questions_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'published', created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, quiz_id INTEGER NOT NULL, participant_name TEXT NOT NULL, name_key TEXT NOT NULL, token_hash TEXT NOT NULL, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, submitted_at INTEGER, score INTEGER, answers_json TEXT, UNIQUE(quiz_id,name_key))").run();
}
function validQuizQuestions(qs) {
 return Array.isArray(qs)&&qs.length===25&&qs.every(q=>q&&typeof q.en==="string"&&q.en.trim()&&typeof q.te==="string"&&q.te.trim()&&Array.isArray(q.options)&&q.options.length===4&&q.options.every(o=>o&&typeof o.en==="string"&&o.en.trim()&&typeof o.te==="string"&&o.te.trim())&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<4);
}
async function ensureQuizHindiTranslations(env, quizId, questions) {
  const complete = questions.every(q => String(q.hi || "").trim() && Array.isArray(q.options) && q.options.every(option => String(option.hi || "").trim()));
  if (complete) return questions;
  const source = questions.map((question, index) => ({
    index,
    question: question.en,
    options: question.options.map(option => option.en)
  }));
  const prompt = [
    "Translate all 25 quiz questions and all 100 answer options from English into fluent, natural Hindi.",
    "Use clear, age-appropriate Hindi that sounds natural to native Indian readers. Translate the meaning and context, not word-for-word.",
    "Do not summarize, omit, add clues, change facts, or make an option more or less correct.",
    "Keep the same question order and the same four-option order for every question. Do not include answers or answer indexes.",
    'Return exactly this JSON shape: {"questions":[{"question":"Hindi question","options":["Hindi option 1","Hindi option 2","Hindi option 3","Hindi option 4"]}]}',
    "Input data:",
    JSON.stringify(source)
  ].join("\n\n");
  const generated = await runAutomationAI(env, prompt, 6000, AI_MODEL);
  const translatedQuestions = Array.isArray(generated?.questions) ? generated.questions : [];
  if (translatedQuestions.length !== questions.length) throw new Error("Hindi quiz translation did not return all 25 questions.");
  const translated = questions.map((question, index) => {
    const item = translatedQuestions[index];
    if (!item || typeof item.question !== "string" || !item.question.trim() ||
        !Array.isArray(item.options) || item.options.length !== 4 ||
        item.options.some(option => typeof option !== "string" || !option.trim())) {
      throw new Error("Hindi quiz translation is incomplete at question " + (index + 1) + ".");
    }
    return {
      ...question,
      hi: item.question.trim(),
      options: question.options.map((option, optionIndex) => ({ ...option, hi: item.options[optionIndex].trim() }))
    };
  });
  await env.DB.prepare("UPDATE weekly_quizzes SET questions_json=? WHERE id=? AND status='published'")
    .bind(JSON.stringify(translated), Number(quizId)).run();
  return translated;
}

// ============================================================
// 6. AUTOMATED STORY GENERATION (ENGLISH + TELUGU)
// Defines weekday themes, calls Workers AI, validates both story versions.
// ============================================================
const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const STORY_TRANSLATION_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
// One theme per weekday; Sunday is reserved for the weekly quiz. The same
// weekday keys ("Mon"-"Sat") are used by "weekday" in stories/queue-bank.json.
const STORY_THEMES = {
  Mon: "Vikramarka–Betal or an original Chandamama-style folk tale: traditional Indian storytelling with wit, an ethical dilemma or riddle and a clear answer. Present it as a traditional tale, not verified history. Never copy text from Chandamama magazine or any other publication.",
  Tue: "History of India: one specific, well-established person, event, kingdom or movement, carefully fact-checked. Clearly separate established facts from later legends or disputed accounts.",
  Wed: "Constitution of India: one Article, right, duty, institution or event in the making of the Constitution, explained for children through an accurate, politically neutral account.",
  Thu: "General knowledge from around the world: one surprising, well-established fact about a place, invention, nature, space or everyday life, with the explanation behind it.",
  Fri: "Indian mythology and gods: a meaningful traditional episode from a clearly identified epic or Purana. Respect the source tradition and do not present it as modern verified history.",
  Sat: "A moral story: a complete short tale with believable characters, a real choice and a consequence, where the lesson comes from what happens and not from a lecture."
};
const STORY_SUBJECTS = {
  Mon: [
    "A traditional Vikramarka–Betal tale about two people who each make a believable claim to the same object; build the clues fairly so the answer follows from the evidence.",
    "A Chandamama-style village folk tale in which a poor but clever person solves a problem that the king's learned ministers could not.",
    "A traditional Vikramarka–Betal tale about loyalty and keeping a promise, with a moral dilemma that has more than one tempting answer.",
    "A Chandamama-style folk tale about a greedy merchant who is outwitted fairly, with no cruelty.",
    "A Vikramarka–Betal tale about a difficult royal judgment where the truth depends on what each person knew and intended.",
    "A traditional-style Betal riddle about courage versus wisdom, with enough clues for readers to reason before Vikramarka answers."
  ],
  Tue: [
    "Krishnadevaraya of the Vijayanagara Empire: documented administration, literature and achievements.",
    "Rajendra Chola I and the maritime expedition towards Srivijaya around 1025, distinguishing evidence from uncertainty.",
    "Ahilyabai Holkar's rule of Malwa: documented administration, public works and patronage.",
    "Alluri Sitarama Raju and the Rampa Rebellion of 1922–24, using established facts and child-safe descriptions.",
    "The planned cities of the Indus Valley Civilisation: what archaeologists found at Mohenjo-daro, Harappa and Dholavira, and what is still unknown.",
    "The Quit India Movement of 1942: why it began, how ordinary people took part and what followed."
  ],
  Wed: [
    "Article 14 and equality before the law, explained through a simple everyday situation.",
    "Article 17 and the abolition of untouchability, and why the makers of the Constitution included it.",
    "Fundamental Duties under Article 51A, added by the 42nd Amendment in 1976, with examples children can follow.",
    "Article 324 and the Election Commission of India: how an election is conducted fairly.",
    "Article 19 and the freedom of speech, including why the Constitution also allows reasonable restrictions.",
    "Article 32, the right to constitutional remedies: how a citizen can approach the Supreme Court to protect a Fundamental Right."
  ],
  Thu: [
    "Why the sky looks blue in the day and red at sunset.",
    "How honeybees tell one another where the flowers are.",
    "The Great Barrier Reef: how tiny coral animals built the largest reef system in the world.",
    "How the Panama Canal lifts ships over land using water locks.",
    "Why Antarctica is called a desert, and how scientists live and work there.",
    "How Braille was developed by Louis Braille and how it is read."
  ],
  Fri: [
    "Hanuman's search for Sita in Lanka in the Ramayana, focusing on the mission, choices and message.",
    "Prahlada's faith in the Bhagavata Purana, told in a child-safe way.",
    "Krishna and Kaliya in the Bhagavata Purana, focusing on courage and mercy.",
    "Ganesha and Kartikeya's race around the world, clearly identified as a traditional tale.",
    "Goddess Durga and Mahishasura in the Devi Mahatmya, told in a child-safe way.",
    "Vamana and King Bali in the Bhagavata Purana, focusing on humility and keeping one's word."
  ],
  Sat: [
    "A child finds something valuable and must decide what to do when nobody is watching.",
    "Two neighbours quarrel over something small and discover what the quarrel is costing them.",
    "A proud student learns from someone he had thought knew nothing.",
    "A small act of kindness to a stranger returns in an unexpected but believable way.",
    "A team that keeps losing learns to listen to its quietest member.",
    "A child who made a serious mistake tells the truth, and has to repair the damage."
  ]
};
// Stories follow the weekday themes from this publishing date. Earlier days keep
// the order that was already queued.
const STORY_THEME_START = "2026-12-28";
function storyWeekday(dateKey) {
  return indiaClockParts(new Date(dateKey + "T12:00:00Z")).weekday;
}
function chooseStorySubject(publishDate, weekday) {
  const subjects = STORY_SUBJECTS[weekday] || [];
  if (!subjects.length) return "";
  const dayNumber = Math.floor(Date.parse(publishDate + "T00:00:00Z") / 86400000);
  const weekNumber = Math.floor(dayNumber / 7);
  return subjects[((weekNumber % subjects.length) + subjects.length) % subjects.length];
}

// Parses JSON returned by Workers AI, including fenced or wrapped responses.
function extractJsonPayload(value) {
  const source=String(value||"").trim().replace(/^\uFEFF/,"");
  if(!source) throw new Error("Workers AI returned an empty text response");
  const candidates=[source];
  const fenceStart=source.indexOf("```");
  if(fenceStart>=0) {
    const firstLine=source.indexOf("\n",fenceStart);
    const fenceEnd=source.indexOf("```",firstLine+1);
    if(firstLine>=0&&fenceEnd>firstLine) candidates.unshift(source.slice(firstLine+1,fenceEnd).trim());
  }  for(const candidate of candidates) {
    try { return JSON.parse(candidate); } catch {}    for(let start=0;start<candidate.length;start++) {
      if(candidate[start]!=="{"&&candidate[start]!=="[") continue;
      const stack=[];
      let quoted=false,escaped=false;
      for(let i=start;i<candidate.length;i++) {
        const ch=candidate[i];
        if(quoted) {
          if(escaped) { escaped=false; continue; }
          if(ch==="\\") { escaped=true; continue; }
          if(ch==='"') quoted=false;
          continue;
        }
        if(ch==='"') { quoted=true; continue; }
        if(ch==="{"||ch==="[") stack.push(ch);
        else if(ch==="}"||ch==="]") {
          const expected=ch==="}"?"{":"[";
          if(stack.pop()!==expected) break;
          if(stack.length===0) {
            let raw=candidate.slice(start,i+1),fixed="",inside=false,slash=false;
            for(let j=0;j<raw.length;j++) {
              const c=raw[j],n=raw.charCodeAt(j);
              if(inside) {
                if(slash) { fixed+=c; slash=false; continue; }
                if(c==="\\") { fixed+=c; slash=true; continue; }
                if(c==='"') { fixed+=c; inside=false; continue; }
                if(n<32) { fixed+=c==="\n"?"\\n":c==="\r"?"\\r":c==="\t"?"\\t":" "; continue; }
                fixed+=c;
              } else {
                if(c==='"') inside=true;
                fixed+=c;
              }
            }
            try { return JSON.parse(fixed); } catch { break; }
          }
        }
      }
    }
  }
  throw new Error("Workers AI response did not contain parseable JSON (length "+source.length+"). Start: "+source.replace(/\s+/g," ").slice(0,140)+" | End: "+source.replace(/\s+/g," ").slice(-180));
}
function normalizeAIJsonPayload(value) {
  let current=value;
  for(let depth=0;depth<5;depth++) {
    if(typeof current==="string") return extractJsonPayload(current);
    if(Array.isArray(current)) return current;
    if(current && typeof current==="object") {
      const keys=["response","output_text","generated_text","text","content","result"];
      let nextKey=keys.find(key=>current[key]!==undefined && current[key]!==null);
      if(nextKey) { current=current[nextKey]; continue; }
      return current;
    }
    break;
  }
  throw new Error("Workers AI returned an unsupported response format");
}
// Accept only a directly readable Total P&L label-value pair.
// The model transcribes the visible Total P&L row twice; both independent passes
// must agree exactly. Other P&L fields are never substituted or calculated.
const TOTAL_PNL_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

export function parseTotalPnlEvidence(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const label = String(parsed.label_text || "").trim().replace(/\s+/g, " ");
  if (!/^total\s+p\s*&\s*l$/i.test(label)) return null;
  const evidence = String(parsed.evidence_text || "").trim().replace(/\s+/g, " ");
  // Anchor at the start so "Unrealized Total P&L" or another row cannot match.
  const match = evidence.match(/^total\s+p\s*&\s*l\s*[:：-]?\s*(?:₹|Rs\.?\s*|INR\s*)?([+-]?(?:\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![\d.])/i);
  if (!match) return null;
  const confidence = Number(parsed.confidence);
  // Vision confidence scores are conservative and often differ slightly between
  // identical independent reads. Keep a high floor, but avoid rejecting clear rows
  // solely because the model reports 0.95-0.97 instead of 0.98+.
  if (!Number.isFinite(confidence) || confidence < 0.90) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) ? { label: label.toLowerCase(), evidence: evidence.toLowerCase(), value, confidence } : null;
}

async function extractTotalPnlPass(env, dataUrl, passNumber) {
  const instruction = passNumber === 1
    ? "Read the screenshot independently. Do not infer, calculate, or use any other P&L field."
    : "Perform a fresh independent verification of the screenshot. Do not copy assumptions from a prior reading. If the exact Total P&L row and value are not unmistakable, reject it.";
  const result = await env.AI.run(TOTAL_PNL_VISION_MODEL, {
    messages: [
      { role: "system", content: "Transcribe screenshot evidence conservatively. Accept ONLY the exact visible label Total P&L and the numeric value visually belonging to that same metric block/card. The label and value may be arranged vertically (label above or below the number) or horizontally; they do NOT need to share one text row. Identify the value by its visual grouping with the exact Total P&L label, not by proximity to other metric blocks. Ignore Realized/Realised P&L, Booked P&L, Unbooked P&L, Unrealized/Unrealised P&L, Day P&L, net P&L, individual legs/orders, and every other number. Never calculate, combine, or infer. Return JSON only." },
      { role: "user", content: instruction + " Return exactly four keys: label_text (exact label or null), evidence_text (the exact visible label and the number associated with it in the same visual metric block; normalize its transcription as \"Total P&L: [value]\" even when the screenshot places the label and number on separate vertical lines; or null), confidence (0 to 1), and rejected (boolean). Reject if the visual grouping is unclear, cropped, or ambiguous, or if the number could belong to a neighbouring metric. In that case set rejected=true and both text fields to null. Do not treat a different P&L label as equivalent." }
    ],
    response_format: { type: "json_object" },
    image: dataUrl,
    max_tokens: 160,
    temperature: 0
  });
  if (result === undefined || result === null) throw new Error("Workers AI returned an empty vision response");
  let normalized = normalizeAIJsonPayload(result);
  const parsed = typeof normalized === "string" ? extractJsonPayload(normalized) : normalized;
  if (!parsed || parsed.rejected === true) return null;
  return parseTotalPnlEvidence(parsed);
}

async function extractTotalPnlFromImage(env, dataUrl) {
  if (!env.AI || typeof env.AI.run !== "function") throw new Error("Workers AI binding AI is unavailable");
  if (typeof dataUrl !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) return null;
  // A single high-confidence read avoids spending a second Workers AI call on
  // clear screenshots. Medium-confidence readings still require independent
  // agreement; ambiguous labels/metric groupings are always rejected.
  const first = await extractTotalPnlPass(env, dataUrl, 1);
  if (!first) return null;
  if (first.confidence >= 0.95) return first.value;
  const second = await extractTotalPnlPass(env, dataUrl, 2);
  if (!second || first.label !== second.label || first.value !== second.value) return null;
  return first.value;
}
function bytesToBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}
function latestTradeScreenshotUrl(body) {
  const matches = [...String(body || "").matchAll(/!\[[^\]]*\]\((https:\/\/raw\.githubusercontent\.com\/mad7289\/Neti-Bharatam\/media\/uploads\/[^)\s]+)\)/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}
const MARKET_TRADE_CATEGORIES = new Set(["nifty", "sensex", "bank-nifty", "stocks", "bitcoin", "gold", "silver", "copper", "crude-oil"]);
const TOTAL_PNL_MARKET_CATEGORIES = new Set(["nifty", "sensex", "bank-nifty", "bitcoin", "gold", "silver", "copper", "crude-oil"]);
export function shouldExtractTotalPnlOnPublish({ status, category, tradeStatus, body }) {
  const normalizedStatus = String(tradeStatus || "").toLowerCase();
  const isIndexMarket = ["nifty", "sensex", "bank-nifty"].includes(String(category || ""));
  const eligibleStatus = normalizedStatus === "active" ||
    (isIndexMarket && normalizedStatus === "trade_closed");
  return status === "published" && TOTAL_PNL_MARKET_CATEGORIES.has(String(category || "")) &&
    eligibleStatus && Boolean(latestTradeScreenshotUrl(body));
}
// Admin reads the screenshot before publishing and shows the value in the
// Total P&L box. When Admin sends that checked value, it is used as-is and no
// Workers AI call runs at publish time.
export function confirmedTotalPnl(data, category) {
  if (data?.trade_pnl_confirmed !== true || !TOTAL_PNL_MARKET_CATEGORIES.has(String(category || ""))) return null;
  const raw = data?.trade_display_value;
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
export async function extractPublishedActiveTradeTotalPnl(env, post) {
  // A Global Markets chart shows no Total P&L. The AI took the price change at the
  // top of a Bitcoin chart (-375.81) for it. global-pnl.js calculates these trades.
  if (!["nifty", "sensex", "bank-nifty"].includes(String(post.category || ""))) return { value: null, status: "not_eligible" };
  if (!shouldExtractTotalPnlOnPublish(post)) return { value: null, status: "not_eligible" };
  if (Number.isFinite(post.confirmedValue)) return { value: post.confirmedValue, status: "admin_confirmed" };
  try {
    const screenshotUrl = latestTradeScreenshotUrl(post.body);
    const imageDataUrl = await fetchTradeScreenshotDataUrl(screenshotUrl);
    if (!imageDataUrl) {
      console.warn("[trade-pnl] screenshot unavailable; thumbnail left unchanged", {
        category: post.category, post_id: post.id ?? null
      });
      return { value: null, status: "screenshot_unavailable" };
    }
    const value = await extractTotalPnlFromImage(env, imageDataUrl);
    if (value === null) {
      console.warn("[trade-pnl] Total P&L not confirmed; thumbnail left unchanged", {
        category: post.category, post_id: post.id ?? null,
        reason: "exact Total P&L label/value was unclear, below confidence threshold, or independent reads disagreed"
      });
    } else {
      console.info("[trade-pnl] Total P&L captured", {
        category: post.category, post_id: post.id ?? null, value
      });
    }
    return { value, status: value === null ? "not_confirmed" : "captured" };
  } catch (error) {
    console.warn("[trade-pnl] extraction unavailable; thumbnail left unchanged", {
      category: post.category, post_id: post.id ?? null, error: error?.message || String(error)
    });
    return { value: null, status: "unavailable" };
  }
}
// A published follow-up's confirmed Total P&L becomes the thread thumbnail value.
// Drafts and follow-ups without a confirmed value never call this helper.
// ============================================================
// OPSTRA LIVE TOTAL P&L
// The NetiBharatam Opstra extension (opstra-pnl-extension/) runs in Chrome on
// the PC that has the Opstra paper-trade strategy open. It reads Opstra's own
// Total P&L number (no screenshots, no AI) and posts it here. The value goes to
// the matching open thread's thumbnail. D1: the open-thread list is edge-cached
// for 10 minutes; each post reads/updates one row and writes only on change.
// ============================================================
const OPSTRA_UNDERLYINGS = { NIFTY: "nifty", BANKNIFTY: "bank-nifty", SENSEX: "sensex" };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export function opstraCategory(underlying) {
  return OPSTRA_UNDERLYINGS[String(underlying || "").toUpperCase().replace(/\s+/g, "")] || null;
}
// Thread titles name the expiry month ("NIfty-January-OptionSelling",
// "Nifty-Feb-Option-Selling"); the strategy's legs give the month.
export function pickOpstraThread(roots, expiryMonth) {
  const list = Array.isArray(roots) ? roots : [];
  const index = MONTHS.indexOf(String(expiryMonth || "").slice(0, 3).toLowerCase());
  if (index >= 0) {
    const pattern = new RegExp("(^|[^a-z])(" + MONTH_NAMES[index] + "|" + MONTHS[index] + ")([^a-z]|$)", "i");
    const matches = list.filter(root => pattern.test(String(root.title || "")));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) return null;
  }
  return list.length === 1 ? list[0] : null;
}
export function parseOpstraPnlPayload(data) {
  const category = opstraCategory(data?.underlying);
  const value = Number(data?.total_pnl);
  if (!category || !Number.isFinite(value) || Math.abs(value) > 100000000) return null;
  const month = String(data?.expiry_month || "").slice(0, 3).toLowerCase();
  return { category, value: Math.round(value * 100) / 100, expiryMonth: MONTHS.includes(month) ? month : null };
}
function sameSecret(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
async function openTradeRoots(env, category) {
  const key = new Request("https://opstra-cache.netibharatam.internal/open-roots?category=" + encodeURIComponent(category));
  const cached = await readPublicCache(key);
  if (cached) return await cached.json();
  const rows = await env.DB.prepare("SELECT id,title FROM posts WHERE category=? AND status='published' AND parent_post_id IS NULL AND lower(COALESCE(trade_status,''))='active' ORDER BY id DESC LIMIT 20").bind(category).all();
  const roots = (rows.results || []).map(r => ({ id: Number(r.id), title: String(r.title || "") }));
  // The thread thumbnail shows the newest published entry that carries a
  // Total P&L (updates are chained: each one's parent is the previous one),
  // so that entry is updated together with the root. Cached with the roots.
  for (const root of roots) {
    const latest = await env.DB.prepare(`WITH RECURSIVE thread(id) AS (
        SELECT ? UNION ALL SELECT p.id FROM posts p JOIN thread t ON p.parent_post_id = t.id
      )
      SELECT p.id FROM posts p JOIN thread t ON p.id = t.id
      WHERE p.id <> ? AND p.status = 'published' AND p.trade_display_value IS NOT NULL
      ORDER BY p.created_at DESC, p.id DESC LIMIT 1`).bind(root.id, root.id).all();
    root.latest_value_id = latest.results?.[0] ? Number(latest.results[0].id) : null;
  }
  await writePublicCache(key, new Response(JSON.stringify(roots), { headers: { "Content-Type": "application/json" } }), 600);
  return roots;
}
export async function handleOpstraPnl(request, env) {
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (!env.OPSTRA_SYNC_KEY) return reply({ error: "Opstra sync is not configured. Add the OPSTRA_SYNC_KEY Worker secret." }, 503);
  if (!sameSecret(request.headers.get("X-Opstra-Key"), env.OPSTRA_SYNC_KEY)) return reply({ error: "Invalid sync key" }, 401);
  let data;
  try { data = await request.json(); } catch { return reply({ error: "Invalid JSON" }, 400); }
  const parsed = parseOpstraPnlPayload(data);
  if (!parsed) return reply({ error: "underlying (NIFTY, BANKNIFTY or SENSEX) and a numeric total_pnl are required" }, 400);
  const thread = pickOpstraThread(await openTradeRoots(env, parsed.category), parsed.expiryMonth);
  if (!thread) return reply({ updated: false, status: "no_matching_open_thread", category: parsed.category, expiry_month: parsed.expiryMonth });
  const result = await env.DB.prepare(`UPDATE posts SET trade_display_value=?,updated_at=CURRENT_TIMESTAMP
      WHERE id IN (?, ?) AND (trade_display_value IS NULL OR trade_display_value<>?)
      AND EXISTS (SELECT 1 FROM posts r WHERE r.id=? AND r.category=? AND r.parent_post_id IS NULL AND lower(COALESCE(r.trade_status,''))='active')`)
    .bind(parsed.value, thread.id, thread.latest_value_id ?? thread.id, parsed.value, thread.id, parsed.category).run();
  const changed = Number(result?.meta?.changes || 0) > 0;
  return reply({ updated: changed, status: changed ? "updated" : "unchanged", thread_id: thread.id, thread_title: thread.title, total_pnl: parsed.value });
}

export async function updateThreadThumbnailPnl(env, postId, displayValue) {
  if (displayValue === null || displayValue === undefined || !Number.isFinite(Number(displayValue))) return null;
  const result = await env.DB.prepare(`
    WITH RECURSIVE thread(id, parent_post_id) AS (
      SELECT id, parent_post_id FROM posts WHERE id = ?
      UNION
      SELECT p.id, p.parent_post_id FROM posts p JOIN thread t ON p.id = t.parent_post_id
    ),
    root AS (SELECT id FROM thread WHERE parent_post_id IS NULL LIMIT 1)
    UPDATE posts SET trade_display_value = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = (SELECT id FROM root)
    RETURNING id
  `).bind(Number(postId), Number(displayValue)).first();
  if (!result?.id) throw new Error("Unable to resolve thread root for Total P&L");
  return Number(result.id);
}
async function fetchTradeScreenshotDataUrl(imageUrl) {
  let parsed;
  try { parsed = new URL(imageUrl); } catch { return null; }
  if (parsed.hostname !== "raw.githubusercontent.com" ||
      !parsed.pathname.startsWith("/mad7289/Neti-Bharatam/media/uploads/")) return null;
  const response = await fetch(imageUrl);
  if (!response.ok) return null;
  const contentType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(contentType)) return null;
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > 3000000) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 3000000) return null;
  return "data:" + contentType + ";base64," + bytesToBase64(bytes);
}

const STOCK_TRADE_QUANTITY = 50;
const STOCK_PRICE_VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";

export function parseExplicitStockEntryPrice(body) {
  const source = String(body || "").replace(/\r/g, "\n");
  const match = source.match(/\b(?:entry\s+price|current\s+trading\s+price|current\s+traded\s+price|current\s+price)\b\s*(?:is|:|=|-)?\s*(?:₹|Rs\.?\s*|INR\s*)?([0-9][0-9,]*(?:\.\d+)?)(?![\d.])/i);
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function resolveStockEntryPrice(root) {
  const explicit = parseExplicitStockEntryPrice(root?.body);
  if (explicit !== null) return explicit;
  const saved = Number(root?.stock_entry_price);
  return Number.isFinite(saved) && saved > 0 ? saved : null;
}

// Shares used for the thumbnail P&L. Admin can set it per trade; 50 by default.
// Optional current price typed in Admin when the screenshot cannot be read.
export function normalizeStockPriceOverride(value) {
  if (value === null || value === undefined || value === "") return null;
  const price = Number(String(value).replace(/[₹,\s]/g, ""));
  return Number.isFinite(price) && price > 0 && price < 10000000 ? price : null;
}

export function normalizeStockQuantity(value) {
  if (value === null || value === undefined || value === "") return null;
  const quantity = Number(value);
  return Number.isInteger(quantity) && quantity > 0 && quantity <= 1000000 ? quantity : null;
}

// The first screenshot in the thread's first post is where the entry price is read from.
export function firstTradeScreenshotUrl(body) {
  const match = String(body || "").match(/!\[[^\]]*\]\((https:\/\/raw\.githubusercontent\.com\/mad7289\/Neti-Bharatam\/media\/uploads\/[^)\s]+)\)/);
  return match ? match[1] : null;
}

// Explicitly labelled price in the original post always wins. Only when
// none of the accepted labels is present do we OCR its first screenshot.
export async function resolveStockEntryPriceFromRoot(env, root, readImagePrice) {
  const explicit = parseExplicitStockEntryPrice(root?.body);
  if (explicit !== null) return { value: explicit, source: "text" };
  const imageUrl = firstTradeScreenshotUrl(root?.body);
  if (!imageUrl) return null;
  const fromImage = await readImagePrice(env, imageUrl);
  return Number.isFinite(fromImage) && fromImage > 0
    ? { value: fromImage, source: "screenshot" }
    : null;
}

export function parseStockCurrentPriceEvidence(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const label = String(parsed.label_text || "").trim().replace(/\s+/g, " ");
  if (!/^current\s+traded\s+price$/i.test(label)) return null;
  const evidence = String(parsed.evidence_text || "").trim().replace(/\s+/g, " ");
  const match = evidence.match(/^current\s+traded\s+price\s*[:：= -]?\s*(?:₹|Rs\.?\s*|INR\s*)?([0-9][0-9,]*(?:\.\d+)?)(?![\d.])/i);
  const confidence = Number(parsed.confidence);
  if (!match || !Number.isFinite(confidence) || confidence < 0.90) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? { label: "current traded price", evidence: evidence.toLowerCase(), value } : null;
}

export function calculateStockPerformance(entryPrice, currentPrice, quantity = STOCK_TRADE_QUANTITY) {
  const entry = Number(entryPrice), current = Number(currentPrice);
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(current) || current <= 0) return null;
  const shares = normalizeStockQuantity(quantity) ?? STOCK_TRADE_QUANTITY;
  const points = Number((current - entry).toFixed(4));
  return { entry_price: entry, current_price: current, quantity: shares,
    points, pnl_amount: Number((points * shares).toFixed(2)),
    change_percent: Number(((points / entry) * 100).toFixed(2)) };
}

// The SELL quote is a validation signal only. The candle C/Close value is
// historical candle data, not a substitute for the live traded-price marker.
export function parseStockQuoteEvidence(parsed) {
  if (!parsed || typeof parsed !== "object") return null;
  const confidence = Number(parsed.quote_confidence);
  if (!Number.isFinite(confidence) || confidence < 0.90) return null;
  const match = String(parsed.sell_price ?? "").replace(/₹|Rs\.?|INR/gi, "").trim()
    .match(/^([0-9][0-9,]*(?:\.\d+)?)$/);
  const number = match ? Number(match[1].replace(/,/g, "")) : NaN;
  return Number.isFinite(number) && number > 0 ? number : null;
}

// Never replace an ambiguous marker with a quote or candle close. If the
// marker and readable SELL quote disagree materially, reject the screenshot
// rather than saving a plausible but unverified price.
export function chooseStockCurrentPrice(marker, quote) {
  const markerValue = Number(marker?.value);
  const hasMarker = Number.isFinite(markerValue) && markerValue > 0;
  const hasQuote = Number.isFinite(quote) && quote > 0;
  if (!hasMarker) return null;
  if (hasQuote && Math.abs(markerValue - quote) / quote > 0.005) return null;
  return markerValue;
}

async function extractStockCurrentPricePass(env, dataUrl, passNumber) {
  const instruction = passNumber === 1
    ? "Read the highlighted live traded-price marker and independently read the SELL quote for validation."
    : "Make a fresh independent reading of the highlighted live traded-price marker and SELL quote for validation.";
  const result = await env.AI.run(STOCK_PRICE_VISION_MODEL, {
    messages: [
      { role: "system", content: "You are reading a stock chart screenshot. Identify ONLY the live traded-price marker at the far RIGHT EDGE of the chart price scale, aligned with the current-price horizontal line. It is the highlighted green marker when price is rising or red when falling, often with a countdown timer directly below it. Read the number inside that highlighted marker, not a nearby label. Explicitly reject the black/grey crosshair label aligned with the mouse cursor dashed line, blue drawing/alert labels, support/resistance labels, moving averages, indicators, volume, and every candle OHLC value. Separately read the SELL quote box only as an independent validation value; it is NOT a replacement for the marker. Never use the title-row C/Close value as current price. If the marker is unclear, return null. Return JSON only." },
      { role: "user", content: instruction + " Return exactly these keys: label_text (exactly 'Current traded price' or null), evidence_text (normalize as 'Current traded price: [number]' or null), confidence (0 to 1, for the highlighted right-edge marker), sell_price (number from the SELL quote box or null), quote_confidence (0 to 1 for that SELL quote), and rejected (boolean). Never infer, substitute, or guess any number." }
    ],
    response_format: { type: "json_object" }, image: dataUrl, max_tokens: 160, temperature: 0
  });
  if (result === undefined || result === null) throw new Error("Workers AI returned an empty stock-price vision response");
  const normalized = normalizeAIJsonPayload(result);
  const parsed = typeof normalized === "string" ? extractJsonPayload(normalized) : normalized;
  if (!parsed || typeof parsed !== "object") {
    console.warn("Stocks OCR pass rejected:", JSON.stringify({ pass: passNumber, reason: "invalid_or_empty_json" }));
    return null;
  }
  if (parsed.rejected === true) {
    console.warn("Stocks OCR pass rejected:", JSON.stringify({ pass: passNumber, reason: "vision_model_rejected_marker" }));
    return null;
  }
  const marker = parseStockCurrentPriceEvidence(parsed);
  const quote = parseStockQuoteEvidence(parsed);
  if (!marker) {
    console.warn("Stocks OCR pass rejected:", JSON.stringify({
      pass: passNumber, reason: "marker_not_confirmed",
      label_text: String(parsed.label_text || "").slice(0, 80),
      evidence_text: String(parsed.evidence_text || "").slice(0, 120),
      confidence: Number.isFinite(Number(parsed.confidence)) ? Number(parsed.confidence) : null
    }));
    return null;
  }
  const value = chooseStockCurrentPrice(marker, quote);
  if (value === null) {
    const quoteDifferencePercent = quote ? Number((Math.abs(marker.value - quote) / quote * 100).toFixed(3)) : null;
    console.warn("Stocks OCR pass rejected:", JSON.stringify({
      pass: passNumber, reason: quote ? "marker_sell_quote_mismatch" : "marker_validation_failed",
      marker_price: marker.value, sell_quote: quote, quote_difference_percent: quoteDifferencePercent
    }));
    return null;
  }
  console.info("Stocks OCR pass accepted:", JSON.stringify({
    pass: passNumber, marker_price: value, sell_quote: quote,
    confidence: Number(parsed.confidence)
  }));
  return { value };
}

export async function extractStockCurrentPriceFromImage(env, dataUrl) {
  if (!env.AI || typeof env.AI.run !== "function") throw new Error("Workers AI binding AI is unavailable");
  if (typeof dataUrl !== "string" || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) return null;
  // Always perform both independent reads, even when the first is unclear or
  // conflicts with the SELL quote. A single failed pass must not short-circuit
  // the required two-reading verification.
  const first = await extractStockCurrentPricePass(env, dataUrl, 1);
  const second = await extractStockCurrentPricePass(env, dataUrl, 2);
  if (!first || !second) {
    console.warn("Stocks OCR screenshot not confirmed:", JSON.stringify({
      reason: "one_or_both_independent_reads_rejected",
      first_price: first?.value ?? null, second_price: second?.value ?? null
    }));
    return null;
  }
  if (first.value !== second.value) {
    console.warn("Stocks OCR screenshot not confirmed:", JSON.stringify({
      reason: "independent_readings_disagree",
      first_price: first.value, second_price: second.value
    }));
    return null;
  }
  return first.value;
}

// Admin crops the coloured current-price marker from the chart (green/red box on
// the right price axis) and sends it here. Reading one clear label is far more
// reliable than reading the whole chart, where crosshair and line labels confuse
// the model. Two independent reads must agree.
export function parseStockMarkerReading(parsed) {
  if (!parsed || typeof parsed !== "object" || parsed.rejected === true) return null;
  const match = String(parsed.price ?? "").replace(/₹|Rs\.?|INR|\s/gi, "").match(/^([0-9][0-9,]*(?:\.\d+)?)$/);
  const confidence = Number(parsed.confidence);
  if (!match || !Number.isFinite(confidence) || confidence < 0.90) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function isStockMarkerImage(dataUrl) {
  return typeof dataUrl === "string" && dataUrl.length <= 300000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(dataUrl);
}

export async function readStockPriceFromMarkerImage(env, dataUrl) {
  if (!isStockMarkerImage(dataUrl) || !env.AI || typeof env.AI.run !== "function") return null;
  const readOnce = async () => {
    const result = await env.AI.run(STOCK_PRICE_VISION_MODEL, {
      messages: [
        { role: "system", content: "The image is a small coloured price label cropped from a stock chart. It shows a price on the top line (for example 871.20) and usually a countdown timer on the second line (for example 01:46:42). Read ONLY the price on the top line, exactly as printed. Never read the timer. Return JSON only." },
        { role: "user", content: "Return exactly these keys: price (the top-line number as printed, or null if unreadable), confidence (0 to 1), rejected (boolean)." }
      ],
      response_format: { type: "json_object" }, image: dataUrl, max_tokens: 80, temperature: 0
    });
    if (result === undefined || result === null) return null;
    const normalized = normalizeAIJsonPayload(result);
    return parseStockMarkerReading(typeof normalized === "string" ? extractJsonPayload(normalized) : normalized);
  };
  try {
    const first = await readOnce();
    if (first === null) return null;
    const second = await readOnce();
    return second !== null && Math.abs(first - second) < 0.005 ? first : null;
  } catch (error) {
    console.warn("Stocks marker read failed:", error?.message || error);
    return null;
  }
}

async function extractStockCurrentPriceFromBody(env, body) {
  return await extractStockCurrentPriceFromUrl(env, latestTradeScreenshotUrl(body));
}

// Reads the current traded price from one screenshot URL. Used for the first
// screenshot of a stock thread (entry price) and for the latest update.
export function isWorkersAiDailyQuotaError(error) {
  const message = String(error?.message || error || "");
  return /(?:4006|daily free allocation|used up.*(?:neurons|allocation)|(?:neurons|allocation).*exhausted)/i.test(message);
}

export async function extractStockCurrentPriceFromUrl(env, imageUrl) {
  if (!imageUrl) return null;
  try {
    const dataUrl = await fetchTradeScreenshotDataUrl(imageUrl);
    return dataUrl ? await extractStockCurrentPriceFromImage(env, dataUrl) : null;
  } catch (error) {
    if (isWorkersAiDailyQuotaError(error)) {
      console.warn("Stocks current-price extraction paused: Workers AI daily free quota exhausted.");
      throw error;
    }
    console.warn("Stocks current-price extraction failed:", error?.message || error);
    return null;
  }
}

async function getStockThreadRoot(env, postId) {
  return await env.DB.prepare(`
    WITH RECURSIVE ancestors(id,parent_post_id,category,body,stock_entry_price,stock_current_price,stock_quantity,stock_symbol) AS (
      SELECT id,parent_post_id,category,body,stock_entry_price,stock_current_price,stock_quantity,stock_symbol FROM posts WHERE id=?
      UNION
      SELECT p.id,p.parent_post_id,p.category,p.body,p.stock_entry_price,p.stock_current_price,p.stock_quantity,p.stock_symbol
      FROM posts p JOIN ancestors a ON p.id=a.parent_post_id
    )
    SELECT id,category,body,stock_entry_price,stock_current_price,stock_quantity,stock_symbol FROM ancestors
    WHERE parent_post_id IS NULL LIMIT 1
  `).bind(Number(postId)).first();
}

// Read the newest published screenshot-bearing post in the complete thread,
// including the root post when no newer follow-up screenshot exists.
async function getLatestStockThreadScreenshotBody(env, rootId) {
  const row = await env.DB.prepare(`
    WITH RECURSIVE thread(id) AS (
      SELECT id FROM posts WHERE id=?
      UNION
      SELECT p.id FROM posts p JOIN thread t ON p.parent_post_id=t.id
    )
    SELECT p.body FROM posts p JOIN thread t ON p.id=t.id
    WHERE p.status='published'
      AND instr(p.body, 'raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/') > 0
    ORDER BY p.created_at DESC, p.id DESC LIMIT 1
  `).bind(Number(rootId)).first();
  return row?.body || null;
}


export function normalizeNseStockSymbol(value) {
  const raw = String(value || "").trim().toUpperCase().replace(/\.NS$/i, "");
  if (!raw) return null;
  return /^[A-Z0-9][A-Z0-9&.-]{0,29}$/.test(raw) ? raw : null;
}
export function isNseMarketWindow(clock) {
  if (!clock || !["Mon", "Tue", "Wed", "Thu", "Fri"].includes(String(clock.weekday || ""))) return false;
  const minutes = Number(clock.hour) * 60 + Number(clock.minute);
  return Number.isFinite(minutes) && minutes >= 555 && minutes <= 930;
}
export function parseYahooNseChartQuote(payload, expectedSymbol, nowSeconds = Math.floor(Date.now() / 1000)) {
  const result = payload?.chart?.result?.[0], meta = result?.meta;
  if (!result || payload?.chart?.error || String(meta?.currency || "").toUpperCase() !== "INR") return null;
  if (String(meta?.symbol || "").toUpperCase() !== String(expectedSymbol || "").toUpperCase()) return null;
  const price = Number(meta?.regularMarketPrice), stamp = Number(meta?.regularMarketTime);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(stamp)) return null;
  if (stamp > nowSeconds + 120 || nowSeconds - stamp > 20 * 60) return null;
  return { price: Math.round(price * 100) / 100, timestamp: stamp, symbol: String(meta.symbol) };
}
async function fetchYahooNseQuote(symbol) {
  const yahooSymbol = symbol + ".NS";
  const url = "https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(yahooSymbol) + "?range=1d&interval=1m&includePrePost=false";
  const response = await fetch(url, { headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatam/1.0; +https://neti-bharatam.pages.dev)" }, cf: { cacheTtl: 0, cacheEverything: false } });
  if (!response.ok) throw new Error("Yahoo Finance returned HTTP " + response.status + " for " + yahooSymbol);
  const quote = parseYahooNseChartQuote(await response.json(), yahooSymbol);
  if (!quote) throw new Error("Yahoo Finance returned a missing, stale, or invalid INR quote for " + yahooSymbol);
  return quote;
}
export async function refreshOpenStockTradesFromYahoo(env) {
  await ensureTradeStatusSchema(env);
  const selected = await env.DB.prepare("SELECT id,stock_entry_price,stock_current_price,stock_quantity,stock_symbol FROM posts WHERE category='stocks' AND status='published' AND lower(COALESCE(trade_status,''))='active' AND parent_post_id IS NULL AND stock_symbol IS NOT NULL AND TRIM(stock_symbol)<>'' AND stock_entry_price>0 ORDER BY id LIMIT 100").all();
  const trades = selected.results || [], quotes = new Map();
  let updated = 0, unchanged = 0, failed = 0;
  for (const trade of trades) {
    const symbol = normalizeNseStockSymbol(trade.stock_symbol);
    if (!symbol) { failed++; continue; }
    let quote = quotes.get(symbol);
    if (quote === undefined) {
      try { quote = await fetchYahooNseQuote(symbol); }
      catch (error) { quote = null; console.warn("Yahoo Finance stock quote failed for " + symbol + ":", error?.message || error); }
      quotes.set(symbol, quote);
    }
    if (!quote) { failed++; continue; }
    const performance = calculateStockPerformance(Number(trade.stock_entry_price), quote.price, normalizeStockQuantity(trade.stock_quantity) ?? STOCK_TRADE_QUANTITY);
    if (!performance) { failed++; continue; }
    const result = await env.DB.prepare("UPDATE posts SET stock_current_price=?,stock_points=?,stock_pnl_amount=?,stock_change_percent=?,trade_display_value=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND category='stocks' AND status='published' AND lower(COALESCE(trade_status,''))='active' AND stock_symbol=? AND (stock_current_price IS NULL OR ABS(stock_current_price-?)>0.000001)").bind(performance.current_price,performance.points,performance.pnl_amount,performance.change_percent,performance.points,Number(trade.id),symbol,performance.current_price).run();
    if (Number(result?.meta?.changes || 0) > 0) updated++; else unchanged++;
  }
  return { scanned: trades.length, updated, unchanged, failed, symbols: quotes.size };
}

export async function updateStockThreadPerformance(env, rootId, entryPrice, currentPrice, quantity) {
  const performance = calculateStockPerformance(entryPrice, currentPrice, quantity);
  if (!performance) return null;
  const result = await env.DB.prepare(`
    UPDATE posts SET stock_entry_price=?,stock_current_price=?,stock_quantity=?,stock_points=?,
      stock_pnl_amount=?,stock_change_percent=?,trade_display_value=?,
      updated_at=CURRENT_TIMESTAMP
    WHERE id=? AND category='stocks'
  `).bind(performance.entry_price,performance.current_price,performance.quantity,performance.points,
    performance.pnl_amount,performance.change_percent,performance.points,Number(rootId)).run();
  return Number(result?.meta?.changes || 0) > 0 ? performance : null;
}

async function processStockTradePost(env, { postId, parentId = null, body, isFollowup = false, refreshEntry = false, quantity = null, currentPriceOverride = null, markerImage = null }) {
  const manualCurrentPrice = normalizeStockPriceOverride(currentPriceOverride);
  if (isFollowup && !latestTradeScreenshotUrl(body) && normalizeStockQuantity(quantity) === null && manualCurrentPrice === null) return { status: "screenshot_missing", performance: null };
  const root = await getStockThreadRoot(env, parentId || postId);
  const rootId = Number(root?.id || postId || 0);
  if (!rootId || root?.category !== "stocks") return { status: "not_eligible", performance: null };
  const shares = normalizeStockQuantity(quantity) ?? normalizeStockQuantity(root.stock_quantity) ?? STOCK_TRADE_QUANTITY;
  // Preserve the original entry price on follow-ups. When the root post is
  // republished, re-evaluate its explicit labelled price first, then its first
  // screenshot as the fallback.
  const savedEntryPrice = Number(root.stock_entry_price);
  let entryPrice = Number.isFinite(savedEntryPrice) && savedEntryPrice > 0 && !(refreshEntry && !isFollowup) ? savedEntryPrice : null;
  if (entryPrice === null) entryPrice = root?.stock_symbol ? parseExplicitStockEntryPrice(root?.body) : (await resolveStockEntryPriceFromRoot(env, root, extractStockCurrentPriceFromUrl))?.value ?? null;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return { status: "entry_price_unconfirmed", performance: null };

  // A saved NSE symbol opts this trade into Yahoo Finance and bypasses screenshot OCR.
  if (root.stock_symbol) {
    const savedCurrent = Number(root.stock_current_price);
    const currentPrice = manualCurrentPrice ?? (Number.isFinite(savedCurrent) && savedCurrent > 0 ? savedCurrent : entryPrice);
    const performance = await updateStockThreadPerformance(env, rootId, entryPrice, currentPrice, shares);
    return performance ? { status: "captured", performance, source: "yahoo_finance" } : { status: "thread_not_updated", performance: null };
  }
  // Legacy screenshot OCR remains available for Stocks threads without an NSE symbol.
  // An admin-typed current price wins; the screenshot read is skipped then.
  // Next, the marker label that Admin cropped from the latest screenshot.
  const markerPrice = manualCurrentPrice === null && markerImage ? await readStockPriceFromMarkerImage(env, markerImage) : null;
  const typedOrMarkerPrice = manualCurrentPrice ?? markerPrice;
  const latestScreenshotBody = typedOrMarkerPrice === null ? await getLatestStockThreadScreenshotBody(env, rootId) : null;
  const currentPrice = typedOrMarkerPrice !== null
    ? typedOrMarkerPrice
    : latestScreenshotBody
      ? await extractStockCurrentPriceFromBody(env, latestScreenshotBody)
      : entryPrice;
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    if (normalizeStockQuantity(quantity) !== null) {
      await env.DB.prepare("UPDATE posts SET stock_quantity=? WHERE id=? AND category='stocks'").bind(shares, rootId).run();
    }
    return { status: "current_price_unconfirmed", performance: null };
  }
  const performance = await updateStockThreadPerformance(env, rootId, entryPrice, currentPrice, shares);
  return performance ? { status: "captured", performance } : { status: "thread_not_updated", performance: null };
}

// Common Workers AI caller used by story generation, quiz generation, and AI test.
async function runAutomationAI(env, prompt, maxTokens=3500, model=AI_MODEL) {
  if(!env.AI || typeof env.AI.run!=="function") throw new Error("Workers AI binding AI is missing. Add the Workers AI binding named AI.");
  const result=await env.AI.run(model,{
    messages:[
      {role:"system",content:"Follow the user's requested output schema exactly. Return one complete, valid JSON object only. Do not add markdown fences, explanations, or commentary. Generate only the fields requested in the user message; do not add extra fields."},
      {role:"user",content:prompt}
    ],
    response_format:{type:"json_object"},
    max_tokens:maxTokens,
    temperature:0.2
  });
  if(result===undefined||result===null) throw new Error("Workers AI returned an empty response");
  return normalizeAIJsonPayload(result);
}
// Translation helper uses the existing Workers AI binding and never falls back to a paid external API.
function countStoryLines(text) { return String(text||"").split(/\n+/).map(x=>x.trim()).filter(Boolean).length; }
// Normalize story text as 15–20 short display lines; paragraphs are not required.
function normalizeEnglishStoryLines(text) {
  return String(text||"").replace(/\\n/g,"\n")
    .split(/\r?\n+/).map(line=>line.replace(/^\s*\d+[.)]\s*/,"").trim())
    .filter(Boolean);
}
// Generates one complete English story, then creates its child-friendly Telugu version.
async function generateDailyStory(env, publishDate=indiaDateKey()) {
  const p=indiaClockParts(new Date(publishDate+"T12:00:00Z"));
  const theme=STORY_THEMES[p.weekday];
  if(!theme) return {generated:false,reason:"No story is scheduled for Sunday"};

  const subject=chooseStorySubject(publishDate,p.weekday);
  if(!subject) throw new Error("No curated story subject is configured for "+p.weekday);

  // Use recent titles only as a no-repeat hint; this does not modify published stories.
  let recentTitles=[];
  try {
    const recent=await env.DB.prepare(
      "SELECT title FROM posts WHERE category='stories' AND status='published' ORDER BY created_at DESC LIMIT 8"
    ).all();
    recentTitles=(recent.results||[])
      .map(row=>String(row.title||"").replace(/\[\[EN\]\]|\[\[TE\]\]/g," ").replace(/\s+/g," ").trim().slice(0,120))
      .filter(Boolean);
  } catch(error) {
    console.warn("Could not read recent story titles for subject rotation:",String(error));
  }

  const prompt=[
    "Write an engaging, fact-checked children's story for Neti Bharatam.",
    "Date: "+publishDate,
    "Today's theme: "+theme,
    "REQUIRED SUBJECT — use this exact subject; do not replace it with a fable: "+subject,
    "Avoid repeating the person, event or central subject in these recent published story titles: "+(recentTitles.join(" | ")||"None available"),
    "Build one clear narrative around this specific person or event. Start close to the interesting moment, show the real challenge, the actions and turning point, and finish with the documented outcome.",
    "Every line must add a new action, obstacle, decision, verified fact or consequence. Delete repeated praise, repeated lessons, long introductions, decorative descriptions and second endings.",
    "Do not use an imaginary tree, forest, animal, village child or generic fable as the main subject. Do not add a separate moral; let the events speak for themselves.",
    "For real people and events, use only well-established facts. Never invent dates, statistics, achievements, private thoughts, quotes or conversations. If a detail is uncertain, leave it out. Do not turn guesses into facts.",
    "For mythology and folklore, clearly identify the tradition and do not present it as modern verified history. For fictional horror or invented adventure, clearly label both language titles as Fiction / కల్పిత కథ. For historical and inspirational subjects, use only documented facts and never invent scenes, dialogue or private thoughts.",
    "Use simple, fluent English for children in Grades 3–6. Keep it lively, clear and child-safe.",
    "Write exactly 15–20 short, clear display lines. Each line should contain one or two simple complete sentences. Paragraphs and blank lines are NOT required; put each line on its own line.",
    "Return only valid JSON with title_en as a string, lines_en as an array of 15–20 short line strings, and body_en as those same lines joined with newline characters. Do not return a single paragraph or add blank lines."
  ].join("\n");

  let story;
  let titleEn="";
  let bodyEn="";
  let englishError="";
  // One bounded retry handles occasional incomplete/mis-shaped model output.
  for(let attempt=1;attempt<=2;attempt++) {
    try {
      const retryPrompt=attempt===1?prompt:[
        prompt,
        "IMPORTANT RETRY: Your previous response did not contain 15–20 separate story lines. Return a complete, correctly structured JSON object now.",
        "Return title_en, lines_en (an array of exactly 15 separate short lines), and body_en (the same lines joined with newline characters).",
        "Each array item must be one complete short line with one or two simple sentences. Do not return one long paragraph. Do not stop mid-sentence. No extra text."
      ].join("\n\n");
      story=await runAutomationAI(env,retryPrompt,attempt===1?3400:3000,AI_MODEL);
      titleEn=String(story?.title_en??story?.title??story?.headline_en??"").trim();
      // Prefer the explicit lines array; keep each generated line intact.
      const rawLines=Array.isArray(story?.lines_en) ? story.lines_en
        : Array.isArray(story?.paragraphs_en) ? story.paragraphs_en
        : null;
      bodyEn=rawLines
        ? rawLines.map(x=>String(x||"").trim()).filter(Boolean).join("\n")
        : String(story?.body_en??story?.body??story?.story??story?.content??story?.text??"").replace(/\\n/g,"\n").trim();
      const candidateLines=normalizeEnglishStoryLines(bodyEn);
      if(titleEn && candidateLines.length>=15 && candidateLines.length<=20) {
        bodyEn=candidateLines.join("\n");
        break;
      }
      if(!titleEn || !bodyEn) {
        englishError="AI response did not include both title_en and body_en (keys: "+Object.keys(story||{}).join(", ")+")";
      } else {
        englishError="AI returned only "+candidateLines.length+" usable lines; exactly 15–20 short lines are required.";
      }
    } catch(error) {
      englishError=error?.message||String(error);
      console.error("English story generation attempt "+attempt+" failed:",error);
    }
  }
  if(!titleEn||!bodyEn) {
    throw new Error("English story generation failed after 2 bounded attempts: "+englishError);
  }
  if(titleEn.length>200||bodyEn.length>12000) {
    throw new Error("English story exceeded the allowed size (title: "+titleEn.length+"/200 characters; body: "+bodyEn.length+"/12000 characters)");
  }

  const englishLines=normalizeEnglishStoryLines(bodyEn);
  if(englishLines.length<15||englishLines.length>20) {
    throw new Error("English story needs 15–20 short lines after 2 bounded attempts (received "+englishLines.length+"): "+englishError);
  }
  bodyEn=englishLines.join("\n");

  // Translate in two smaller batches of display lines to reduce truncation.
  const teluguLines=[];
  let titleTe="";
  for(let offset=0;offset<englishLines.length;offset+=8) {
    const batch=englishLines.slice(offset,offset+8);
    const teluguPrompt=[
      "You are a native Telugu children's story writer from Andhra Pradesh or Telangana.",
      "Translate ONLY the English paragraphs supplied below into natural, fluent Telugu for children in Classes 3–6.",
      "Use simple everyday Telugu and natural Telugu word order. Avoid bookish, Sanskrit-heavy or uncommon words, awkward literal translations and unnecessary English words.",
      "Preserve every event, name, date, place, fact and feeling. Do not add, remove or change events. Do not invent dialogue or a separate moral.",
      "Return exactly "+batch.length+" Telugu short lines, one for each English line, in the same order. Do not merge, split, omit or add lines.",
      "Keep every line complete. Paragraphs are not required. Return only valid JSON with title_te, lines_te as an array of separate lines, and body_te as the same lines joined with newline characters. No markdown or commentary.",
      "ENGLISH TITLE: "+titleEn,
      "ENGLISH PARAGRAPHS:\n"+batch.map((p,i)=>(offset+i+1)+". "+p).join("\n")
    ].join("\n\n");
    let translated;
    try {
      translated=await runAutomationAI(env,teluguPrompt,1800,STORY_TRANSLATION_MODEL);
    } catch(error) {
      console.error("Telugu story translation batch "+(Math.floor(offset/8)+1)+" failed:",error);
      throw new Error("Telugu story translation failed in batch "+(Math.floor(offset/8)+1)+": "+(error?.message||String(error)));
    }
    const batchTitle=String(translated?.title_te||"").trim();
    const translatedLines=Array.isArray(translated?.lines_te)
      ? translated.lines_te.map(x=>String(x||"").trim()).filter(Boolean)
      : normalizeEnglishStoryLines(translated?.body_te||"");
    if(!batchTitle||translatedLines.length!==batch.length) {
      throw new Error("Telugu translation batch "+(Math.floor(offset/8)+1)+" returned "+translatedLines.length+" lines; expected "+batch.length+".");
    }
    if(!titleTe) titleTe=batchTitle;
    teluguLines.push(...translatedLines);
  }
  const bodyTe=teluguLines.join("\n");
  if(!titleTe||!bodyTe) throw new Error("Telugu translation did not return both title_te and body_te.");
  if(titleTe.length>200||bodyTe.length>16000) throw new Error("AI-generated Telugu localization exceeded the allowed size.");
  if(countStoryLines(bodyEn)<15||countStoryLines(bodyEn)>20||countStoryLines(bodyTe)<15||countStoryLines(bodyTe)>20) {
    throw new Error("AI-generated story must contain 15–20 short display lines in both languages.");
  }

  return {
    generated:true,
    publish_date:publishDate,
    title_en:titleEn,
    title_te:titleTe,
    body_en:bodyEn,
    body_te:teluguLines.join("\n"),
    theme,
    subject,
    ai_models:{english:AI_MODEL,telugu:STORY_TRANSLATION_MODEL}
  };
}

// Builds and maintains a seven-day bilingual queue independently for each Education category.
const QUEUE_CATEGORIES = ["stories","science","maths"];
const SCIENCE_QUEUE_TOPICS = [
  "Balloon rocket: demonstrate action and reaction using a balloon, straw and string",
  "Strong paper bridge: test folds and shapes that make paper support more weight",
  "Water filtration model using gravel, sand and cotton; explain why filtered water is not automatically safe to drink",
  "Static electricity with a balloon and tiny paper pieces",
  "Make a simple periscope and explain reflection of light",
  "Plant transpiration experiment using a clear bag around a leafy branch",
  "Density tower using safe household liquids with adult supervision"
];
const MATHS_QUEUE_TOPICS = [
  "BODMAS with clear step-by-step examples",
  "Fast multiplication using splitting and distributive property",
  "Fractions: compare, simplify and add unlike fractions",
  "Percentages made easy using 10%, 5% and 1% building blocks",
  "Mental maths: multiply numbers close to 100",
  "Ratio and proportion using everyday examples",
  "Square numbers and quick patterns"
];

// Class-wise curriculum map: original lessons align to NCERT and State Board
// learning objectives for Classes 6–10; textbook wording and exercises are not copied.
const EDUCATION_CURRICULUM_TOPICS = {
  science: {
    6:["components of food and balanced nutrition","sorting materials by observable properties","separation of substances in everyday mixtures","measurement of length and types of motion","shadows, pinhole cameras and straight-line travel of light","water cycle and responsible water use"],
    7:["nutrition in plants and photosynthesis","heat transfer and temperature","acids, bases and indicators using safe household examples","physical and chemical changes","weather, climate and adaptation","electric circuits using low-voltage cells and bulbs"],
    8:["microorganisms and useful applications","force, pressure and friction","sound production and vibration","cell structure and functions","reproduction in plants","light, reflection and visual perception"],
    9:["matter and changes of state","atoms, molecules and conservation of mass","cell organelles and tissues","motion represented with distance-time graphs","Newton's laws using safe everyday examples","sound waves and their properties"],
    10:["balancing chemical equations and types of reactions","acids, bases, salts and pH in daily life","life processes: nutrition and respiration","electric current, resistance and circuit calculations","reflection and refraction of light","heredity and variation"]
  },
  maths: {
    6:["integers and number-line operations","fractions and decimal operations","ratio in everyday comparisons","basic algebra using variables","angles and elementary geometric constructions","perimeter and area of common shapes"],
    7:["rational numbers and operations","simple linear equations","comparing quantities, percentages and profit-loss","lines, angles and triangle properties","fractions, decimals and rational-number applications","data handling and averages"],
    8:["linear equations in one variable","squares, square roots and patterns","cubes, cube roots and exponents","algebraic expressions and factorisation","quadrilaterals and properties of polygons","mensuration of 2D and 3D shapes"],
    9:["polynomials and factorisation","coordinate geometry and plotting points","linear equations in two variables","congruence and similarity foundations in triangles","surface areas and volumes","statistics and probability foundations"],
    10:["quadratic equations and their roots","arithmetic progressions","similar triangles and proportionality","coordinate geometry and distance formula","trigonometric ratios and applications","probability and data interpretation"]
  }
};
// Advance the cross-category duplicate index in a bounded number of small batches.
// This keeps queue replenishment moving without scanning the entire post history in one request.
async function advanceEducationDuplicateRegistry(env,maxBatches=5) {
  let result=null;
  for(let i=0;i<maxBatches;i++) {
    result=await ensureEducationDuplicateRegistry(env);
    if(result.ready||Number(result.processed||0)===0) break;
  }
  return result||{ready:false,phase:"posts",processed:0};
}

// Reject near-identical lesson titles, not only byte-for-byte duplicates.
function educationTitlesTooSimilar(left,right) {
  const stop=new Set(["and","the","a","an","in","of","with","using","how","why","to","for","quick","simple","make","build","model","experiment","does","can","vikramarka","betal"]);
  const words=value=>new Set(String(value||"").toLocaleLowerCase().normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu," ").split(/\s+/).filter(x=>x.length>2&&!stop.has(x)));
  const a=words(left),b=words(right);
  if(a.size<2||b.size<2)return false;
  let overlap=0;for(const word of a)if(b.has(word))overlap++;
  return overlap>=2&&overlap/Math.min(a.size,b.size)>=0.6;
}
// Replenishes the Stories queue from a pre-written GitHub content bank.
// This path deliberately does not call Workers AI, so daily neuron limits cannot block publishing.
// Replenishes any Education queue from a curated GitHub bank. This path never calls Workers AI.
async function ensureEducationQueueFromGitHubBank(env,category,targetCount=7) {
  if(!QUEUE_CATEGORIES.includes(category)) throw new Error("Invalid queue category: "+category);
  await ensureStoryQueueSchema(env);
  const bankPath=category==="stories"?"stories/queue-bank.json":category+"/queue-bank.json";
  const bankUrl="https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/"+bankPath;
  const response=await fetch(bankUrl,{headers:{"Accept":"application/json"},cache:"no-store"});
  if(!response.ok) throw new Error("GitHub "+category+" bank fetch failed: "+response.status);
  const bank=await response.json();
  const entries=category==="stories"?bank?.stories:bank?.lessons;
  if(!Array.isArray(entries)) throw new Error("GitHub "+category+" bank has no "+(category==="stories"?"stories":"lessons")+" array.");
  const registry=await advanceEducationDuplicateRegistry(env,25);
  const queued=await env.DB.prepare(
    "SELECT publish_date FROM story_queue WHERE category=? AND status='queued' ORDER BY publish_date ASC,id ASC"
  ).bind(category).all();
  let count=(queued.results||[]).length;
  if(!registry.ready) return {category,queued:count,added:0,backfill_in_progress:true,backfill_phase:registry.phase};
  let nextDate=count?datePlusDays(queued.results[queued.results.length-1].publish_date,1):indiaDateKey();
  let added=0,skippedDuplicates=0,skippedQuality=0,skippedSlots=0;
  const minimumLines=category==="stories"?16:category==="science"?8:14;
  const acceptedBankTitles=[];
  for(const item of entries){
    if(acceptedBankTitles.some(title=>educationTitlesTooSimilar(title,item?.title_en))) {skippedDuplicates++;continue;}
    if(count>=targetCount) break;
    const titleEn=String(item.title_en||"").trim(),titleTe=String(item.title_te||"").trim();
    const bodyEn=Array.isArray(item.body_en)?item.body_en.map(x=>String(x).trim()).filter(Boolean).join("\n"):String(item.body_en||"").trim();
    const bodyTe=Array.isArray(item.body_te)?item.body_te.map(x=>String(x).trim()).filter(Boolean).join("\n"):String(item.body_te||"").trim();
    if(!titleEn||!titleTe||!bodyEn||!bodyTe) {skippedQuality++;continue;}
    if(bodyEn.split(/\r?\n/).filter(Boolean).length<minimumLines||bodyTe.split(/\r?\n/).filter(Boolean).length<minimumLines){skippedQuality++;continue;}
    // The seven expanded Science lessons must meet a substantive article standard.
    if(category==="science"&&/^science-(1[0-6])$/.test(String(item.id||""))) {
      const enWords=bodyEn.split(/\s+/).filter(Boolean).length,teWords=bodyTe.split(/\s+/).filter(Boolean).length;
      if(bodyEn.split(/\r?\n/).filter(Boolean).length<8||bodyTe.split(/\r?\n/).filter(Boolean).length<8||enWords<260||teWords<170){skippedQuality++;continue;}
    }
    const topicKey=String(item.topic_key||"").trim().toLocaleLowerCase().normalize("NFKC");
    if(category==="maths"&&!topicKey){skippedQuality++;continue;}
    const used=await educationContentAlreadyUsed(env,[["topic",topicKey],["title",titleEn],["title",titleTe],["body",bodyEn],["body",bodyTe]]);
    if(used){skippedDuplicates++;continue;}
    acceptedBankTitles.push(titleEn);
    let date=nextDate,slotFound=false;
    for(let guard=0;guard<90;guard++){
      const slot=await env.DB.prepare("SELECT id FROM story_queue WHERE category=? AND publish_date=?").bind(category,date).first();
      const slug=(category==="stories"?"story":category)+"-"+date;
      const post=await env.DB.prepare("SELECT id,status FROM posts WHERE slug=? LIMIT 1").bind(slug).first();
      if(!slot&&post?.status!=="published"){slotFound=true;break;}
      date=datePlusDays(date,1);
    }
    if(!slotFound){skippedSlots++;break;}
    const reserved=await reserveEducationContent(env,category,"queue",0,[...(category==="maths"?[["topic",topicKey]]:[]),["title",titleEn],["title",titleTe],["body",bodyEn],["body",bodyTe]]);
    if(!reserved){skippedDuplicates++;continue;}
    const inserted=await env.DB.prepare(
      "INSERT OR IGNORE INTO story_queue (publish_date,category,title_en,title_te,body_en,body_te,status) VALUES (?,?,?,?,?,?,'queued')"
    ).bind(date,category,titleEn,titleTe,bodyEn,bodyTe).run();
    const actual=await env.DB.prepare("SELECT COUNT(*) AS total FROM story_queue WHERE category=? AND status='queued'").bind(category).first();
    count=Number(actual?.total||0);
    if(Number(inserted.meta?.changes||0)>0) added++;
    nextDate=datePlusDays(date,1);
  }
  return {category,queued:count,added,skipped_duplicates:skippedDuplicates,skipped_quality:skippedQuality,skipped_slots:skippedSlots,bank_remaining:Math.max(0,entries.length-added-skippedDuplicates-skippedQuality)};
}

async function generateCategoryQueueBatch(env, category, dates, extraAvoid=[]) {
  const date=dates[0];
  if(!date) return [];
  const registry=await ensureEducationDuplicateRegistry(env);
  if(!registry.ready) throw new Error("Education duplicate-history indexing is in progress; queue generation will resume automatically.");
  const recentRows=await env.DB.prepare("SELECT title,body FROM posts WHERE category IN ('stories','science','maths') ORDER BY id DESC LIMIT 40").all();
  const queuedRows=await env.DB.prepare("SELECT title_en,title_te,body_en,body_te FROM story_queue ORDER BY id DESC LIMIT 40").all();
  const stripMarkers=value=>String(value||"").replace(/\[\[EN\]\]|\[\[TE\]\]/g," ").replace(/\s+/g," ").trim();
  const avoid=[
    ...(await educationTopics(env)).map(topic=>topic.title_en).slice(-90),
    ...(recentRows.results||[]).slice(0,20).flatMap(x=>[stripMarkers(x.title),stripMarkers(x.body).slice(0,220)]),
    ...(queuedRows.results||[]).slice(0,20).flatMap(x=>[x.title_en,x.title_te,String(x.body_en||"").slice(0,180),String(x.body_te||"").slice(0,180)])
  ].concat((Array.isArray(extraAvoid)?extraAvoid:[]).map(x=>String(x||"").slice(0,240))).filter(Boolean);
  const p=indiaClockParts(new Date(date+"T12:00:00Z"));
  let topic="",topicIdentity="";
  if(category==="stories") {
    const theme=STORY_THEMES[p.weekday]||"A meaningful traditional Indian mythology episode, clearly identified as mythology.";
    const subject=chooseStorySubject(date,p.weekday)||"A fresh episode from the Ramayana, Mahabharata or a Purana, with a clear challenge and thoughtful resolution.";
    topic="Theme: "+theme+"\nExact subject: "+subject+"\nTreat mythology as traditional narrative; historical claims must be well-established. Avoid generic tree/forest fables.";
  } else {
    const dayNumber=Math.floor(Date.parse(date+"T00:00:00Z")/86400000);
    const grade=6+((dayNumber%5)+5)%5;
    const topics=EDUCATION_CURRICULUM_TOPICS[category][grade];
    topicIdentity=String(topics[((dayNumber%topics.length)+topics.length)%topics.length]).toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim();
    if(category==="maths") {
      const topicAliases={
        "integers and number line operations":"integer addition subtraction number line",
        "ratio in everyday comparisons":"ratio and direct proportion",
        "comparing quantities percentages and profit loss":"percentage decomposition",
        "simple linear equations":"linear equations balance method",
        "linear equations in one variable":"linear equations balance method",
        "squares square roots and patterns":"square numbers and square patterns",
        "squares square roots and exponents":"square numbers and square patterns",
        "lines angles and triangle properties":"angle pairs lines and transversals",
        "data handling and averages":"mean median mode data summary",
        "mensuration of 2d and 3d shapes":"area of composite shapes",
        "statistics and probability foundations":"basic probability sample space",
        "probability and data interpretation":"basic probability sample space"
      };
      topicIdentity=topicAliases[topicIdentity]||topicIdentity;
    }
    topic="Target class: "+grade+" (Classes 6–10). Primary curriculum: a balanced combination of NCERT and Indian State Board learning objectives. Exact topic: "+topics[((dayNumber%topics.length)+topics.length)%topics.length]+
      "\nUse original explanations and examples; do not copy textbook passages, exercise questions, diagrams or distinctive wording. Keep the concept appropriate to the selected class and consistent with standard school-level science/mathematics. Choose a genuinely new angle not already covered by the existing bank or published content. Science must use established facts, distinguish observation from explanation, never invent experiment results, and use only low-risk household activities; no flames, mains electricity, toxic substances or dangerous pressure. Maths must show every calculation, independently verify the final answer, preserve units, and never invent a shortcut or rule.";
  }
  const lineRule=category==="stories"
    ?"Write a complete story in 20–26 substantial English sentences and an equivalent natural Telugu version. Establish setting and characters, create a specific problem, include meaningful dialogue and turning points, resolve the conflict clearly, and end with a thoughtful takeaway. No filler or abrupt ending."
    :category==="science"
      ?"Write a complete, self-contained Science article for the selected class, NOT a short list of steps and NOT a line-count exercise. English body must contain at least 260 meaningful words and Telugu body at least 170 meaningful words. Use 8–10 substantial paragraphs in each language, with the same ideas and level of detail. Explain the concept accurately from first principles; define important scientific terms in student-friendly language; connect causes to effects; distinguish what students observe from the scientific explanation; and include a relevant everyday-life application. If an experiment is suitable, explain its purpose, materials, controlled conditions, safe step-by-step method, what to record, likely observations without pretending they are guaranteed, why those observations occur, limitations of the model and safety/cleanup. If no experiment is suitable, provide a clear worked example or real-world investigation instead. End with a concise conclusion and 2–3 learning points. Telugu must be fluent, natural educational Telugu—not a sentence-by-sentence literal translation—and must preserve all scientific meaning, cautions and examples. Never pad content to reach a length."
      :"Write a clear, complete Maths lesson in 14–18 substantial English sentences and a matching natural Telugu version. Teach one concept through a practical problem; show every calculation step, explain why the method works, verify the answer by a second method or substitution, and finish with one practice question and its checked answer. Preserve all numbers and symbols in Telugu. Avoid concepts already covered by earlier bank entries, including renamed versions.";
  const prompt=[
    "Create one complete bilingual "+category+" lesson for Neti Bharatam, date "+date+".",
    topic,lineRule,
    "STRICT NO-REPEAT RULE: Never reuse, retell, paraphrase, or slightly rename any item in this history. Choose a genuinely different incident, experiment, concept or worked example. This applies across Stories, Science and Maths, not only within this category.\nPreviously used titles and content clues: "+avoid.slice(0,180).join(" | "),
    "Return plain text in EXACTLY this format. Do not use JSON, markdown fences, numbering or any text outside these markers:",
    "TITLE_EN: short English title",
    "TITLE_TE: short natural Telugu title",
    "BODY_EN:",
    "English paragraph 1",
    "English paragraph 2",
    "...",
    "END_BODY_EN",
    "BODY_TE:",
    "తెలుగు పేరా 1",
    "తెలుగు పేరా 2",
    "...",
    "END_BODY_TE",
    "Write readable paragraphs separated by blank lines; do not split the lesson into artificially short lines. Do not include marker names inside the lesson."
  ].join("\n");
  if(!env.AI||typeof env.AI.run!=="function") throw new Error("Workers AI binding AI is missing.");
  const ai=await env.AI.run(AI_MODEL,{
    messages:[
      {role:"system",content:"Follow the exact plain-text marker format requested. Do not return JSON or commentary. Complete every section and every end marker."},
      {role:"user",content:prompt}
    ],
    max_tokens:category==="stories"?4800:category==="science"?5200:3200,
    temperature:0.2
  });
  let raw=ai;
  for(let depth=0;depth<5&&raw&&typeof raw==="object";depth++){
    const key=["response","output_text","generated_text","text","content","result"].find(k=>raw[k]!==undefined&&raw[k]!==null);
    if(!key) break;
    raw=raw[key];
  }
  if(typeof raw!=="string") throw new Error(category+" generator returned an unsupported text response.");
  const section=(name,endName)=>{
    const match=raw.match(new RegExp("(?:^|\\n)"+name+"\\s*:\\s*([\\s\\S]*?)(?:\\n"+endName+"\\s*(?:\\n|$))","i"));
    return match?match[1].trim():"";
  };
  const titleEn=(raw.match(/(?:^|\n)TITLE_EN\s*:\s*(.+)/i)||[])[1]?.trim()||"";
  const titleTe=(raw.match(/(?:^|\n)TITLE_TE\s*:\s*(.+)/i)||[])[1]?.trim()||"";
  const bodyEn=section("BODY_EN","END_BODY_EN");
  const bodyTe=section("BODY_TE","END_BODY_TE");
  const normalizeLines=(value,language)=>{
    let lines=String(value||"").split(/\r?\n/).map(x=>x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,"").trim()).filter(Boolean);
    if(lines.length<8){
      const sentencePattern=language==="te"?/(?<=[.!?।])\s+/u:/(?<=[.!?])\s+/u;
      lines=lines.flatMap(line=>line.split(sentencePattern).map(x=>x.trim()).filter(Boolean));
    }
    return lines;
  };
  const enLines=normalizeLines(bodyEn,"en"),teLines=normalizeLines(bodyTe,"te");
  const min=category==="stories"?20:category==="science"?8:14,max=category==="stories"?26:category==="science"?80:18;
  const enWordCount=enLines.join(" ").split(/\s+/).filter(Boolean).length;
  const teWordCount=teLines.join(" ").split(/\s+/).filter(Boolean).length;
  const contentTooShort=category==="science"?(enWordCount<260||teWordCount<170):false;
  const duplicateTitle=await educationContentAlreadyUsed(env,[...(category==="maths"?[["topic",topicIdentity]]:[]),["title",titleEn],["title",titleTe],["body",enLines.join("\n")],["body",teLines.join("\n")]]);
  if(!titleEn||!titleTe||titleEn.length>200||titleTe.length>200||
     enLines.length<min||enLines.length>max||teLines.length<min||teLines.length>max||
     contentTooShort||bodyEn.length>20000||bodyTe.length>24000||duplicateTitle) {
    const reason=duplicateTitle?"duplicate title detected: "+titleEn:contentTooShort?"Science lesson is too short (English words: "+enWordCount+", Telugu words: "+teWordCount+"); a complete explanation is required.":"content/length validation failed (English words: "+enWordCount+", Telugu words: "+teWordCount+").";
    throw new Error(category+" queue item "+date+" "+reason);
  }
  return [{publish_date:date,title_en:titleEn,title_te:titleTe,body_en:enLines.join("\n"),body_te:teLines.join("\n"),topic_key:topicIdentity}];
}
async function ensureCategoryQueue(env, category, targetCount=7) {
  if(!QUEUE_CATEGORIES.includes(category)) throw new Error("Invalid queue category: "+category);
  await ensureStoryQueueSchema(env);
  await env.DB.prepare("UPDATE story_queue SET status='queued' WHERE category=? AND status='publishing' AND created_at < datetime('now','-15 minutes')").bind(category).run();
  const queued=await env.DB.prepare("SELECT publish_date FROM story_queue WHERE category=? AND status='queued' ORDER BY publish_date ASC,id ASC").bind(category).all();
  const current=queued.results||[];
  const registry=await advanceEducationDuplicateRegistry(env,5);
  if(!registry.ready) return {category,queued:current.length,added:0,backfill_in_progress:true,backfill_phase:registry.phase};
  const missing=Math.max(0,targetCount-current.length);
  if(!missing) return {category,queued:current.length,added:0};
  let nextDate=current.length?datePlusDays(current[current.length-1].publish_date,1):indiaDateKey();
  const dates=[];
  for(let guard=0;dates.length<missing&&guard<45;guard++){
    const existing=await env.DB.prepare("SELECT id,status FROM story_queue WHERE category=? AND publish_date=?").bind(category,nextDate).first();
    const publishedSlug=(category==="stories"?"story-":category+"-")+nextDate;
    const published=await env.DB.prepare("SELECT id,status FROM posts WHERE slug=? LIMIT 1").bind(publishedSlug).first();
    if(!existing&&published?.status!=="published") dates.push(nextDate);
    nextDate=datePlusDays(nextDate,1);
  }
  if(!dates.length) return {category,queued:current.length,added:0};
  // Generate and persist one lesson per request to avoid AI output truncation and Worker timeouts.
  const generated=await generateCategoryQueueBatch(env,category,[dates[0]]);
  let added=0;
  for(const item of generated){
    const reserved=await reserveEducationContent(env,category,"queue",0,[...(category==="maths"&&item.topic_key?[["topic",item.topic_key]]:[]),["title",item.title_en],["title",item.title_te],["body",item.body_en],["body",item.body_te]]);
    if(!reserved) continue;
    const result=await env.DB.prepare(
      "INSERT OR IGNORE INTO story_queue (publish_date,category,title_en,title_te,body_en,body_te,status) VALUES (?,?,?,?,?,?,'queued')"
    ).bind(item.publish_date,category,item.title_en,item.title_te,item.body_en,item.body_te).run();
    if(Number(result.meta?.changes||0)>0) added++;
  }
  const finalCount=await env.DB.prepare("SELECT COUNT(*) AS total FROM story_queue WHERE category=? AND status='queued'").bind(category).first();
  return {category,queued:Number(finalCount?.total||0),added};
}
// Append one newly validated bilingual lesson to the canonical GitHub bank.
// This runs only when the queue cannot reach seven from existing unused bank entries.
// It uses the existing Workers AI binding and GitHub token; there is no paid-provider fallback.
function encodeUtf8Base64(value) {
  const bytes=new TextEncoder().encode(value);
  let binary="";
  for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
  return btoa(binary);
}
const PUBLISH_GUARD_SCHEMA="CREATE TABLE IF NOT EXISTS category_publish_guard (category TEXT NOT NULL,publish_date TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(category,publish_date))";
// ---- Stories by weekday theme ----
// Each story belongs to one weekday (theme_day). A story's queue date is always a
// date with that weekday. Items queued before the themes existed become spares:
// publish_date "spare-<id>", used on their weekday if the bank names one, or
// otherwise only when a day would have no story at all.
async function themedStoryDates(env,count) {
  let date=indiaDateKey();
  if(date<STORY_THEME_START) date=STORY_THEME_START;
  else if((await findEducationDayPost(env,"stories",date)).published) date=datePlusDays(date,1);
  const dates=[];
  while(dates.length<count) {
    if(STORY_THEMES[storyWeekday(date)]) dates.push(date);
    date=datePlusDays(date,1);
  }
  return dates;
}
// Published and deleted rows keep their old date, and the table allows one row
// per date, so release the date before another story takes it.
async function releaseStoryDate(env,date) {
  await env.DB.prepare("UPDATE story_queue SET publish_date=publish_date||'-'||status||'-'||id WHERE category='stories' AND publish_date=? AND status IN ('published','deleted')").bind(date).run();
}
// Two refills can overlap (the scheduled job and an open Admin page). Returns true
// when the date has a story, whichever of them placed it.
async function storyDateFilled(env,date) {
  return !!await env.DB.prepare("SELECT 1 AS found FROM story_queue WHERE category='stories' AND publish_date=? AND status IN ('queued','publishing')").bind(date).first();
}
async function insertThemedStory(env,date,story) {
  await releaseStoryDate(env,date);
  const result=await env.DB.prepare(
    "INSERT OR IGNORE INTO story_queue (publish_date,category,title_en,title_te,body_en,body_te,status,theme_day) SELECT ?,'stories',?,?,?,?,'queued',? WHERE NOT EXISTS (SELECT 1 FROM story_queue WHERE category='stories' AND title_en=?)"
  ).bind(date,story.title_en,story.title_te,story.body_en,story.body_te,storyWeekday(date),story.title_en).run();
  return Number(result.meta?.changes||0)>0;
}
async function fetchStoryBank() {
  const response=await fetch("https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/stories/queue-bank.json",{headers:{"Accept":"application/json"},cache:"no-store"});
  if(!response.ok) throw new Error("GitHub stories bank fetch failed: "+response.status);
  const bank=await response.json();
  if(!Array.isArray(bank?.stories)) throw new Error("GitHub stories bank has no stories array.");
  const text=value=>(Array.isArray(value)?value:String(value||"").split(/\r?\n/)).map(x=>String(x).trim()).filter(Boolean);
  return bank.stories.map(item=>{
    const en=text(item.body_en),te=text(item.body_te);
    return {weekday:String(item.weekday||"").trim(),title_en:String(item.title_en||"").trim(),title_te:String(item.title_te||"").trim(),
      body_en:en.join("\n"),body_te:te.join("\n"),complete:en.length>=16&&te.length>=16};
  });
}
// Gives each of the next publishing days a story of that day's theme: a matching
// spare first, then the GitHub bank, then at most one Workers AI story per run.
async function maintainStoryQueue(env,targetCount=7) {
  await ensureStoryQueueSchema(env);
  // Recover a story left in "publishing" by a failed run, but never one that is being
  // published right now: the guard row is written just before publishing starts.
  await env.DB.prepare(PUBLISH_GUARD_SCHEMA).run();
  await env.DB.prepare("UPDATE story_queue SET status='queued' WHERE category='stories' AND status='publishing' AND NOT EXISTS (SELECT 1 FROM category_publish_guard WHERE category='stories' AND created_at >= datetime('now','-15 minutes'))").run();
  const registry=await advanceEducationDuplicateRegistry(env,25);
  const dates=await themedStoryDates(env,targetCount);
  const rows=(await env.DB.prepare("SELECT id,publish_date,status,theme_day,title_en FROM story_queue WHERE category='stories' AND status IN ('queued','publishing')").all()).results||[];
  const themed=new Set(rows.filter(row=>row.theme_day).map(row=>row.publish_date));
  let missing=dates.filter(date=>!themed.has(date));
  const themesActive=indiaDateKey()>=STORY_THEME_START;
  const unplaced=rows.filter(row=>row.status==="queued"&&row.theme_day==null&&(themesActive||row.publish_date>=STORY_THEME_START));
  let added=0,bankError=null,generated=null,generationError=null;
  if(registry.ready&&(missing.length||unplaced.length)) {
    let bank=null;
    try { bank=await fetchStoryBank(); } catch(error) { bankError=error?.message||String(error); }
    if(bank) {
      for(const row of unplaced) {
        row.theme_day=bank.find(item=>item.title_en===row.title_en)?.weekday||"";
        row.publish_date="spare-"+row.id;
        await env.DB.prepare("UPDATE story_queue SET publish_date=?,theme_day=? WHERE id=? AND status='queued'").bind(row.publish_date,row.theme_day,row.id).run();
      }
      const spares=rows.filter(row=>row.status==="queued"&&String(row.publish_date).startsWith("spare-"));
      const stillMissing=[];
      for(const date of missing) {
        const weekday=storyWeekday(date);
        let filled=false;
        const spareIndex=spares.findIndex(row=>row.theme_day===weekday);
        if(spareIndex>=0) {
          const [spare]=spares.splice(spareIndex,1);
          await releaseStoryDate(env,date);
          await env.DB.prepare("UPDATE OR IGNORE story_queue SET publish_date=? WHERE id=? AND status='queued'").bind(date,spare.id).run();
          filled=await storyDateFilled(env,date);
        }
        while(!filled) {
          const index=bank.findIndex(item=>item.weekday===weekday&&item.complete&&item.title_en&&item.title_te);
          if(index<0) break;
          const [story]=bank.splice(index,1);
          const keys=[["title",story.title_en],["title",story.title_te],["body",story.body_en],["body",story.body_te]];
          if(await educationContentAlreadyUsed(env,keys)) continue;
          if(!await insertThemedStory(env,date,story)) {filled=await storyDateFilled(env,date);continue;}
          await reserveEducationContent(env,"stories","queue",0,keys);
          added++;filled=true;
        }
        if(!filled) stillMissing.push(date);
      }
      missing=stillMissing;
    }
    // One AI story per run; if the nearest day's story is rejected, try the next day's.
    for(const date of missing.slice(0,2)) {
      try {
        const [story]=await generateCategoryQueueBatch(env,"stories",[date]);
        if(!story||!await insertThemedStory(env,date,story)) continue;
        await reserveEducationContent(env,"stories","queue",0,[["title",story.title_en],["title",story.title_te],["body",story.body_en],["body",story.body_te]]);
        added++;generated={added:1};generationError=null;missing=missing.filter(item=>item!==date);
        break;
      } catch(error) {
        generationError=error?.message||String(error);
        console.error("Education queue AI replenishment failed:","stories",generationError);
      }
    }
  }
  return {
    category:"stories",
    queued:targetCount-missing.length,
    added,
    missing_dates:missing,
    bank_error:bankError,
    generation:generated,
    generation_error:generationError,
    bank_exhausted:missing.length>0&&!bankError&&registry.ready&&!generationError,
    backfill_in_progress:!registry.ready
  };
}
// The story for a publishing date: that weekday's theme from STORY_THEME_START on.
async function nextStoryForDate(env,publishDate,anyTheme=false) {
  if(publishDate<STORY_THEME_START) return await env.DB.prepare(
    "SELECT id FROM story_queue WHERE category='stories' AND status='queued' ORDER BY CASE WHEN publish_date<? THEN 0 WHEN publish_date LIKE 'spare-%' THEN 1 ELSE 2 END,publish_date ASC,id ASC LIMIT 1"
  ).bind(STORY_THEME_START).first();
  if(anyTheme) return await env.DB.prepare(
    "SELECT id FROM story_queue WHERE category='stories' AND status='queued' ORDER BY COALESCE(theme_day,'')<>'',publish_date ASC,id ASC LIMIT 1"
  ).first();
  return await env.DB.prepare(
    "SELECT id FROM story_queue WHERE category='stories' AND status='queued' AND theme_day=? ORDER BY publish_date ASC,id ASC LIMIT 1"
  ).bind(storyWeekday(publishDate)).first();
}
async function maintainEducationCategoryQueue(env,category,targetCount=7) {
  if(!QUEUE_CATEGORIES.includes(category)) throw new Error("Invalid queue category: "+category);
  if(category==="stories") return await maintainStoryQueue(env,targetCount);
  let bankResult=null,bankError=null;
  try { bankResult=await ensureEducationQueueFromGitHubBank(env,category,targetCount); }
  catch(error) { bankError=error?.message||String(error); }
  let finalRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM story_queue WHERE category=? AND status='queued'").bind(category).first();
  let queued=Number(finalRow?.total||0);
  let generatedResult=null, generationError=null;
  // If the curated GitHub seed bank is exhausted or unavailable, create one
  // original, curriculum-aligned lesson with the existing free Workers AI binding.
  // One generated item per category per trigger keeps AI use bounded.
  if(queued<targetCount&&!bankResult?.backfill_in_progress) {
    try {
      generatedResult=await ensureCategoryQueue(env,category,targetCount);
    } catch(error) {
      generationError=error?.message||String(error);
      console.error("Education queue AI replenishment failed:",category,generationError);
    }
    finalRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM story_queue WHERE category=? AND status='queued'").bind(category).first();
    queued=Number(finalRow?.total||0);
  }
  return {
    category,
    queued,
    added:Number(bankResult?.added||0)+Number(generatedResult?.added||0),
    bank:bankResult,
    bank_error:bankError,
    generation:generatedResult,
    generation_error:generationError,
    bank_exhausted:queued<targetCount&&!bankError&&!bankResult?.backfill_in_progress&&!generationError,
    backfill_in_progress:Boolean(bankResult?.backfill_in_progress)
  };
}
async function ensureAllCategoryQueues(env) {
  const queues=[];
  for(const category of QUEUE_CATEGORIES) {
    try { queues.push(await maintainEducationCategoryQueue(env,category,7)); }
    catch(error) { queues.push({category,error:error?.message||String(error)}); }
  }
  return {success:queues.every(item=>!item.error&&!item.bank_error&&!item.backfill_in_progress&&Number(item.queued||0)>=7),queues};
}
export async function publishCategoryQueue(env,category,publishDate=indiaDateKey()) {
  if(!QUEUE_CATEGORIES.includes(category)) throw new Error("Invalid queue category.");
  const day=await findEducationDayPost(env,category,publishDate);
  if(day.published) return {published:false,already_published:true,post_id:day.published.id,publish_date:publishDate,category};
  // Do not make an existing queued story depend on queue refill or Workers AI availability.
  const stories=category==="stories";
  if(stories) await ensureStoryQueueSchema(env);
  const nextItem=async anyTheme=>stories
    ? await nextStoryForDate(env,publishDate,anyTheme)
    : await env.DB.prepare("SELECT id FROM story_queue WHERE category=? AND status='queued' ORDER BY publish_date ASC,id ASC LIMIT 1").bind(category).first();
  let queued=await nextItem(false);
  if(!queued){
    // If the scheduled publish slot finds an empty queue, refill it only
    // from the read-only GitHub bank before giving up on today's publication.
    const replenished=await maintainEducationCategoryQueue(env,category,7);
    if(replenished.bank_error) {
      console.error("Scheduled Education bank read failed:",category,replenished.bank_error);
    }
    // A day is never left empty: with no story for today's theme, use another one.
    queued=await nextItem(true);
  }
  const result=await publishQueuedStory(env,queued?.id||null,category,publishDate);
  // Check and refill this category immediately after its daily publication.
  // A normal seven-item queue consumes one item and adds one replacement;
  // the 9:55 PM sweep remains as a bounded recovery check for failed runs.
  if(result?.published) {
    try {
      // Stories refill from the reviewed GitHub bank before using Workers AI.
      const refill=stories?await maintainStoryQueue(env,7):await ensureCategoryQueue(env,category,7);
      if(Number(refill.queued||0)<7) console.warn("Education queue remains below seven after refill:",category,refill);
    } catch(error) {
      console.error("Immediate Education queue refill failed:",category,error?.message||String(error));
    }
  }
  return result;
}

// Publishes today's story using the existing queue/GitHub/AI fallback order.
async function publishAutomatedStory(env,publishDate=indiaDateKey()) {
  const p=indiaClockParts(new Date(publishDate+"T12:00:00Z"));
  if(!STORY_THEMES[p.weekday]) return {published:false,reason:"Sunday is reserved for the weekly quiz"};
  const slug="story-"+publishDate;
  const existing=await env.DB.prepare("SELECT id,status FROM posts WHERE slug=? LIMIT 1").bind(slug).first();
  if(existing?.status==="published") return {published:false,already_published:true,post_id:existing.id,publish_date:publishDate};
  await ensureStoryQueueSchema(env);
  const queued=await env.DB.prepare("SELECT id FROM story_queue WHERE publish_date=? AND category='stories' AND status='queued'").bind(publishDate).first();
  if(queued) return await publishQueuedStory(env,queued.id);
  const githubResult=await publishGithubStory(env,publishDate);
  if(githubResult.published||githubResult.already_published) return githubResult;
  const story=await generateDailyStory(env,publishDate);
  const title="[[EN]]"+story.title_en+"[[TE]]"+story.title_te;
  const body="[[EN]]\n"+story.body_en+"\n[[TE]]\n"+story.body_te;
  let postId=existing?.id;
  if(existing) {
    await env.DB.prepare("UPDATE posts SET title=?,body=?,category='stories',status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title,body,postId).run();
  } else {
    const result=await env.DB.prepare("INSERT INTO posts (slug,title,body,category,status,parent_post_id,created_at) VALUES (?,?,?,'stories','published',NULL,CURRENT_TIMESTAMP)").bind(slug,title,body).run();
    postId=result.meta.last_row_id;
  }
  return {published:true,post_id:postId,publish_date:publishDate,title_en:story.title_en,source:"Workers AI",theme:story.theme};
}
function datePlusDays(dateString,days) {
  const d=new Date(dateString+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
function extractBilingual(value) {
  const s=String(value||"");
  const m=s.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
  return m?{en:m[1].trim(),te:m[2].trim()}:{en:s,te:""};
}
// Reads one quiz-bank file: a week's hand-made quiz ("2026-12-21") or "story-questions".
export async function fetchQuizBank(env,weekStart) {
  const privateRepo=String(env.QUIZ_BANK_REPO||"").trim();
  if(privateRepo) {
    if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(privateRepo)) throw new Error("QUIZ_BANK_REPO must look like owner/repository.");
    if(!env.GITHUB_TOKEN) throw new Error("QUIZ_BANK_REPO is set but the GITHUB_TOKEN secret is missing.");
    return fetch("https://api.github.com/repos/"+privateRepo+"/contents/quiz-bank/"+weekStart+".json",{headers:{
      "Accept":"application/vnd.github.raw+json",
      "Authorization":"Bearer "+env.GITHUB_TOKEN,
      "User-Agent":"NetiBharatam-Quiz-Bank",
      "X-GitHub-Api-Version":"2022-11-28"
    }});
  }
  return fetch("https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/quiz-bank/"+weekStart+".json",{headers:{"Accept":"application/json"},cf:{cacheTtl:60}});
}
// Fallback when no hand-made file exists for the week: takes the reviewed
// questions stored for each story in quiz-bank/story-questions.json, using only
// the stories really published from Monday to Saturday. No Workers AI calls.
async function buildQuizFromStories(env,weekStart) {
  const response=await fetchQuizBank(env,"story-questions");
  if(!response.ok) throw new Error("the story question bank could not be read (HTTP "+response.status+")");
  let bank;
  try { bank=await response.json(); }
  catch { throw new Error("quiz-bank/story-questions.json is not valid JSON"); }
  const titleKey=value=>String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/\s+/g," ").trim();
  const byTitle=new Map((bank?.stories||[]).map(item=>[titleKey(item.title_en),Array.isArray(item.questions)?item.questions:[]]));
  // One indexed read of the week's stories (at most a handful of rows).
  const posts=(await env.DB.prepare("SELECT title FROM posts WHERE category='stories' AND status='published' AND created_at>=? AND created_at<? ORDER BY created_at")
    .bind(indiaDayStartUtc(weekStart),indiaDayStartUtc(datePlusDays(weekStart,6))).all()).results||[];
  const titles=[...new Set(posts.map(post=>extractBilingual(post.title).en))];
  const sets=titles.map(title=>({title,questions:byTitle.get(titleKey(title))||[]}));
  // Share the 25 places evenly, then put the questions back in story order.
  const take=sets.map(()=>0);
  let total=0;
  for(let added=true;added&&total<25;) {
    added=false;
    for(let i=0;i<sets.length&&total<25;i++) if(take[i]<sets[i].questions.length) { take[i]++;total++;added=true; }
  }
  const questions=sets.flatMap((set,i)=>set.questions.slice(0,take[i]));
  if(questions.length<25) {
    const without=sets.filter(set=>!set.questions.length).map(set=>set.title);
    throw new Error("the week's "+titles.length+" published stories have only "+questions.length+" of 25 questions"+(without.length?"; no questions yet for: "+without.join(", "):""));
  }
  return {week_start:weekStart,questions,source_stories:sets.filter((set,i)=>take[i]).map(set=>set.title),from_stories:true};
}
// reload: an explicit Admin request to read the file again and replace a draft that
// is already saved, so a mistake found in Sunday's review can be corrected.
export async function generateWeeklyQuiz(env,date=new Date(),{reload=false}={}) {
  await ensureQuizSchema(env);
  const weekStart=quizWeekStart(date);
  const existing=await env.DB.prepare("SELECT id,status,questions_json FROM weekly_quizzes WHERE week_start=?").bind(weekStart).first();
  if(existing?.status==="published") return {generated:false,already_published:true,week_start:weekStart};
  if(existing?.status==="draft"&&!reload) return {generated:false,already_prepared:true,week_start:weekStart};
  // Weekly quiz questions are prepared and reviewed in a GitHub bank.
  // This path intentionally makes no Workers AI calls, so Sunday preparation
  // remains available even when the free Workers AI allocation is exhausted.
  // Set the QUIZ_BANK_REPO variable (for example "mad7289/Neti-Bharatam-quiz")
  // to read the bank from a PRIVATE repository with GITHUB_TOKEN, so answers
  // are never public before the quiz. Without it, the public repo is used.
  const bankResponse=await fetchQuizBank(env,weekStart);
  if(!bankResponse.ok&&bankResponse.status!==404) {
    throw new Error("Could not load the prepared quiz bank (HTTP "+bankResponse.status+"). Please retry from Admin.");
  }
  let bank;
  if(bankResponse.status===404) {
    try { bank=await buildQuizFromStories(env,weekStart); }
    catch(error) { throw new Error("Prepared quiz bank is missing for week starting "+weekStart+", and a quiz could not be made from this week's stories: "+(error?.message||error)+". Add quiz-bank/"+weekStart+".json with 25 reviewed bilingual questions, then use Generate / Retry Draft in Admin."); }
  } else {
    try { bank=await bankResponse.json(); }
    catch { throw new Error("The prepared quiz bank for "+weekStart+" is not valid JSON."); }
  }
  if(bank?.week_start!==weekStart) throw new Error("Quiz bank week_start must match "+weekStart+".");
  const questions=Array.isArray(bank)?bank:bank?.questions;
  if(!validQuizQuestions(questions)) throw new Error("The prepared quiz bank must contain exactly 25 complete bilingual questions, each with four bilingual options and a valid answer index.");
  const questionsJson=JSON.stringify(questions);
  if(existing?.questions_json===questionsJson) return {generated:false,already_prepared:true,unchanged:true,week_start:weekStart};
  const saved=await env.DB.prepare("INSERT INTO weekly_quizzes (week_start,questions_json,status) VALUES (?,?,'draft') ON CONFLICT(week_start) DO UPDATE SET questions_json=excluded.questions_json,status='draft' WHERE weekly_quizzes.status<>'published'").bind(weekStart,questionsJson).run();
  // The 8:00 PM job published the quiz while the file was being read.
  if(Number(saved.meta?.changes||0)===0) return {generated:false,already_published:true,week_start:weekStart};
  return {generated:true,published:false,draft:true,replaced:existing?.status==="draft",week_start:weekStart,question_count:questions.length,source:bank.from_stories?"Questions of this week's stories":"GitHub prepared quiz bank",source_story_count:Array.isArray(bank.source_stories)?bank.source_stories.length:7};
}


// Publish the prepared Sunday quiz automatically. The short retry window makes
// the job resilient to a transient Cron/D1 failure around 8:00 PM IST.
// The status-guarded UPDATE is idempotent: once published, later ticks do nothing.
export async function publishWeeklyQuizAutomatically(env,date=new Date()) {
  await ensureQuizSchema(env);
  const weekStart=quizWeekStart(date);
  let quiz=await env.DB.prepare("SELECT id,questions_json,status FROM weekly_quizzes WHERE week_start=?").bind(weekStart).first();
  if(quiz?.status==="published") return {published:false,already_published:true,week_start:weekStart};
  if(!quiz || quiz.status!=="draft") {
    // Recovery path: if the 4 PM draft load was missed, load the reviewed bank now.
    await generateWeeklyQuiz(env,date);
    quiz=await env.DB.prepare("SELECT id,questions_json,status FROM weekly_quizzes WHERE week_start=?").bind(weekStart).first();
  }
  if(!quiz || quiz.status!=="draft") throw new Error("No prepared quiz draft is available for "+weekStart+". Admin preview must contain a valid draft before automatic publishing.");
  let questions;
  try { questions=JSON.parse(quiz.questions_json); }
  catch { throw new Error("Prepared quiz JSON is invalid; automatic publishing was stopped."); }
  if(!validQuizQuestions(questions)) throw new Error("Prepared quiz failed validation; automatic publishing was stopped.");
  const result=await env.DB.prepare("UPDATE weekly_quizzes SET status='published' WHERE week_start=? AND status='draft'").bind(weekStart).run();
  if(Number(result.meta?.changes||0)===1) return {published:true,week_start:weekStart,question_count:questions.length,automatic:true};
  const latest=await env.DB.prepare("SELECT status FROM weekly_quizzes WHERE week_start=?").bind(weekStart).first();
  if(latest?.status==="published") return {published:false,already_published:true,week_start:weekStart};
  throw new Error("Quiz publish update did not complete; the next scheduled retry will try again.");
}

// ============================================================
// 7. STORY QUEUE AND STORY PUBLISHING HELPERS
// Supports queued stories, GitHub story JSON files, and scheduled publishing.
// ============================================================
// Indexed, cross-category education duplicate registry. Backfill is deliberately
// incremental so existing content is preserved without a large D1 read spike.
async function ensureEducationDuplicateRegistry(env) {
  await once("education_duplicate_registry_schema", async () => {
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS education_duplicate_registry (
      key_type TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      category TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id INTEGER NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(key_type,key_hash)
    )`).run();
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS education_duplicate_registry_state (
      id INTEGER PRIMARY KEY CHECK(id=1),
      phase TEXT NOT NULL DEFAULT 'posts',
      last_post_id INTEGER NOT NULL DEFAULT 0,
      last_queue_id INTEGER NOT NULL DEFAULT 0,
      ready INTEGER NOT NULL DEFAULT 0
    )`).run();
    await env.DB.prepare("INSERT OR IGNORE INTO education_duplicate_registry_state (id) VALUES (1)").run();
  });
  const state=await env.DB.prepare("SELECT phase,last_post_id,last_queue_id,ready FROM education_duplicate_registry_state WHERE id=1").first();
  if(state?.ready) return {ready:true};
  const normalize=value=>String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/\s+/g," ").trim();
  const digest=async value=>{
    const bytes=new TextEncoder().encode(normalize(value));
    if(!bytes.length) return "";
    const hash=await crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,"0")).join("");
  };
  const rows=state?.phase==="posts"
    ? await env.DB.prepare("SELECT id,category,title,body FROM posts WHERE category IN ('stories','science','maths') AND id>? ORDER BY id LIMIT 20").bind(Number(state.last_post_id||0)).all()
    : await env.DB.prepare("SELECT id,category,title_en,title_te,body_en,body_te FROM story_queue WHERE id>? ORDER BY id LIMIT 20").bind(Number(state.last_queue_id||0)).all();
  const items=rows.results||[];
  const statements=[];
  for(const row of items){
    const title=state?.phase==="posts"?extractBilingual(row.title):{en:row.title_en,te:row.title_te};
    const body=state?.phase==="posts"?extractBilingual(row.body):{en:row.body_en,te:row.body_te};
    for(const [kind,value] of [["title",title.en],["title",title.te],["body",body.en],["body",body.te]]){
      const key=await digest(value);
      if(key) statements.push(env.DB.prepare("INSERT OR IGNORE INTO education_duplicate_registry (key_type,key_hash,category,source_type,source_id) VALUES (?,?,?,?,?)").bind(kind,key,row.category||"stories",state?.phase==="posts"?"post":"queue",row.id));
    }
  }
  if(statements.length) await env.DB.batch(statements);
  if(state?.phase==="posts"){
    const last=items.length?Number(items[items.length-1].id):Number(state.last_post_id||0);
    if(items.length<20){
      await env.DB.prepare("UPDATE education_duplicate_registry_state SET phase='queue',last_post_id=?,last_queue_id=0 WHERE id=1").bind(last).run();
    } else {
      await env.DB.prepare("UPDATE education_duplicate_registry_state SET last_post_id=? WHERE id=1").bind(last).run();
    }
  } else {
    const last=items.length?Number(items[items.length-1].id):Number(state.last_queue_id||0);
    if(items.length<20){
      await env.DB.prepare("UPDATE education_duplicate_registry_state SET last_queue_id=?,ready=1 WHERE id=1").bind(last).run();
    } else {
      await env.DB.prepare("UPDATE education_duplicate_registry_state SET last_queue_id=? WHERE id=1").bind(last).run();
    }
  }
  const next=await env.DB.prepare("SELECT ready,phase FROM education_duplicate_registry_state WHERE id=1").first();
  return {ready:Number(next?.ready||0)===1,phase:next?.phase||"posts",processed:items.length};
}
async function educationDuplicateKeys(values) {
  const normalize=value=>String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/\s+/g," ").trim();
  const keys=[];
  for(const [kind,value] of values){
    const normalized=normalize(value);
    if(!normalized) continue;
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(normalized));
    const key=Array.from(new Uint8Array(hash)).map(x=>x.toString(16).padStart(2,"0")).join("");
    keys.push({kind,key});
  }
  const unique=new Map();
  for(const item of keys) unique.set(item.kind+":"+item.key,item);
  return [...unique.values()];
}
// ---- Permanent topic history ----
// The registry above only catches exact copies. This table keeps the English
// title and main words of every Stories, Science and Maths item ever queued or
// published, so a reworded repeat is caught too. Rows are never deleted, so the
// no-repeat rule still holds after old posts are removed by the retention job.
const EDUCATION_KEYWORD_STOP=new Set(("about after again also because been before being between both does done each even every first from have into just like made make many more most must only other over same says should some such take than that their them then there these they this those through told until very well were what when where which while will with without would your"
  // Words that every story of one theme shares; they say nothing about its topic.
  +" betal vikramarka vikram story stories tale king kings queen kingdom minister court people village india indian constitution constitutional article rights assembly parliament government lord gods goddess").split(" "));
export function educationKeywords(title,body) {
  const counts=new Map();
  for(const word of (String(title||"")+" "+String(body||"")).toLowerCase().replace(/[’']s\b/g,"").match(/[a-z]{4,}/g)||[]) {
    if(EDUCATION_KEYWORD_STOP.has(word)) continue;
    const stem=word.replace(/(?:ing|ions?|ed|es|s)$/,"").slice(0,7);
    counts.set(stem,(counts.get(stem)||0)+1);
  }
  return [...counts].filter(([,count])=>count>1).sort((a,b)=>b[1]-a[1]||(a[0]<b[0]?-1:1)).slice(0,10).map(([stem])=>stem);
}
// Same subject: near-identical titles, or most of the main words in common.
export function sameEducationTopic(a,b) {
  if(educationTitlesTooSimilar(a.title_en,b.title_en)) return true;
  const left=new Set(a.keywords),shared=b.keywords.filter(word=>left.has(word)).length;
  return shared>=4&&shared/Math.min(a.keywords.length,b.keywords.length)>=0.5;
}
let educationTopicsCache=null;
async function saveEducationTopics(env,items) {
  const statements=[];
  for(const item of items) {
    const title=String(item.title_en||"").trim();
    if(!title) continue;
    const keywords=educationKeywords(title,item.body_en);
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO education_topic_history (title_key,title_en,category,keywords) VALUES (?,?,?,?)")
      .bind(title.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g," "),title,item.category||"stories",keywords.join(" ")));
    if(educationTopicsCache) educationTopicsCache.rows.push({title_en:title,keywords});
  }
  if(statements.length) await env.DB.batch(statements);
}
async function ensureEducationTopicHistory(env) {
  await once("education_topic_history",async()=>{
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS education_topic_history (title_key TEXT PRIMARY KEY,title_en TEXT NOT NULL,category TEXT NOT NULL,keywords TEXT NOT NULL DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
    if(await env.DB.prepare("SELECT 1 AS found FROM education_topic_history LIMIT 1").first()) return;
    // One-time fill from everything already published or queued.
    await ensureStoryQueueSchema(env);
    const [posts,queue]=await Promise.all([
      env.DB.prepare("SELECT category,title,body FROM posts WHERE category IN ('stories','science','maths')").all(),
      env.DB.prepare("SELECT category,title_en,body_en FROM story_queue").all()
    ]);
    await saveEducationTopics(env,[
      ...(posts.results||[]).map(row=>({category:row.category,title_en:extractBilingual(row.title).en,body_en:extractBilingual(row.body).en})),
      ...(queue.results||[])
    ]);
  });
}
// One read of the small history table per refill: it is reused for a minute.
async function educationTopics(env) {
  await ensureEducationTopicHistory(env);
  if(!educationTopicsCache||Date.now()-educationTopicsCache.at>60000) {
    const rows=(await env.DB.prepare("SELECT title_en,keywords FROM education_topic_history").all()).results||[];
    educationTopicsCache={at:Date.now(),rows:rows.map(row=>({title_en:row.title_en,keywords:String(row.keywords||"").split(" ").filter(Boolean)}))};
  }
  return educationTopicsCache.rows;
}
const firstEducationValue=(values,kind)=>String((values.find(([name])=>name===kind)||[])[1]||"").trim();
async function findSimilarEducationTopic(env,values) {
  const title=firstEducationValue(values,"title");
  if(!title) return null;
  const item={title_en:title,keywords:educationKeywords(title,firstEducationValue(values,"body"))};
  return (await educationTopics(env)).find(row=>sameEducationTopic(row,item))||null;
}
async function educationContentAlreadyUsed(env, values) {
  const similar=await findSimilarEducationTopic(env,values);
  if(similar) {
    console.warn("Education item skipped, same topic as an earlier one:",firstEducationValue(values,"title"),"/",similar.title_en);
    return true;
  }
  const keys=await educationDuplicateKeys(values);
  if(!keys.length) return false;
  const predicates=keys.map(()=>"(key_type=? AND key_hash=?)").join(" OR ");
  const bindings=keys.flatMap(item=>[item.kind,item.key]);
  const found=await env.DB.prepare("SELECT 1 AS found FROM education_duplicate_registry WHERE "+predicates+" LIMIT 1").bind(...bindings).first();
  return !!found;
}
async function reserveEducationContent(env, category, sourceType, sourceId, values) {
  const keys=await educationDuplicateKeys(values);
  if(!keys.length) return false;
  const statements=keys.map(item=>env.DB.prepare("INSERT OR IGNORE INTO education_duplicate_registry (key_type,key_hash,category,source_type,source_id) VALUES (?,?,?,?,?)").bind(item.kind,item.key,category,sourceType,sourceId));
  const results=await env.DB.batch(statements);
  await ensureEducationTopicHistory(env);
  await saveEducationTopics(env,[{category,title_en:firstEducationValue(values,"title"),body_en:firstEducationValue(values,"body")}]);
  return results.some(result=>Number(result.meta?.changes||0)>0);
}
async function recordPublishedEducationPost(env, post) {
  const category=String(post?.category||"");
  if(!["stories","science","maths"].includes(category)||String(post?.status||"published")!=="published") return {recorded:false,reason:"not_published_education"};
  // Ensure the registry tables exist and let historical backfill advance, but
  // never defer this live write: the backfill cursor may already have passed
  // this newly published post by the time it completes.
  await ensureEducationDuplicateRegistry(env);
  const title=extractBilingual(post.title);
  const body=extractBilingual(post.body);
  const recorded=await reserveEducationContent(env,category,"post",Number(post.id)||0,[["title",title.en],["title",title.te],["body",body.en],["body",body.te]]);
  return {recorded};
}
async function ensureStoryQueueSchema(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS story_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    publish_date TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'stories',
    title_en TEXT NOT NULL,
    title_te TEXT NOT NULL,
    body_en TEXT NOT NULL,
    body_te TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    post_id INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    published_at TEXT,
    UNIQUE(category, publish_date)
  )`).run();
  const columns = await env.DB.prepare("PRAGMA table_info(story_queue)").all();
  const hasCategory = (columns.results || []).some(column => column.name === "category");
  if (!hasCategory) {
    // Preserve existing story queue rows while upgrading to independent category/date slots.
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS story_queue_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      publish_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'stories',
      title_en TEXT NOT NULL,
      title_te TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_te TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      post_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      published_at TEXT,
      UNIQUE(category, publish_date)
    )`).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO story_queue_v2
      (id,publish_date,category,title_en,title_te,body_en,body_te,status,post_id,created_at,published_at)
      SELECT id,publish_date,'stories',title_en,title_te,body_en,body_te,status,post_id,created_at,published_at FROM story_queue`).run();
    await env.DB.prepare("DROP TABLE story_queue").run();
    await env.DB.prepare("ALTER TABLE story_queue_v2 RENAME TO story_queue").run();
  }
  // Weekday theme of a queued story ("Mon"-"Sat"); NULL for older rows.
  if (!(columns.results || []).some(column => column.name === "theme_day")) {
    try { await env.DB.prepare("ALTER TABLE story_queue ADD COLUMN theme_day TEXT").run(); }
    catch (error) { if (!/duplicate column/i.test(String(error?.message || error))) throw error; }
  }
}
function indiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
// Publishes a bilingual story JSON file from the repository into the existing posts table.
async function publishGithubStory(env, publishDate = indiaDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishDate)) throw new Error("Invalid story publish date");
  const rawUrl = "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/stories/" + publishDate + ".json";
  const response = await fetch(rawUrl, { headers: { "Accept": "application/json" }, cache: "no-store" });
  if (response.status === 404) return { published: false, reason: "No GitHub story file for " + publishDate };
  if (!response.ok) throw new Error("GitHub story fetch failed: " + response.status);
  const story = await response.json();
  const titleEn = String(story.title_en || "").trim();
  const titleTe = String(story.title_te || "").trim();
  const bodyEn = String(story.body_en || "").trim();
  const bodyTe = String(story.body_te || "").trim();
  if (story.publish_date !== publishDate || !titleEn || !titleTe || !bodyEn || !bodyTe) {
    throw new Error("GitHub story file has invalid date or missing bilingual fields");
  }
  if (titleEn.length > 200 || titleTe.length > 200 || bodyEn.length > 12000 || bodyTe.length > 16000) {
    throw new Error("GitHub story content exceeds allowed limits");
  }
  const slug = "story-" + publishDate;
  const title = "[[EN]]" + titleEn + "[[TE]]" + titleTe;
  const body = "[[EN]]\n" + bodyEn + "\n[[TE]]\n" + bodyTe;
  const existing = await env.DB.prepare("SELECT id, status FROM posts WHERE slug = ? LIMIT 1").bind(slug).first();
  let postId = existing?.id;
  if (existing && existing.status === "published") {
    return { published: false, already_published: true, post_id: postId, publish_date: publishDate };
  }
  if (existing) {
    await env.DB.prepare("UPDATE posts SET title = ?, body = ?, category = 'stories', status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(title, body, postId).run();
  } else {
    const result = await env.DB.prepare(
      "INSERT INTO posts (slug, title, body, category, status, parent_post_id, created_at) VALUES (?, ?, ?, 'stories', 'published', NULL, CURRENT_TIMESTAMP)"
    ).bind(slug, title, body).run();
    postId = result.meta.last_row_id;
  }
  await recordPublishedEducationPost(env,{id:postId,title,body,category:"stories",status:"published"});
  // The GitHub story file already contains English and Telugu; the translation helper
  // is request-scoped and is not available to this module-level publisher.
  return { published: true, post_id: postId, publish_date: publishDate, title_en: titleEn, source: "GitHub" };
}

 // Manual publisher: newest dated bilingual GitHub story becomes a fresh post on every click.
 async function publishLatestGithubStoryNow(env, targetCategory = "stories", selectedPublishDate = "") {
   if (!["stories","science","maths"].includes(targetCategory)) throw new Error("Choose Stories, Science or Maths as the publishing destination.");
   const listingUrl = "https://api.github.com/repos/mad7289/Neti-Bharatam/contents/stories?ref=main";
   const githubHeaders = {
     "Accept": "application/vnd.github+json",
     "User-Agent": "Neti-Bharatam-Story-Publisher",
     "X-GitHub-Api-Version": "2022-11-28"
   };
   // Use the Worker's existing GitHub token so story listing does not depend on
   // GitHub's much smaller unauthenticated API rate limit.
   if (env.GITHUB_TOKEN) githubHeaders.Authorization = "Bearer " + env.GITHUB_TOKEN;
   const listingResponse = await fetch(listingUrl, {headers:githubHeaders,cache:"no-store"});
   if (!listingResponse.ok) {
     const detail = await listingResponse.text().catch(() => "");
     console.error("GitHub story directory listing failed:", listingResponse.status, detail.slice(0, 500));
     throw new Error("Could not list GitHub story files: " + listingResponse.status + (detail ? " — " + detail.slice(0, 220) : ""));
   }
   const files = await listingResponse.json();
   const candidates = (Array.isArray(files) ? files : []).map(file=>file.name||"").filter(name=>/^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort((a,b)=>b.localeCompare(a));
   if (!candidates.length) throw new Error("No dated GitHub story JSON files were found in stories/.");
   if(selectedPublishDate && !/^\d{4}-\d{2}-\d{2}$/.test(selectedPublishDate)) throw new Error("Choose a valid GitHub story file date.");
   const fileName=selectedPublishDate ? selectedPublishDate+".json" : candidates[0];
   if(selectedPublishDate && !candidates.includes(fileName)) throw new Error("No GitHub story file exists for "+selectedPublishDate+".");
   const publishDate=fileName.slice(0,10);
   const response=await fetch("https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/stories/"+fileName,{headers:{"Accept":"application/json","User-Agent":"Neti-Bharatam-Story-Publisher"},cache:"no-store"});
   if (!response.ok) throw new Error("GitHub story fetch failed: "+response.status);
   const story=await response.json();
   const titleEn=String(story.title_en||"").trim(), titleTe=String(story.title_te||"").trim();
   const bodyEn=String(story.body_en||"").trim(), bodyTe=String(story.body_te||"").trim();
   if(story.publish_date!==publishDate||!titleEn||!titleTe||!bodyEn||!bodyTe) throw new Error("Latest GitHub story file has an invalid date or is missing its English/Telugu title or full story.");
   if(titleEn.length>200||titleTe.length>200||bodyEn.length>12000||bodyTe.length>16000) throw new Error("GitHub story content exceeds allowed limits");
   const slug="story-manual-"+Date.now()+"-"+Math.random().toString(36).slice(2,8);
   const title="[[EN]]"+titleEn+"[[TE]]"+titleTe;
   const body="[[EN]]\n"+bodyEn+"\n[[TE]]\n"+bodyTe;
   // Move/update a matching bilingual Education post in place instead of creating a duplicate.
   const existingPosts=await env.DB.prepare("SELECT id,slug,title,category,status FROM posts WHERE category IN ('stories','science','maths') ORDER BY created_at DESC").all();
  const normalize=value=>String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/\s+/g," ").trim();
   const incomingEn=normalize(titleEn), incomingTe=normalize(titleTe);
   const existing=(existingPosts.results||[]).find(post=>{
     const bilingual=extractBilingual(post.title);
     const existingEn=normalize(bilingual.en), existingTe=normalize(bilingual.te);
     return (incomingEn && existingEn===incomingEn) || (incomingTe && existingTe===incomingTe);
   });
   if(existing){
     await env.DB.prepare("UPDATE posts SET title=?,body=?,category=?,status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?")
       .bind(title,body,targetCategory,existing.id).run();
     await recordPublishedEducationPost(env,{id:existing.id,title,body,category:targetCategory,status:"published"});
     // The GitHub education file already contains English and Telugu content.
     return {published:true,moved_existing:true,post_id:existing.id,previous_category:existing.category,previous_status:existing.status,category:targetCategory,publish_date:publishDate,title_en:titleEn,title_te:titleTe,source:"GitHub",source_file:fileName};
   }
   const result=await env.DB.prepare("INSERT INTO posts (slug,title,body,category,status,parent_post_id,created_at) VALUES (?,?,?,?, 'published',NULL,CURRENT_TIMESTAMP)").bind(slug,title,body,targetCategory).run();
   await recordPublishedEducationPost(env,{id:result.meta.last_row_id,title,body,category:targetCategory,status:"published"});
   // The GitHub education file already contains English and Telugu content.
   return {published:true,post_id:result.meta.last_row_id,category:targetCategory,publish_date:publishDate,title_en:titleEn,title_te:titleTe,source:"GitHub",source_file:fileName};
 }

// Publishes a queued story for its scheduled date without creating a duplicate post.
// One Education post per category per India date. A post only counts for a
// date if it was published on or after that date's midnight IST: an item that
// Admin published early under a future date no longer blocks that day. When
// such an early post holds the date's slug, the day's post uses "<slug>-r".
// One indexed lookup of at most two rows, so no extra D1 cost.
function educationSlug(category, dateKey) {
  return (category === "stories" ? "story-" : category + "-") + dateKey;
}
function indiaDayStartUtc(dateKey) {
  return new Date(dateKey + "T00:00:00+05:30").toISOString().slice(0, 19).replace("T", " ");
}
export async function findEducationDayPost(env, category, dateKey) {
  const slug = educationSlug(category, dateKey), alt = slug + "-r";
  const rows = (await env.DB.prepare("SELECT id, slug, status, created_at FROM posts WHERE slug IN (?, ?)").bind(slug, alt).all()).results || [];
  const primary = rows.find(row => row.slug === slug), second = rows.find(row => row.slug === alt);
  const dayStart = indiaDayStartUtc(dateKey);
  const createdOnOrAfterDay = row => String(row?.created_at || "").replace("T", " ") >= dayStart;
  if (primary?.status === "published" && createdOnOrAfterDay(primary)) return { published: primary, slug };
  if (second?.status === "published") return { published: second, slug: alt };
  // The date's slug belongs to a post published early (before this date).
  if (primary?.status === "published") return { published: null, slug: alt, existing: second || null };
  return { published: null, slug, existing: primary || null };
}
export async function publishQueuedStory(env, queueId = null, category = "stories", publishDateOverride = null, options = {}) {
  await ensureStoryQueueSchema(env);
  const row = queueId
    ? await env.DB.prepare("SELECT * FROM story_queue WHERE id = ? AND status = 'queued'").bind(queueId).first()
    : await env.DB.prepare("SELECT * FROM story_queue WHERE category = ? AND status = 'queued' ORDER BY publish_date ASC, id ASC LIMIT 1").bind(category).first();
  if (!row) return { published: false, reason: "No queued " + category + " topic is available" };
  const postCategory = QUEUE_CATEGORIES.includes(row.category) ? row.category : "stories";
  // Manual Admin publishing always uses today's India date, never the queue
  // item's future date, so it cannot take a future day's slot.
  const manual = options?.manual === true;
  const publishDate = manual ? indiaDateKey()
    : /^\d{4}-\d{2}-\d{2}$/.test(String(publishDateOverride||"")) ? String(publishDateOverride) : row.publish_date;
  const title = "[[EN]]" + row.title_en + "[[TE]]" + row.title_te;
  const body = "[[EN]]\n" + row.body_en + "\n[[TE]]\n" + row.body_te;
  const day = await findEducationDayPost(env, postCategory, publishDate);
  let slug = day.slug, existing = day.existing, guardDate = publishDate;
  if (day.published) {
    // Today's post is already out: a manual publish becomes an extra post with
    // its own slug; a scheduled run leaves the queue item untouched.
    if (!manual) return { published:false,already_published:true,post_id:day.published.id,publish_date:publishDate,category:postCategory };
    slug = educationSlug(postCategory, publishDate) + "-manual-" + row.id;
    guardDate = publishDate + "-manual-" + row.id;
    existing = null;
  }
  await env.DB.prepare(PUBLISH_GUARD_SCHEMA).run();
  await env.DB.prepare("DELETE FROM category_publish_guard WHERE category=? AND publish_date=? AND created_at < datetime('now','-15 minutes')").bind(postCategory,guardDate).run();
  const guard = await env.DB.prepare("INSERT OR IGNORE INTO category_publish_guard (category,publish_date) VALUES (?,?)").bind(postCategory,guardDate).run();
  if (Number(guard.meta?.changes||0)===0) return {published:false,already_publishing:true,reason:"A publish attempt for "+postCategory+" on "+publishDate+" is already in progress."};
  const claim = await env.DB.prepare("UPDATE story_queue SET status='publishing' WHERE id=? AND status='queued'").bind(row.id).run();
  if (Number(claim.meta?.changes||0)===0) {
    await env.DB.prepare("DELETE FROM category_publish_guard WHERE category=? AND publish_date=?").bind(postCategory,guardDate).run();
    return {published:false,reason:"This queue item is already being published or has been consumed."};
  }
  try {
    let postId = existing?.id;
    if (existing) {
      await env.DB.prepare("UPDATE posts SET title=?,body=?,category=?,status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(title,body,postCategory,postId).run();
    } else {
      const result = await env.DB.prepare(
        "INSERT INTO posts (slug, title, body, category, status, parent_post_id, created_at) VALUES (?, ?, ?, ?, 'published', NULL, CURRENT_TIMESTAMP)"
      ).bind(slug,title,body,postCategory).run();
      postId = result.meta.last_row_id;
    }
    await env.DB.prepare("UPDATE story_queue SET status='published',post_id=?,published_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('publishing','queued')")
      .bind(postId,row.id).run();
    // Generate both persistent Telugu and Hindi translations immediately after
    // publication. The scheduled translation backfill remains the retry path.
    try {
      const translation=await translateAndSavePost(env,{id:postId,title,body,category:postCategory,status:"published"});
      if(!translation?.success) console.warn("Education translation will be retried by the translation backfill:",postId,translation?.error||"translation incomplete");
    } catch(error) {
      console.error("Education translation failed; scheduled backfill will retry:",postId,error?.message||String(error));
    }
    try {
      await recordPublishedEducationPost(env,{id:postId,title,body,category:postCategory,status:"published"});
    } catch(error) {
      console.error("Published Education post registry update failed; backfill will retry:",postId,error);
    }
    // Queue items are bilingual at source; no request-scoped translation call is needed.
    return { published:true,id:row.id,post_id:postId,slug,publish_date:publishDate,queued_for:row.publish_date,category:postCategory,title_en:row.title_en };
  } catch(error) {
    await env.DB.prepare("UPDATE story_queue SET status='queued' WHERE id=? AND status='publishing'").bind(row.id).run();
    await env.DB.prepare("DELETE FROM category_publish_guard WHERE category=? AND publish_date=?").bind(postCategory,guardDate).run();
    throw error;
  }
}

// Automatically approve ordinary visitor comments while routing links, spam and abusive text to review.
function commentNeedsModeration(name, comment) {
  const text = String(name || "") + "\n" + String(comment || "");
  if (/<\s*\/?\s*(script|iframe|object|embed|svg|style|form)\b|\bon\w+\s*=|javascript\s*:/i.test(text)) return true;
  // External links are held for a human check so malicious destinations are never published automatically.
  if (/(?:https?:\/\/|www\.)/i.test(text)) return true;
  if (/\b(?:casino|porn|xxx|viagra|crypto\s+giveaway|guaranteed\s+returns|seo\s+services|buy\s+followers|backlinks|work\s+from\s+home\s+earn|loan\s+without\s+documents)\b/i.test(text)) return true;
  if (/\b(?:fuck|fucking|motherfucker|shit|bullshit|bitch|asshole|bastard|cunt|dickhead)\b/i.test(text)) return true;
  return false;
}

// Additive comment tracking only; existing comments and posts are preserved.
async function ensureAutoApprovalTrackingSchema(env) {
  if (!autoApprovalTrackingSchemaPromise) {
    autoApprovalTrackingSchemaPromise = (async () => {
      const columns = await env.DB.prepare("PRAGMA table_info(comments)").all();
      if (!(columns.results || []).some(column => column.name === "auto_approved_at")) {
        await env.DB.prepare("ALTER TABLE comments ADD COLUMN auto_approved_at TEXT").run();
      }
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_comments_auto_approved_at ON comments(auto_approved_at, id)").run();
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS comment_admin_review_state (id INTEGER PRIMARY KEY CHECK(id=1), last_reviewed_comment_id INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
      await env.DB.prepare("INSERT OR IGNORE INTO comment_admin_review_state (id, last_reviewed_comment_id) VALUES (1, 0)").run();
    })().catch(error => { autoApprovalTrackingSchemaPromise = null; throw error; });
  }
  await autoApprovalTrackingSchemaPromise;
}

// Track which comments were created directly by the site administrator.
async function ensureAdminCommentAuthorSchema(env) {
  const columns = await env.DB.prepare("PRAGMA table_info(comments)").all();
  const hasColumn = (columns.results || []).some(column => column.name === "admin_authored");
  if (!hasColumn) {    await env.DB.prepare("ALTER TABLE comments ADD COLUMN admin_authored INTEGER NOT NULL DEFAULT 0").run();
    await env.DB.prepare("UPDATE comments SET admin_authored = 1 WHERE visitor_name = 'Neti Bharatam' AND status = 'approved'").run();
  }
}



// Visitor comment threading: replies are attached to the approved comment they answer.
async function ensureCommentThreadSchema(env) {
  const columns = await env.DB.prepare("PRAGMA table_info(comments)").all();
  const hasColumn = (columns.results || []).some(column => column.name === "parent_comment_id");
  if (!hasColumn) {
    await env.DB.prepare("ALTER TABLE comments ADD COLUMN parent_comment_id INTEGER REFERENCES comments(id)").run();
  }
}

// Persistent Cron diagnostics: records every trigger and each scheduled task outcome.
async function writeCronLog(env, cron, task, status, details = "") {
  try {
    await once("cron_execution_log", () => env.DB.prepare(`CREATE TABLE IF NOT EXISTS cron_execution_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cron TEXT NOT NULL,
      task TEXT NOT NULL,
      status TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      started_at TEXT DEFAULT CURRENT_TIMESTAMP,
      finished_at TEXT,
      details TEXT
    )`).run());
    await env.DB.prepare(
      "INSERT INTO cron_execution_log (cron, task, status, scheduled_at, finished_at, details) VALUES (?, ?, ?, ?, CASE WHEN ? IN ('success','error','skipped') THEN CURRENT_TIMESTAMP ELSE NULL END, ?)"
    ).bind(String(cron || "unknown"), String(task), String(status), new Date().toISOString(), String(status), String(details).slice(0, 1800)).run();
  } catch (error) {
    console.error("Could not write Cron diagnostic log:", error);
  }
}
// Retain News Desk posts for NEWS_ARCHIVE_DAYS. Never touch other categories.
export async function cleanupOldNews(env) {
  await ensurePibNewsSchema(env);
  await ensureGlobalNewsSchema(env);
  await ensureUSJobsSchema(env);
  // Runs every 15 minutes. A (category, created_at) index plus a plain
  // created_at comparison means each run reads only the rows that are old,
  // not every News row (datetime(created_at) cannot use an index).
  await once("idx_posts_category_created", () => env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_category_created ON posts(category, created_at)").run());
  const cutoff = d1DaysAgo(NEWS_ARCHIVE_DAYS);
  const oldPosts = "SELECT id FROM posts WHERE category = 'news' AND created_at < ?";
  const oldRows = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM posts WHERE category = 'news' AND created_at < ?"
  ).bind(cutoff).first();
  const count = Number(oldRows?.total || 0);
  if (!count) return { deleted: 0, cutoff_days: NEWS_ARCHIVE_DAYS };

  // Remove dependent rows first, then registry entries, then only the old news posts.
  await env.DB.prepare("DELETE FROM comments WHERE post_id IN (" + oldPosts + ")").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM pib_news_registry WHERE post_id IN (" + oldPosts + ")").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM global_news_registry WHERE post_id IN (" + oldPosts + ")").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM us_jobs_news_registry WHERE post_id IN (" + oldPosts + ")").bind(cutoff).run();
  await ensurePostTranslationsSchema(env);
  await env.DB.prepare("DELETE FROM post_translations_v2 WHERE post_id IN (" + oldPosts + ")").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM posts WHERE category = 'news' AND created_at < ?").bind(cutoff).run();
  await ensureGlobalNewsSeenUrls(env);
  await env.DB.prepare("DELETE FROM global_news_seen_urls WHERE created_at < ?").bind(cutoff).run();
  await ensureNewsAttemptsSchema(env);
  await env.DB.prepare("DELETE FROM news_translation_attempts WHERE updated_at < ?").bind(cutoff).run();
  return { deleted: count, cutoff_days: NEWS_ARCHIVE_DAYS };
}

// Keep Stories, Science and Maths posts for three months. Their titles and main
// words stay in education_topic_history, so a removed topic is never repeated.
// Deliberately scoped: Career Guidance, markets and News are excluded.
const EDUCATION_RETENTION_DAYS = 90;
export async function cleanupOldEducationPosts(env) {
  const categories = ["stories", "science", "maths"];
  // Plain created_at comparison: reads only the old rows through the
  // (category, created_at) index. At most 40 posts a run, because D1 allows 100
  // bound values per statement; any others are removed the next night.
  await once("idx_posts_category_created", () => env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_category_created ON posts(category, created_at)").run());
  const oldRows = [];
  for (const category of categories) {
    const rows = await env.DB.prepare(
      "SELECT id, title, body, category FROM posts WHERE category = ? AND created_at < ? ORDER BY created_at LIMIT ?"
    ).bind(category, d1DaysAgo(EDUCATION_RETENTION_DAYS), 40 - oldRows.length).all();
    oldRows.push(...(rows.results || []));
    if (oldRows.length >= 40) break;
  }
  if (!oldRows.length) return { deleted: 0, deleted_images: 0, retained_or_failed_images: 0, cutoff_days: EDUCATION_RETENTION_DAYS, categories };

  // Remember the topics before anything is deleted.
  await ensureEducationTopicHistory(env);
  await saveEducationTopics(env, oldRows.map(row => ({ category: row.category, title_en: extractBilingual(row.title).en, body_en: extractBilingual(row.body).en })));

  const ids = oldRows.map(row => Number(row.id)).filter(Number.isFinite);
  const idPlaceholders = ids.map(() => "?").join(",");
  // Preserve any newer or out-of-scope child posts by detaching them before old parents are removed.
  await env.DB.prepare(
    "UPDATE posts SET parent_post_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE parent_post_id IN (" + idPlaceholders + ") AND id NOT IN (" + idPlaceholders + ")"
  ).bind(...ids, ...ids).run();

  await env.DB.prepare("DELETE FROM comments WHERE post_id IN (" + idPlaceholders + ")").bind(...ids).run();
  await ensurePostTranslationsSchema(env);
  await env.DB.prepare("DELETE FROM post_translations_v2 WHERE post_id IN (" + idPlaceholders + ")").bind(...ids).run();
  await env.DB.prepare("DELETE FROM posts WHERE id IN (" + idPlaceholders + ")").bind(...ids).run();

  // The helper deletes only images no remaining post references; shared images are retained.
  const imageCleanup = await deleteUnusedGithubImages(env, oldRows.map(row => row.body || ""), ids);
  const byCategory = Object.fromEntries(categories.map(category => [
    category, oldRows.filter(row => row.category === category).length
  ]));
  return {
    deleted: ids.length,
    by_category: byCategory,
    deleted_images: imageCleanup.deleted,
    retained_or_failed_images: imageCleanup.skipped,
    cutoff_days: EDUCATION_RETENTION_DAYS,
    categories
  };
}

async function runCronTask(env, cron, task, action, options = {}) {
  // quiet: tasks that run every minute only log errors and runs that did work,
  // instead of writing two log rows every minute.
  if (!options.quiet) await writeCronLog(env, cron, task, "started");
  try {
    const result = await action();
    if (options.quiet && !(result?.translated || result?.failed || result?.closed)) return result;
    // A completed check that deliberately waits for cooldown is not a publishing success.
    const outcomeStatus = result?.status === "backoff" || result?.status === "waiting" || result?.published === false || result?.already_published ? "skipped" : "success";
    await writeCronLog(env, cron, task, outcomeStatus, JSON.stringify(result ?? { completed: true }));
    return result;
  } catch (error) {
    await writeCronLog(env, cron, task, "error", error?.stack || error?.message || String(error));
    console.error("Scheduled task failed:", task, error);
    throw error;
  }
}

// ============================================================
// 8. WORKER ENTRY POINT: CRON JOBS AND HTTP API ROUTES
// Keep route paths and cron expressions aligned with Cloudflare settings.
// ============================================================
// ============================================================
// POST TRANSLATIONS, TRADE STATUS AND POST INDEX HELPERS
// (Previously declared inside fetch(), which hid them from the cron
// handler: the every-minute translation backfill failed with
// "backfillPostTranslations is not defined".)
// ============================================================
// Backfill legacy posts that were saved without a creation timestamp.
async function ensurePostTimestamps(env) {
  // Repair NULL, blank, and malformed legacy timestamps. Prefer a valid
  // updated_at value; otherwise use the current database time so the UI
  // never receives an unparsable date string.
  await env.DB.prepare(
    "UPDATE posts SET created_at = CASE WHEN datetime(updated_at) IS NOT NULL THEN updated_at ELSE CURRENT_TIMESTAMP END WHERE created_at IS NULL OR TRIM(created_at) = '' OR datetime(created_at) IS NULL"
  ).run();
}

// Trade status schema check uses no module-level state (prevents Worker TDZ errors).

// Persistent English/Telugu/Hindi translations for every published post.
// Versioned multilingual storage supports English, Telugu or Hindi as the source language.
async function ensurePostTranslationsSchema(env) {
  await once("post_translations_v2_schema", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS post_translations_v2 (post_id INTEGER NOT NULL, lang TEXT NOT NULL CHECK(lang IN ('en','te','hi')), title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', source_hash TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(post_id,lang))").run());
}
function isMarketTranslationPost(post) { return !!post && Number(post.id) > 0 && !!String(post.category || ""); }
function splitPostTranslationSource(post) {
  const rawTitle=String(post?.title||""), rawBody=String(post?.body||"");
  const bilingualTitle=rawTitle.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
  const bilingualBody=rawBody.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
  if(bilingualTitle||bilingualBody) return {sourceLang:"en",title:bilingualTitle?bilingualTitle[1].trim():rawTitle,body:bilingualBody?bilingualBody[1].trim():rawBody,providedTe:{title:bilingualTitle?bilingualTitle[2].trim():"",body:bilingualBody?bilingualBody[2].trim():""}};
  const sample=rawTitle+"\n"+rawBody,letters=Array.from(sample).filter(ch=>/\p{L}/u.test(ch));
  const count=(lo,hi)=>letters.filter(ch=>{const n=ch.codePointAt(0);return n>=lo&&n<=hi;}).length;
  const hi=count(0x0900,0x097f),te=count(0x0c00,0x0c7f);
  const sourceLang=hi/Math.max(1,letters.length)>=0.20&&hi>=te?"hi":te/Math.max(1,letters.length)>=0.20?"te":"en";
  return {sourceLang,title:rawTitle,body:rawBody,providedTe:null};
}
function postTranslationHashInput(source) {
  return TRANSLATION_ENGINE_VERSION+"\n"+source.sourceLang+"\n"+source.title+"\n"+source.body+"\n"+(source.providedTe?.title||"")+"\n"+(source.providedTe?.body||"");
}
async function attachPostTranslations(env,input) {
  const allPosts=(Array.isArray(input)?input:[input]).filter(Boolean),translatablePosts=allPosts.filter(isMarketTranslationPost);
  if(!translatablePosts.length)return input;
  await ensurePostTranslationsSchema(env);
  const sources=new Map();
  for(const post of translatablePosts)sources.set(Number(post.id),splitPostTranslationSource(post));
  const ids=[...new Set(translatablePosts.map(post=>Number(post.id)).filter(Boolean))],expectedHashes=new Map();
  await Promise.all(translatablePosts.map(async post=>expectedHashes.set(Number(post.id),await sha256(postTranslationHashInput(sources.get(Number(post.id)))))));
  const byId=new Map();
  // News carries its own translations. They are used only while they belong to
  // the current text, so an edited post never shows an old translation.
  for(const post of translatablePosts){
    if(!post.news_translations)continue;
    try{const own=JSON.parse(post.news_translations);if(own.hash===expectedHashes.get(Number(post.id))&&own.te?.body&&own.hi?.body)byId.set(Number(post.id),{te:own.te,hi:own.hi});}catch{/* read the stored rows below */}
  }
  const remaining=ids.filter(id=>!byId.has(id));
  for(let i=0;i<remaining.length;i+=80){
    const batch=remaining.slice(i,i+80),rows=await env.DB.prepare("SELECT post_id,lang,title,body,source_hash FROM post_translations_v2 WHERE post_id IN ("+batch.map(()=>"?").join(",")+")").bind(...batch).all();
    for(const row of rows.results||[]){if(row.source_hash!==expectedHashes.get(Number(row.post_id)))continue;if(!byId.has(Number(row.post_id)))byId.set(Number(row.post_id),{});byId.get(Number(row.post_id))[row.lang]=row;}
  }
  const merged=allPosts.map(({news_translations,...post})=>{
    if(!isMarketTranslationPost(post))return post;
    const source=sources.get(Number(post.id)),translations=byId.get(Number(post.id))||{},providedTe=source.providedTe;
    return {...post,
      title_en:translations.en?.title||(source.sourceLang==="en"?source.title:""),
      body_en:translations.en?.body||(source.sourceLang==="en"?source.body:""),
      title_te:translations.te?.title||(providedTe?.title||(source.sourceLang==="te"?source.title:"")),
      body_te:translations.te?.body||(providedTe?.body||(source.sourceLang==="te"?source.body:"")),
      title_hi:translations.hi?.title||(source.sourceLang==="hi"?source.title:""),
      body_hi:translations.hi?.body||(source.sourceLang==="hi"?source.body:""),
      translation_source_lang:source.sourceLang
    };
  });
  return Array.isArray(input)?merged:merged[0];
}
function translationUrls(value){return String(value||"").match(/https?:\/\/[^\s)]+/g)||[];}
function translationSymbols(value){return String(value||"").match(new RegExp(MARKET_SYMBOL_PATTERN,"g"))||[];}
// The fixed lines of trade posts, so that a short update needs no AI at all and
// is ready in Telugu and Hindi even when the free AI limit of the day is used up.
const TRADE_PRICE = "(@?\\s*\\$?\\s*\\d[\\d.,]*(?:\\s*[/–-]\\s*\\d[\\d.,]*)?\\s*\\$?)";
const TRADE_LABELS = [
  ["entry(?:\\s*price)?", "ఎంట్రీ ధర", "एंट्री भाव"],
  ["entry(?:\\s*price)?\\s*/\\s*current\\s*(?:trading\\s*)?price", "ఎంట్రీ ధర/ప్రస్తుత ధర", "एंट्री भाव/मौजूदा भाव"],
  ["current\\s*(?:trading\\s*)?price", "ప్రస్తుత ధర", "मौजूदा भाव"],
  ["target(?:\\s*price)?", "టార్గెట్", "लक्ष्य"],
  ["stop\\s*-?\\s*loss", "స్టాప్ లాస్", "स्टॉप लॉस"],
  ["trailing\\s*stop\\s*-?\\s*loss", "ట్రెయిలింగ్ స్టాప్ లాస్", "ट्रेलिंग स्टॉप लॉस"],
  ["trailing\\s*stop\\s*-?\\s*loss\\s*alert", "ట్రెయిలింగ్ స్టాప్ లాస్ అలర్ట్", "ट्रेलिंग स्टॉप लॉस अलर्ट"],
  ["exit\\s*price", "ఎగ్జిట్ ధర", "एग्ज़िट भाव"],
  ["support", "సపోర్ట్", "सपोर्ट"],
  ["resistance", "రెసిస్టెన్స్", "रेज़िस्टेंस"]
].map(([label, te, hi]) => ({ pattern: new RegExp("^" + label + "(\\s*[:=]?\\s*)" + TRADE_PRICE + "$", "i"), te, hi }));
const TRADE_LINES = [
  [/^update\s*#\s*(\d+)\s*[:.-]?$/i, "అప్‌డేట్ #$1", "अपडेट #$1"],
  [/^disclaimer:\s*for educational purposes only\.\s*not investment advice\.?$/i, "గమనిక: ఇది విద్యా ప్రయోజనాల కోసం మాత్రమే. పెట్టుబడి సలహా కాదు.", "अस्वीकरण: केवल शैक्षिक उद्देश्यों के लिए। यह निवेश सलाह नहीं है।"],
  [/^trade\s*update$/i, "ట్రేడ్ అప్‌డేట్", "ट्रेड अपडेट"],
  [/^trade\s*closed\.?$/i, "ట్రేడ్ ముగిసింది", "ट्रेड बंद हुआ"],
  [/^bitcoin\s*\/\s*tether$/i, "బిట్‌కాయిన్/టెథర్", "बिटकॉइन/टेथर"],
  [/^us\s*oil$/i, "యూఎస్ ఆయిల్", "यूएस ऑयल"],
  [/^gold\s*chart$/i, "గోల్డ్ చార్ట్", "गोल्ड चार्ट"]
];
const TRADE_TIME_UNITS = { min: ["నిమిషం", "నిమిషాలు", "मिनट", "मिनट"], hour: ["గంట", "గంటలు", "घंटा", "घंटे"], day: ["రోజు", "రోజులు", "दिन", "दिन"] };
// Returns "" for a line that is not one of the fixed lines.
export function translateTradeLine(line, lang) {
  const text = String(line || "").trim(), te = lang === "te";
  // Nothing to translate: a picture, a number, or a trade name such as BTC-01.
  if (!/\p{L}/u.test(text) || /^!\[[^\]]*\]\([^)\s]+\)$/.test(text) || /^[A-Z]+(?:-[A-Z]+)*-\d+$/.test(text)) return line;
  for (const [pattern, telugu, hindi] of TRADE_LINES) if (pattern.test(text)) return text.replace(pattern, te ? telugu : hindi);
  for (const label of TRADE_LABELS) if (label.pattern.test(text)) return text.replace(label.pattern, (match, separator, price) => label[lang] + separator + price);
  const time = text.match(/^time\s*frame\s*:?\s*(\d+)\s*(min|hour|hr|day)(?:ute)?s?$/i);
  if (!time) return "";
  const unit = TRADE_TIME_UNITS[time[2].toLowerCase().replace("hr", "hour")];
  return (te ? "టైమ్ ఫ్రేమ్: " : "टाइम फ्रेम: ") + time[1] + " " + unit[(te ? 0 : 2) + (Number(time[1]) === 1 ? 0 : 1)];
}
// Only the lines that are not fixed go to the translation service. Without the
// picture links they can use the small Indian-language model.
async function translatePostText(text,lang,source,post,env) {
  if(source.sourceLang!=="en"||lang==="en"||!MARKET_TRADE_CATEGORIES.has(post.category)||/^\s*\|/m.test(text))return translateTextToLanguage(text,lang,source.sourceLang,env,{azure:true});
  const lines=text.split("\n"),output=lines.map(line=>line.trim()?translateTradeLine(line,lang):line);
  const open=lines.map((line,index)=>line.trim()&&!output[index]?index:-1).filter(index=>index>=0);
  if(!open.length)return output.join("\n");
  const answer=await translateTextToLanguage(open.map(index=>lines[index].trim()).join("\n"),lang,"en",env,{azure:true});
  const translated=String(answer||"").split("\n").filter(line=>line.trim());
  if(!answer)return "";
  if(translated.length!==open.length)return translateTextToLanguage(text,lang,"en",env,{azure:true});
  open.forEach((index,at)=>{output[index]=translated[at];});
  return output.join("\n");
}
// An update mostly has the title of the post before it, which is translated already.
async function titleFromParentPost(env,post,lang) {
  const row=await env.DB.prepare("SELECT p.title,p.body,t.title AS translated,t.source_hash FROM posts c JOIN posts p ON p.id=c.parent_post_id JOIN post_translations_v2 t ON t.post_id=p.id AND t.lang=? WHERE c.id=?").bind(lang,post.id).first();
  return row&&row.title===post.title&&row.source_hash===await sha256(postTranslationHashInput(splitPostTranslationSource(row)))?row.translated:"";
}
async function translateAndSavePost(env,post,requestedLanguages=["te","hi"]) {
  try{
    if(!post?.id||!post.title||!post.body)return {success:false,error:"Post content is incomplete"};
    if(!isMarketTranslationPost(post))return {success:true,skipped:true,reason:"No translatable post"};
    const source=splitPostTranslationSource(post),sourceHash=await sha256(postTranslationHashInput(source));
    const available=new Set([source.sourceLang]);
    if(source.providedTe?.title&&source.providedTe?.body)available.add("te");
    const requested=new Set(Array.isArray(requestedLanguages)&&requestedLanguages.length?requestedLanguages:["en","te","hi"]);
    const targetLanguages=["en","te","hi"].filter(lang=>!available.has(lang)&&(requested.has(lang)||source.sourceLang!=="en"));
    if(!targetLanguages.length)return {success:true,skipped:true};
    await ensurePostTranslationsSchema(env);
    const existing=await env.DB.prepare("SELECT lang FROM post_translations_v2 WHERE post_id=? AND source_hash=?").bind(post.id,sourceHash).all();
    const existingLanguages=new Set((existing.results||[]).map(row=>row.lang)),missingLanguages=targetLanguages.filter(lang=>!existingLanguages.has(lang));
    if(!missingLanguages.length)return {success:true,skipped:true};
    const sourceLinks=translationUrls(source.body).sort(),sourceSymbols=translationSymbols(source.title+"\n"+source.body).sort(),problems=[];
    // Each language is saved by itself: a problem with Telugu must not stop Hindi.
    for(const lang of missingLanguages){
      const name={en:"English",te:"Telugu",hi:"Hindi"}[lang];
      lastTranslationError="";
      const title=await titleFromParentPost(env,post,lang)||await translatePostText(source.title,lang,source,post,env),body=title&&await translatePostText(source.body,lang,source,post,env);
      if(!title||!body){problems.push(name+" is not ready yet, because "+(isWorkersAiDailyQuotaError(lastTranslationError)?"the free AI limit for today is used up":"the translation service gave no complete answer"));continue;}
      const links=translationUrls(body).sort(),symbols=translationSymbols(title+"\n"+body).sort();
      if(!numbersMatch(source.title+"\n"+source.body,title+"\n"+body)||sourceLinks.join("|")!==links.join("|")||sourceSymbols.join("|")!==symbols.join("|")){problems.push(name+" is not ready yet, because a number, link or symbol in the translation was wrong");continue;}
      await env.DB.prepare("INSERT INTO post_translations_v2 (post_id,lang,title,body,source_hash,updated_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(post_id,lang) DO UPDATE SET title=excluded.title,body=excluded.body,source_hash=excluded.source_hash,updated_at=CURRENT_TIMESTAMP").bind(post.id,lang,title,body,sourceHash).run();
    }
    if(problems.length){console.warn("Post translation was not completed:",problems.join(". "));return {success:false,error:problems.join(". ")+". The site will try again by itself."};}
    return {success:true,translated_languages:missingLanguages,source_language:source.sourceLang};
  }catch(error){console.warn("Post translation was not completed:",String(error?.message||error));return {success:false,error:String(error?.message||"Translation service unavailable").slice(0,240)};}
}
// A random gap is tried, not always the newest, so a post that keeps
// failing cannot hold back the others. Reads only Education posts (about 230 at
// three months) and their Hindi rows, once every 30 minutes.
async function translateOneMissingEducationPost(env) {
  const post=await env.DB.prepare("SELECT p.id,p.title,p.body,p.category,p.status FROM posts p LEFT JOIN post_translations_v2 t ON t.post_id=p.id AND t.lang='hi' WHERE p.category IN ('stories','science','maths') AND p.status='published' AND t.post_id IS NULL ORDER BY RANDOM() LIMIT 1").first();
  if(!post) return null;
  const result=await translateAndSavePost(env,post,["hi"]);
  return {translated:result.success?1:0,failed:result.success?0:1,education_post_id:Number(post.id),processed:1,...(result.error?{error:result.error}:{})};
}
// A trade post that missed its translation is tried again within the hour, not
// when the slow walk through all old posts reaches it. Reads only the trade
// posts of the last three days (about 20) through the (category, created_at) index.
async function translateOneRecentTradePost(env,now) {
  const categories=[...MARKET_TRADE_CATEGORIES];
  const rows=(await env.DB.prepare("SELECT id,title,body,category FROM posts WHERE category IN ("+categories.map(()=>"?").join(",")+") AND created_at>=? AND status='published' ORDER BY created_at DESC LIMIT 60").bind(...categories,new Date(now-3*86400000).toISOString().slice(0,19).replace("T"," ")).all()).results||[];
  if(!rows.length)return null;
  const saved=(await env.DB.prepare("SELECT post_id,source_hash FROM post_translations_v2 WHERE lang IN ('te','hi') AND post_id IN ("+rows.map(()=>"?").join(",")+")").bind(...rows.map(row=>row.id)).all()).results||[];
  const gaps=[];
  for(const post of rows){
    const source=splitPostTranslationSource(post),hash=await sha256(postTranslationHashInput(source));
    const needed=source.sourceLang==="en"&&!source.providedTe?2:1;
    if(saved.filter(row=>Number(row.post_id)===Number(post.id)&&row.source_hash===hash).length<needed)gaps.push(post);
  }
  if(!gaps.length)return null;
  // A random gap, so a post that keeps failing cannot hold back the others.
  const post=gaps[Math.floor(Math.random()*gaps.length)],result=await translateAndSavePost(env,post);
  return {translated:result.success?1:0,failed:result.success?0:1,recent_post_id:Number(post.id),processed:1,...(result.error?{error:result.error}:{})};
}
export async function backfillPostTranslations(env, limit = 3, now = Date.now()) {
  await ensurePostTranslationsSchema(env);
  // Education posts are published at 9 PM, when the day's free Workers AI
  // allowance is usually used up by News, so their Hindi was never made. Every
  // second run now goes to them first; the number of AI calls does not change.
  if(Math.floor(now/900000)%2===0) {
    const education=await translateOneMissingEducationPost(env);
    if(education) return education;
  } else {
    const recent=await translateOneRecentTradePost(env,now);
    if(recent) return recent;
  }
  await once("translation_backfill_state", async () => {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS translation_backfill_state (id INTEGER PRIMARY KEY CHECK(id=1), last_post_id INTEGER NOT NULL DEFAULT 0, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
    await env.DB.prepare("INSERT OR IGNORE INTO translation_backfill_state (id,last_post_id) VALUES (1,0)").run();
  });
  const state=await env.DB.prepare("SELECT last_post_id FROM translation_backfill_state WHERE id=1").first();
  let afterId=Number(state?.last_post_id||0);
  // News is translated before it is published, so it needs no backfill.
  let rows=await env.DB.prepare("SELECT p.id,p.title,p.body,p.category FROM posts p WHERE p.status='published' AND p.category<>'news' AND p.id>? ORDER BY p.id ASC LIMIT ?").bind(afterId,Math.min(5,Math.max(1,Number(limit)||3))).all();
  // The cursor advances even when a translation provider temporarily fails; failed records are revisited after the cycle wraps.
  if(!(rows.results||[]).length){
    afterId=0;
    await env.DB.prepare("UPDATE translation_backfill_state SET last_post_id=0,updated_at=CURRENT_TIMESTAMP WHERE id=1").run();
    rows=await env.DB.prepare("SELECT p.id,p.title,p.body,p.category FROM posts p WHERE p.status='published' AND p.category<>'news' AND p.id>? ORDER BY p.id ASC LIMIT ?").bind(afterId,Math.min(5,Math.max(1,Number(limit)||3))).all();
  }
  let translated=0,failed=0,lastId=afterId;
  for(const post of rows.results||[]){
    lastId=Number(post.id);
    const result=await translateAndSavePost(env,post);
    if(result.success)translated++;else failed++;
  }
  if(lastId>afterId)await env.DB.prepare("UPDATE translation_backfill_state SET last_post_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(lastId).run();
  return {translated,failed,last_post_id:lastId,processed:(rows.results||[]).length};
}
let tradeStatusSchemaPromise = null;
async function ensureTradeStatusSchema(env){
  if(!tradeStatusSchemaPromise){
    tradeStatusSchemaPromise=(async()=>{
      const info=await env.DB.prepare("PRAGMA table_info(posts)").all();
      const names=new Set((info.results||[]).map(c=>String(c.name).toLowerCase()));
      for(const [name,type] of [["trade_status","TEXT"],["trade_started_on","TEXT"],["trade_closed_on","TEXT"],["trade_display_value","REAL"],["stock_entry_price","REAL"],["stock_current_price","REAL"],["stock_points","REAL"],["stock_pnl_amount","REAL"],["stock_change_percent","REAL"],["stock_quantity","INTEGER"],["stock_symbol","TEXT"],["news_translations","TEXT"]]){
        if(!names.has(name)){
          try{await env.DB.prepare("ALTER TABLE posts ADD COLUMN "+name+" "+type).run();}
          catch(error){
            const again=await env.DB.prepare("PRAGMA table_info(posts)").all();
            if(!(again.results||[]).some(c=>String(c.name).toLowerCase()===name))throw error;
          }
        }
      }
      // Closing time and price of Global Markets trades, and what the automatic close has seen so far.
      for(const [name,type] of [["trade_closed_at","TEXT"],["trade_exit_price","REAL"],["trade_exit_reason","TEXT"],["trade_watch","TEXT"]]){
        if(names.has(name))continue;
        try{await env.DB.prepare("ALTER TABLE posts ADD COLUMN "+name+" "+type).run();}
        catch(error){if(!/duplicate column/i.test(String(error?.message||error)))throw error;}
      }
    })().catch(error=>{tradeStatusSchemaPromise=null;throw error;});
  }
  await tradeStatusSchemaPromise;
}
// Counts every trade once. Shared by /trade-performance and /market-highlights.
// rows: one per trade, with category, trade_status and pnl.
function countMarketTrades(rows) {
  const categoryNames = {
    nifty: { name: "Nifty", href: "nifty.html", group: "indian" },
    "bank-nifty": { name: "Bank Nifty", href: "bank-nifty.html", group: "indian" },
    sensex: { name: "Sensex", href: "sensex.html", group: "indian" },
    stocks: { name: "Stocks", href: "stocks.html", group: "indian" },
    bitcoin: { name: "Bitcoin", href: "bitcoin.html", group: "global" },
    gold: { name: "Gold", href: "gold.html", group: "global" },
    silver: { name: "Silver", href: "silver.html", group: "global" },
    copper: { name: "Copper", href: "copper.html", group: "global" },
    "crude-oil": { name: "Crude Oil", href: "crude-oil.html", group: "global" }
  };
  const makeCounts = () => ({ total_trades: 0, active: 0, profit_5k_plus: 0, profit_5_10k: 0, profit_10_15k: 0, profit_15_20k: 0, target_hit_closed: 0, stop_loss: 0, trade_closed: 0, early_exit: 0 });
  const categories = Object.fromEntries(Object.keys(categoryNames).map(key => [key, { category: key, ...categoryNames[key], ...makeCounts() }]));
  const totals = makeCounts();
  const add = (target, key) => { target[key] += 1; };
  for (const row of rows) {
    const item = categories[row.category];
    if (!item) continue;
    const status = String(row.trade_status || "").toLowerCase();
    const pnl = Number(row.pnl || 0);
    add(item, "total_trades"); add(totals, "total_trades");
    const isProfitClosed = ["target_hit_closed", "trade_closed", "completed", "early_exit"].includes(status) && pnl >= 5000;
    if (isProfitClosed) { add(item, "profit_5k_plus"); add(totals, "profit_5k_plus"); }
    let bucket = null;
    if (["trade_closed", "completed", "early_exit"].includes(status) && pnl >= 5000 && pnl < 10000) bucket = "profit_5_10k";
    else if (["trade_closed", "completed", "early_exit"].includes(status) && pnl >= 10000 && pnl < 15000) bucket = "profit_10_15k";
    else if (["trade_closed", "completed", "early_exit"].includes(status) && pnl >= 15000 && pnl < 20000) bucket = "profit_15_20k";
    if (status === "active") { add(item, "active"); add(totals, "active"); }
    else if (status === "stop_loss") { add(item, "stop_loss"); add(totals, "stop_loss"); }
    else if (status === "target_hit_closed") { add(item, "target_hit_closed"); add(totals, "target_hit_closed"); }
    else if (bucket) { add(item, bucket); add(totals, bucket); }
    else if (status === "early_exit") { add(item, "early_exit"); add(totals, "early_exit"); }
    else if (["trade_closed", "completed"].includes(status)) { add(item, "trade_closed"); add(totals, "trade_closed"); }
  }
  return { categories: Object.values(categories), totals };
}

// ---------- Homepage: the newest trades and charts of every market page ----------
const HIGHLIGHT_CHART_STATUSES = new Set(["educational_chart", "market_view"]);
const HIGHLIGHT_TRADE_STATUSES = new Set(["active", "target_hit_closed", "stop_loss", "trade_closed", "completed", "early_exit"]);
const HIGHLIGHT_LIMITS = { nifty: 3, stocks: 8 };
// The writer's own words: the text before the picture, without the disclaimer.
export function highlightText(body, limit = 160) {
  const beforePicture = String(body || "").split(/!\[[^\]]*\]\(/)[0];
  const lines = [];
  for (const line of beforePicture.split(/\r?\n/)) {
    if (/⚠|disclaimer|educational (?:chart|purpose)|విద్యా ప్రయోజనాల|शैक्षिक (?:उद्देश|प्रयोजन)/i.test(line)) break;
    if (/^\s*\|/.test(line)) continue;
    const clean = line.replace(/[*_`>]|^\s*#+\s+/g, "").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s+/g, " ").trim();
    if (clean) lines.push(clean);
  }
  const text = lines.join(". ").replace(/([.!?।:])\. /g, "$1 ");
  return text.length > limit ? text.slice(0, limit).replace(/\s+\S*$/, "") + "…" : text;
}
function highlightLevel(body, label) {
  const match = String(body || "").match(new RegExp("^[\\s*_]*" + label + "[\\s*_]*[:=–-]\\s*(\\d[\\d,.]*(?:\\s*[-–]\\s*\\d[\\d,.]*)?)\\s*$", "im"));
  return match ? match[1].replace(/\s+/g, "").replace(/[.,]$/, "") : null;
}
function highlightTarget(body) {
  const match = String(body || "").match(/targets?(?:\s*price)?\s*[:=–-]\s*(?:₹|rs\.?)?\s*(\d[\d,]*(?:\.\d+)?)/i);
  return match ? Number(match[1].replace(/,/g, "")) || null : null;
}
// "5th January 2027 - Nifty chart" is about 2027-01-05.
function highlightDay(title) {
  const match = String(title || "").match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,-]+(20\d\d)\b/i);
  if (!match) return null;
  const month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(match[2].toLowerCase()) + 1;
  return match[3] + "-" + String(month).padStart(2, "0") + "-" + match[1].padStart(2, "0");
}
const highlightIndianDay = value => {
  const time = Date.parse(String(value || "").trim().replace(" ", "T").replace(/Z?$/, "Z"));
  return Number.isNaN(time) ? null : new Date(time + 330 * 60000).toISOString().slice(0, 10);
};
// posts: every published post of the seven markets. translate: adds title_te, body_te and so on.
// Trades are picked by "running first, then latest update", never by profit or loss.
export async function buildMarketHighlights(posts, translate = async list => list) {
  const byId = new Map(posts.map(post => [Number(post.id), post]));
  const threads = new Map();
  for (const post of posts) {
    let root = post;
    for (let depth = 0; root?.parent_post_id && depth < 1000; depth++) root = byId.get(Number(root.parent_post_id));
    if (!root || root.parent_post_id) continue;
    if (!threads.has(root)) threads.set(root, []);
    threads.get(root).push(post);
  }
  const newestFirst = (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.id) - Number(a.id);
  const all = [...threads].map(([root, members]) => {
    members.sort(newestFirst);
    const status = String(root.trade_status || members.map(post => String(post.trade_status || "")).sort().pop() || "").toLowerCase();
    return { root, members, status, category: root.category, updated: members[0].created_at };
  }).sort((a, b) => newestFirst(a.members[0], b.members[0]));
  const trades = all.filter(thread => !HIGHLIGHT_CHART_STATUSES.has(thread.status));
  const { totals } = countMarketTrades(trades.map(({ root, status, category }) => ({ category, trade_status: status, pnl: root.stock_pnl_amount ?? root.trade_display_value ?? 0 })));

  const markets = {}, shown = new Map();
  const show = post => { if (post) shown.set(Number(post.id), post); };
  for (const category of MARKET_TRADE_CATEGORIES) {
    const own = trades.filter(thread => thread.category === category && HIGHLIGHT_TRADE_STATUSES.has(thread.status));
    const running = own.filter(thread => thread.status === "active");
    const pool = category === "stocks" && running.length ? running : [...running, ...own.filter(thread => thread.status !== "active")];
    const picked = pool.slice(0, HIGHLIGHT_LIMITS[category] || 1);
    const chart = all.find(thread => thread.category === category && HIGHLIGHT_CHART_STATUSES.has(thread.status) && thread.members.some(post => latestTradeScreenshotUrl(post.body)));
    for (const thread of picked) { show(thread.root); show(thread.members[0]); }
    if (chart) show(chart.root);
    markets[category] = { picked, chart, running: running.length };
  }
  const translated = new Map((await translate([...shown.values()])).map(post => [Number(post.id), post]));
  const titles = post => { const own = translated.get(Number(post.id)) || post; return { title: own.title_en || own.title, title_te: own.title_te || "", title_hi: own.title_hi || "" }; };
  const words = (post, key, skip = /^$/) => { const own = translated.get(Number(post.id)) || post, clean = body => highlightText(body).replace(skip, ""); return { [key]: clean(own.body_en || own.body), [key + "_te"]: clean(own.body_te), [key + "_hi"]: clean(own.body_hi) }; };
  const number = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const output = {};
  for (const [category, { picked, chart, running }] of Object.entries(markets)) {
    output[category] = {
      running,
      trades: picked.map(({ root, members, status, updated }) => {
        const saved = key => root[key] || members.map(post => post[key]).find(Boolean) || null;
        const trade = {
          slug: root.slug, ...titles(root), status, updates: members.length, updated_at: updated,
          opened: saved("trade_started_on") || highlightIndianDay(root.created_at),
          closed: status === "active" ? null : saved("trade_closed_on") || highlightIndianDay(updated),
          // What changed last, without its "Update #14" number. Only the index trades show it.
          ...(status === "active" && members.length > 1 && ["nifty", "sensex", "bank-nifty"].includes(category) ? words(members[0], "note", /^\S+\s*#\s*\d+[\s.:–-]*/) : {})
        };
        if (category === "stocks") Object.assign(trade, { entry: number(root.stock_entry_price), change_percent: number(root.stock_change_percent), target: members.map(post => highlightTarget(post.body)).find(Boolean) || null });
        else trade.pnl = number(root.trade_display_value);
        // global-pnl.js reads entry, target and stop loss from the posts, as on the market pages.
        if (["bitcoin", "gold", "silver", "copper", "crude-oil"].includes(category)) trade.posts = members.map(post => ({ id: post.id, slug: post.slug, title: post.title, parent_post_id: post.parent_post_id, trade_status: post.trade_status, trade_display_value: post.trade_display_value, trade_closed_on: post.trade_closed_on, trade_closed_at: post.trade_closed_at, trade_exit_price: post.trade_exit_price, trade_exit_reason: post.trade_exit_reason, created_at: post.created_at, body: String(post.body || "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").slice(0, 1500) }));
        return trade;
      }),
      chart: chart ? {
        slug: chart.root.slug, ...titles(chart.root), ...words(chart.root, "text"), updated_at: chart.updated,
        image: chart.members.map(post => latestTradeScreenshotUrl(post.body)).find(Boolean),
        support: chart.members.map(post => highlightLevel(post.body, "support")).find(Boolean) || null,
        resistance: chart.members.map(post => highlightLevel(post.body, "resistance")).find(Boolean) || null,
        day: highlightDay(chart.root.title)
      } : null
    };
  }
  return { totals, markets: output };
}

// ---------- Global Markets trades: automatic close ----------
// Levels come from the trade's own posts with the same rules as global-pnl.js on the pages
// (tests/check-global-auto-close.mjs compares the two). The newest stop loss wins.
const GLOBAL_TRADE_LABELS = {
  entry: "entry(?:\\s*price)?(?:\\s*/\\s*current\\s*(?:trad(?:ing|ed)\\s*)?price)?",
  current: "current\\s*(?:trad(?:ing|ed)\\s*)?price",
  target: "target(?:\\s*price)?",
  stop: "stop\\s*-?\\s*loss(?:\\s*price)?|sl",
  trailing: "(?:trail(?:ing|ed)?\\s*(?:stop\\s*-?\\s*loss|stop|sl)|tsl)(?:\\s*\\(\\s*(?:sl|tsl)\\s*\\))?(?:\\s*(?:price|alert|level|update[d]?|moved|revised|changed|now|is|hit|to)\\b)*(?:\\s*from\\s*\\$?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s*\\$?\\s*to\\b)?"
};
const GLOBAL_TRADE_PRICE_SOURCES = { bitcoin: "xaus", gold: "xaus", silver: "xaus", "crude-oil": "CL=F", copper: "HG=F" };
const GLOBAL_TRADE_MAX_ENTRY = { silver: 1000, copper: 50 };
// undefined: no such line. null: the line is there but does not give one clear number.
function globalTradeLevel(body, label) {
  for (const line of String(body || "").split(/\r?\n/)) {
    const match = line.replace(/[*_]/g, "").match(new RegExp("^\\s*(?:" + label + ")\\s*(?:[:=–@-]|at\\b)?\\s*(?:USD|US\\$|\\$)?\\s*(\\d[\\d,]*(?:\\.\\d+)?)(.*)$", "i"));
    if (!match) continue;
    const value = Number(match[1].replace(/,/g, ""));
    return value > 0 && !/\d/.test(match[2]) ? value : null;
  }
  return new RegExp("^\\s*(?:" + label + ")(?![a-z]).*\\d", "im").test(String(body || "").replace(/[*_]/g, "")) ? null : undefined;
}
// posts: the published posts of one trade. Returns null when they do not describe a clear trade.
export function readGlobalTradeLevels(posts, category) {
  const newest = [...posts].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.id) - Number(a.id));
  const root = newest.find(post => !post.parent_post_id);
  if (!root) return null;
  const L = GLOBAL_TRADE_LABELS;
  const entry = globalTradeLevel(root.body, L.entry) ?? globalTradeLevel(root.body, L.current);
  if (!entry || entry > (GLOBAL_TRADE_MAX_ENTRY[category] || Infinity)) return null;
  const firstTarget = globalTradeLevel(root.body, L.target), firstStop = globalTradeLevel(root.body, L.stop);
  const sides = [firstTarget && Math.sign(firstTarget - entry), firstStop && Math.sign(entry - firstStop)].filter(Boolean);
  if (!sides.length || sides.some(side => side !== sides[0])) return null;
  const near = value => value === null || (value >= entry / 2 && value <= entry * 2);
  // The newest post that names a level decides. When it is not clear, that level closes nothing.
  const latest = read => { for (const post of newest) { const value = read(post); if (value !== undefined && near(value)) return { value, post }; } return { value: null, post: null }; };
  const target = latest(post => globalTradeLevel(post.body, L.target)).value;
  let trailing = false;
  const stop = latest(post => {
    const moved = globalTradeLevel(post.body, L.trailing);
    const value = moved === undefined ? globalTradeLevel(post.body, L.stop) : moved;
    if (value !== undefined && near(value)) trailing = value !== null && (moved !== undefined || (post !== root && value !== firstStop));
    return value;
  }).value;
  return { entry, side: sides[0], target: target && Math.sign(target - entry) === sides[0] ? target : null, stop, trailing };
}
// One check of one trade. A level closes the trade only when the price was first seen on the
// safe side of it after it was published (a mistyped level closes nothing), and when two price
// updates in a row are past it (one wrong price closes nothing).
export function checkGlobalTrade(watch, trade, quote, now) {
  const key = [trade.target, trade.stop].join("|");
  if (watch?.key !== key) return { watch: { key, since: now, armed: false }, changed: true };
  if (!quote || !(quote.price > 0) || !(quote.asOf >= watch.since) || quote.asOf > now + 120000) return { watch, changed: false };
  if (quote.price > trade.entry * 2 || quote.price < trade.entry / 2) return { watch, changed: false };
  const hit = trade.stop && (quote.price - trade.stop) * trade.side <= 0 ? "stop" : trade.target && (quote.price - trade.target) * trade.side >= 0 ? "target" : null;
  if (!watch.armed) return hit ? { watch, changed: false } : { watch: { ...watch, armed: true }, changed: true };
  if (!hit) return watch.hit ? { watch: { key, since: watch.since, armed: true }, changed: true } : { watch, changed: false };
  if (watch.hit?.kind !== hit) return { watch: { ...watch, hit: { kind: hit, at: quote.asOf, price: quote.price } }, changed: true };
  if (quote.asOf <= watch.hit.at) return { watch, changed: false };
  // The trade ends at its level, unless the market jumped over it (after a weekend, for example).
  const level = hit === "stop" ? trade.stop : trade.target, first = watch.hit.price;
  const price = Math.abs(first - level) > level * 0.005 ? first : level;
  const reason = hit === "target" ? "target" : trade.trailing ? "trailing_stop" : "stop_loss";
  // A trailing stop loss that kept a profit is a closed trade, not a lost one.
  const status = hit === "target" ? "target_hit_closed" : (price - trade.entry) * trade.side >= 0 ? "trade_closed" : "stop_loss";
  return { watch, changed: false, close: { status, reason, price, at: watch.hit.at } };
}
// The same prices as the homepage box, without its slower daily fallbacks.
async function fetchGlobalTradeQuotes(categories) {
  const quotes = {};
  const quote = (category, price, asOf) => { const time = Date.parse(asOf || ""); if (Number(price) > 0 && time > 0) quotes[category] = { price: Number(price), asOf: time }; };
  const tasks = [];
  if ([...categories].some(category => GLOBAL_TRADE_PRICE_SOURCES[category] === "xaus")) tasks.push((async () => {
    const response = await fetch("https://xaus.com/api/v1/spot?currency=AED&unit=gram", {
      headers: { "Accept": "application/json", "User-Agent": "NetiBharatam-Live-Market-Feed/1.0" },
      signal: AbortSignal.timeout(8000), cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (!response.ok) throw new Error("Market price provider returned HTTP " + response.status);
    const data = await response.json(), asOf = data?.price_as_of || data?.data_state?.as_of;
    if (data?.stale || data?.data_state?.status === "stale") return;
    quote("bitcoin", data?.btc_usd, asOf); quote("gold", data?.spot_usd_oz, asOf); quote("silver", data?.silver_usd_oz, asOf);
  })());
  for (const [category, symbol] of Object.entries(GLOBAL_TRADE_PRICE_SOURCES)) if (symbol !== "xaus" && categories.has(category)) tasks.push((async () => {
    const response = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(symbol) + "?range=1d&interval=1d", {
      headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NetiBharatamMarketFeed/3.0)" },
      signal: AbortSignal.timeout(8000), cf: { cacheTtl: 30, cacheEverything: true }
    });
    if (!response.ok) throw new Error(symbol + " HTTP " + response.status);
    const meta = (await response.json())?.chart?.result?.[0]?.meta;
    if (Number(meta?.regularMarketTime) > 0) quote(category, meta.regularMarketPrice, new Date(Number(meta.regularMarketTime) * 1000).toISOString());
  })());
  for (const result of await Promise.allSettled(tasks)) if (result.status === "rejected") console.warn("Global trade price unavailable:", result.reason?.message || result.reason);
  return quotes;
}
export async function closeGlobalTradesAtLevels(env, now = Date.now()) {
  // Index only: one row for each open trade, and nothing else when no trade is open.
  const select = () => env.DB.prepare("SELECT id,category,trade_watch FROM posts WHERE category IN ('bitcoin','gold','silver','copper','crude-oil') AND status='published' AND trade_status='active' AND parent_post_id IS NULL LIMIT 50").all();
  let open;
  try { open = (await select()).results || []; }
  catch (error) { await ensureTradeStatusSchema(env); open = (await select()).results || []; }
  const trades = [];
  for (const row of open) {
    const posts = await env.DB.prepare("WITH RECURSIVE thread(id) AS (SELECT ? UNION SELECT p.id FROM posts p JOIN thread t ON p.parent_post_id=t.id) SELECT p.id,p.parent_post_id,p.body,p.created_at FROM thread t CROSS JOIN posts p ON p.id=t.id WHERE p.status='published'").bind(Number(row.id)).all();
    const trade = readGlobalTradeLevels(posts.results || [], row.category);
    if (trade && (trade.target || trade.stop)) trades.push({ row, trade });
  }
  if (!trades.length) return { open: open.length, closed: 0 };
  const quotes = await fetchGlobalTradeQuotes(new Set(trades.map(item => item.row.category)));
  let closed = 0;
  for (const { row, trade } of trades) {
    let watch = null;
    try { watch = JSON.parse(row.trade_watch || "null"); } catch { /* start again */ }
    const check = checkGlobalTrade(watch, trade, quotes[row.category], now);
    if (check.close) {
      const at = new Date(check.close.at).toISOString().slice(0, 19).replace("T", " ");
      // Saved first, and only while the trade is still open: Admin's own close is never overwritten.
      const saved = await env.DB.prepare("UPDATE posts SET trade_closed_at=?,trade_closed_on=date(?,'+5 hours','+30 minutes'),trade_exit_price=?,trade_exit_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND trade_status='active'").bind(at, at, check.close.price, check.close.reason, Number(row.id)).run();
      if (!Number(saved?.meta?.changes || 0)) continue;
      await setTradeStatusForThread(env, row.id, check.close.status);
      closed++;
    } else if (check.changed) {
      await env.DB.prepare("UPDATE posts SET trade_watch=? WHERE id=? AND trade_status='active'").bind(JSON.stringify(check.watch), Number(row.id)).run();
    }
  }
  return { open: open.length, closed };
}

// Statuses that end a trade. Each one saves the thread's opened and closed dates (IST).
const CLOSED_TRADE_STATUSES_SQL="('target_hit_closed','trade_closed','completed','stop_loss','early_exit')";
async function setTradeStatusForThread(env,postId,status){
  await env.DB.prepare(`
    WITH RECURSIVE ancestors(id,parent_post_id,created_at,trade_status) AS (
      SELECT id,parent_post_id,created_at,trade_status FROM posts WHERE id=?
      UNION
      SELECT p.id,p.parent_post_id,p.created_at,p.trade_status FROM posts p JOIN ancestors a ON p.id=a.parent_post_id
    ),
    root AS (SELECT id,created_at,trade_status FROM ancestors WHERE parent_post_id IS NULL LIMIT 1),
    thread(id) AS (
      SELECT id FROM root
      UNION
      SELECT p.id FROM posts p JOIN thread t ON p.parent_post_id=t.id
    )
    UPDATE posts
    SET trade_status=?,
      trade_started_on=CASE WHEN ?='active' OR ? IN ${CLOSED_TRADE_STATUSES_SQL}
        THEN COALESCE(trade_started_on,(SELECT date(created_at,'+5 hours','+30 minutes') FROM root))
        ELSE trade_started_on END,
      trade_closed_on=CASE
        WHEN ?='active' THEN NULL
        WHEN ? NOT IN ${CLOSED_TRADE_STATUSES_SQL} THEN trade_closed_on
        WHEN (SELECT COALESCE(trade_status,'') FROM root) NOT IN ${CLOSED_TRADE_STATUSES_SQL}
          THEN COALESCE(trade_closed_on,(SELECT trade_closed_on FROM posts WHERE id=(SELECT id FROM root)),date('now','+5 hours','+30 minutes'))
        ELSE COALESCE(trade_closed_on,(SELECT trade_closed_on FROM posts WHERE id=(SELECT id FROM root)),
          -- Closed before closing dates were saved: use its last earlier update, not today.
          (SELECT date(MAX(created_at),'+5 hours','+30 minutes') FROM posts
            WHERE id IN (SELECT id FROM thread) AND parent_post_id IS NOT NULL AND status='published'
              AND created_at<datetime('now','-1 minute'))) END,
      -- The exact time (UTC) is known only when the trade closes now.
      trade_closed_at=CASE
        WHEN ?='active' THEN NULL
        WHEN ? IN ${CLOSED_TRADE_STATUSES_SQL} AND (SELECT COALESCE(trade_status,'') FROM root)='active'
          THEN COALESCE(trade_closed_at,(SELECT trade_closed_at FROM posts WHERE id=(SELECT id FROM root)),datetime('now'))
        ELSE trade_closed_at END,
      -- An automatic exit price belongs to the status saved with it; Admin's correction removes it.
      trade_exit_price=CASE WHEN (SELECT COALESCE(trade_status,'') FROM root) IN ('active',COALESCE(?,'')) AND COALESCE(?,'')<>'active' THEN trade_exit_price END,
      trade_exit_reason=CASE WHEN (SELECT COALESCE(trade_status,'') FROM root) IN ('active',COALESCE(?,'')) AND COALESCE(?,'')<>'active' THEN trade_exit_reason END,
      trade_watch=CASE WHEN ?='active' AND (SELECT COALESCE(trade_status,'') FROM root)='active' THEN trade_watch END
    WHERE id IN (SELECT id FROM thread)
  `).bind(Number(postId),...Array(12).fill(status)).run();
}

// Build common post indexes once per Worker isolate. IF NOT EXISTS makes cold-start races safe.
async function ensurePostIndexes(env) {
  if (!postIndexesPromise) {
    postIndexesPromise = (async () => {
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_category_status_created ON posts(category, status, created_at DESC)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_status_created ON posts(status, created_at DESC)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_parent_status_activity ON posts(parent_post_id, status, updated_at DESC, created_at DESC)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_slug_status ON posts(slug, status)").run();
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_posts_stock_live ON posts(category,status,trade_status,parent_post_id)").run();
    })().catch(error => {
      postIndexesPromise = null;
      throw error;
    });
  }
  await postIndexesPromise;
}


// Memoize schema checks so each runs once per isolate (see once()).
ensurePibNewsSchema = onceSchema("ensurePibNewsSchema", ensurePibNewsSchema);
ensureGlobalNewsSchema = onceSchema("ensureGlobalNewsSchema", ensureGlobalNewsSchema);
ensureUSJobsSchema = onceSchema("ensureUSJobsSchema", ensureUSJobsSchema);
ensureQuizSchema = onceSchema("ensureQuizSchema", ensureQuizSchema);
ensureStoryQueueSchema = onceSchema("ensureStoryQueueSchema", ensureStoryQueueSchema);
ensureAdminCommentAuthorSchema = onceSchema("ensureAdminCommentAuthorSchema", ensureAdminCommentAuthorSchema);
ensureCommentThreadSchema = onceSchema("ensureCommentThreadSchema", ensureCommentThreadSchema);
ensurePostTranslationsSchema = onceSchema("ensurePostTranslationsSchema", ensurePostTranslationsSchema);
ensureTradeStatusSchema = onceSchema("ensureTradeStatusSchema", ensureTradeStatusSchema);

// ============================================================
// ROUTE TABLE: every public and admin endpoint this Worker serves.
// Unknown paths get 404 and wrong methods get 405 here, BEFORE any cache or
// D1 work, so bots probing random URLs cost no database reads.
// tests/check-routes.mjs fails CI if a handler is added without a row here.
// ============================================================
const ROUTES = [
  ["GET", "/announcement"],
  ["GET", "/trade-performance"],
  ["GET", "/market-highlights"],
  ["GET", "/live-feed"],
  ["GET", "/news"],
  ["POST", "/news/sync"],
  ["POST", "/admin/login"],
  ["GET", "/admin/audit-log"],
  ["POST", "/admin/logout"],
  ["GET", "/admin/session"],
  ["GET", "/admin/announcement"],
  ["POST", "/admin/announcement"],
  ["DELETE", "/admin/announcement"],
  ["GET", "/admin/live-feed-settings"],
  ["POST", "/admin/live-feed-settings"],
  ["POST", "/admin/stories/publish-github-batch"],
  ["POST", "/admin/stories/publish-github-now"],
  ["GET", "/admin/story-queue"],
  ["POST", "/admin/story-queue"],
  ["POST", "/admin/story-queue/maintain"],
  ["POST", "/admin/story-queue/publish-next"],
  ["POST", "/admin/automation/test-ai"],
  ["POST", "/admin/automation/test-story"],
  ["GET", "/admin/cron-status"],
  ["GET", "/admin/quiz/draft"],
  ["POST", "/admin/quiz/draft/generate"],
  ["GET", "/admin/quiz"],
  ["POST", "/admin/quiz"],
  ["POST", "/admin/translations/backfill"],
  ["GET", "/admin/posts"],
  ["POST", "/admin/posts"],
  ["POST", "/admin/images"],
  ["DELETE", "/admin/images"],
  ["POST", "/admin/trade-pnl/read"],
  ["POST", "/admin/comments"],
  ["GET", "/admin/comments"],
  ["POST", "/admin/comments/reviewed"],
  ["GET", "/quiz/winners"],
  ["GET", "/quiz/current"],
  ["POST", "/quiz/start"],
  ["POST", "/quiz/submit"],
  ["GET", "/posts"],
  ["POST", "/follow"],
  ["GET", "/follow"],
  ["DELETE", "/follow"],
  ["GET", "/notifications"],
  ["POST", "/translate"],
  ["POST", "/comments/translate"],
  ["GET", "/comments"],
  ["POST", "/comments"],
  ["GET", /^\/posts\/.+$/],
  ["DELETE", /^\/admin\/story-queue\/\d+$/],
  ["POST", /^\/admin\/story-queue\/\d+\/publish$/],
  ["PUT", /^\/admin\/posts\/\d+$/],
  ["POST", /^\/admin\/posts\/\d+\/recalculate-stock-pnl$/],
  ["DELETE", /^\/admin\/posts\/\d+$/],
  ["PATCH", /^\/admin\/comments\/\d+$/],
];
export function matchRoute(method, path) {
  let pathKnown = false;
  const allowed = [];
  for (const [routeMethod, pattern] of ROUTES) {
    const hit = typeof pattern === "string" ? pattern === path : pattern.test(path);
    if (!hit) continue;
    pathKnown = true;
    allowed.push(routeMethod);
    if (routeMethod === method) return { ok: true };
  }
  return { ok: false, pathKnown, allowed: [...new Set(allowed)] };
}

export default {
  async scheduled(controller, env, ctx) {
    const cron = String(controller.cron || "unknown");
    const scheduledAt = Number(controller.scheduledTime) ? new Date(Number(controller.scheduledTime)).toISOString() : new Date().toISOString();
    const triggerMinute = Number(indiaClockParts(new Date(Number(controller.scheduledTime) || Date.now())).minute);
    if (triggerMinute % 15 === 0) ctx.waitUntil(writeCronLog(env, cron, "trigger", "received", JSON.stringify({
      scheduled_at: scheduledAt,
      india_time: new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "medium" }).format(new Date(scheduledAt))
    })));

    // Global News polls every 5 minutes when the Worker Cron runs every minute.
    // Keep PIB and other scheduled publishing/cleanup jobs on their existing 15-minute boundary.
    const everyMinuteCron = cron === "*/1 * * * *" || cron === "* * * * *";
    const legacyQuarterHourCron = cron === "*/15 * * * *";
    const clock = indiaClockParts(new Date(scheduledAt));
    const minute = Number(clock.minute);
    const quarterHourTick = legacyQuarterHourCron || (everyMinuteCron && minute % 15 === 0);
    const fiveMinuteTick = everyMinuteCron && minute % 5 === 0;

    // Legacy translation backfill is maintenance work, not a per-minute task.
    // Published posts are translated synchronously when saved; this slow lane
    // only catches older records and limits D1 reads to one small batch/15 min.
    if (quarterHourTick) {
      ctx.waitUntil(runCronTask(env, cron, "Multilingual post translation backfill", () => backfillPostTranslations(env, 1), { quiet: true }));
    }
    // Open Global Markets trades: close them at the target, stop loss or trailing stop loss.
    if (everyMinuteCron) {
      ctx.waitUntil(runCronTask(env, cron, "Global trades automatic close", () => closeGlobalTradesAtLevels(env), { quiet: true }));
    }
    if (fiveMinuteTick) {
      ctx.waitUntil(runCronTask(env, cron, "Global news sync", () => syncGlobalNews(env)));
      if (isNseMarketWindow(clock)) {
        ctx.waitUntil(runCronTask(env, cron, "Stocks Yahoo Finance live P&L refresh", () => refreshOpenStockTradesFromYahoo(env)));
      }
    }

    // Automatically publish the reviewed weekly quiz at 8:00 PM IST on Sunday.
    // Retry once per minute through 8:10 PM for transient failures; the
    // status-guarded publisher prevents duplicate publication.
    if (everyMinuteCron && clock.weekday === "Sun" &&
        Number(clock.hour) === 20 && minute <= 10) {
      ctx.waitUntil(runCronTask(
        env, cron, "Weekly quiz automatic publish",
        () => publishWeeklyQuizAutomatically(env, new Date(scheduledAt))
      ));
    }

    // Advance the indexed Education duplicate-registry backfill only during
    // the evening maintenance window, Monday through Saturday. Once ready,
    // the helper exits without scanning historical posts or queue rows.
    if (quarterHourTick && clock.weekday !== "Sun" &&
        (Number(clock.hour) === 20 || Number(clock.hour) === 21)) {
      ctx.waitUntil(runCronTask(
        env,
        cron,
        "Education duplicate-registry evening backfill",
        () => ensureEducationDuplicateRegistry(env)
      ));
    }

    if (quarterHourTick) {
      ctx.waitUntil(runCronTask(env, cron, "News archive retention cleanup", () => cleanupOldNews(env)));
      // Run Education retention once daily at 00:15 India time.
      if (Number(clock.hour) === 0 && minute === 15) {
        ctx.waitUntil(runCronTask(env, cron, "Three-month Education retention cleanup", () => cleanupOldEducationPosts(env)));
        ctx.waitUntil(runCronTask(env, cron, "Rate limit table cleanup", () => cleanupRateLimits(env)));
        ctx.waitUntil(runCronTask(env, cron, "Cron and audit log retention", async () => {
          const logs = await env.DB.prepare("DELETE FROM cron_execution_log WHERE julianday(scheduled_at) < julianday('now','-7 days')").run();
          await ensureAuditLogSchema(env);
          const audit = await env.DB.prepare("DELETE FROM admin_audit_log WHERE created_at < datetime('now','-180 days')").run();
          return { cron_logs_deleted: logs.meta?.changes || 0, audit_rows_deleted: audit.meta?.changes || 0 };
        }));
      }
      ctx.waitUntil(runCronTask(env, cron, "US Jobs Data sync", () => syncUSJobsData(env)));
      ctx.waitUntil(runCronTask(env, cron, "PIB news sync", () => syncPibNews(env)));
      const hour = Number(clock.hour);

      // Load the reviewed GitHub quiz bank once at 4 PM IST on Sunday.
      // Admin can retry manually after 4 PM if the bank is added or corrected.
      if (clock.weekday === "Sun" && hour === 16 && minute === 0) {
        ctx.waitUntil(runCronTask(env, cron, "Weekly quiz draft generation", () => generateWeeklyQuiz(env, new Date(scheduledAt))));
      }

    }

    // Maintain all three seven-day Education queues together once daily,
    // after the scheduled publications, Monday through Saturday. This includes
    // Stories as well as Science and Maths; there is no continuous queue polling.
    if (everyMinuteCron && clock.weekday !== "Sun" &&
        Number(clock.hour) === 21 && minute === 55) {
      ctx.waitUntil(runCronTask(
        env,
        cron,
        "Daily seven-day Education queue maintenance",
        () => ensureAllCategoryQueues(env)
      ));
    }

    // One extra refill of the same queues every afternoon: late in the evening
    // the free daily Workers AI allowance is often used up. It runs at 1:02 PM
    // IST because the news jobs already share the 1:00 PM run. It only fills
    // the queues; publishing times are not affected.
    if (everyMinuteCron && Number(clock.hour) === 13 && minute === 2) {
      ctx.waitUntil(runCronTask(
        env,
        cron,
        "Afternoon Education queue refill",
        () => ensureAllCategoryQueues(env)
      ));
    }

    // Publish one item from each Education category after 9 PM IST, Monday
    // through Saturday. The three queues are replenished together at 9:55 PM
    // by the daily maintenance task above; no continuous queue scan is needed.
    const publishDate = indiaDateKey(new Date(scheduledAt));
    const hour = Number(clock.hour);
    const educationPublishSlots = [
      {minute:5,category:"stories"},
      {minute:20,category:"science"},
      {minute:35,category:"maths"}
    ];
    const activePublishSlots = clock.weekday === "Sun" || hour !== 21
      ? []
      : educationPublishSlots.filter(slot =>
          minute >= slot.minute && minute < 60 &&
          (minute - slot.minute) % 15 === 0
        );
    if ((everyMinuteCron || legacyQuarterHourCron) && activePublishSlots.length) {
      for (const activePublishSlot of activePublishSlots) {
        const scheduledCategory = activePublishSlot.category;
        ctx.waitUntil(runCronTask(env,cron,"Daily "+scheduledCategory+" publish",async()=>{
          await env.DB.prepare("CREATE TABLE IF NOT EXISTS category_schedule_guard (category TEXT NOT NULL,publish_date TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,started_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(category,publish_date))").run();
          await env.DB.prepare("INSERT OR IGNORE INTO category_schedule_guard (category,publish_date) VALUES (?,?)").bind(scheduledCategory,publishDate).run();
          const day=await findEducationDayPost(env,scheduledCategory,publishDate);
          if(day.published) return {published:false,already_published:true,post_id:day.published.id,publish_date:publishDate,category:scheduledCategory};
          const state=await env.DB.prepare("SELECT attempts FROM category_schedule_guard WHERE category=? AND publish_date=?").bind(scheduledCategory,publishDate).first();
          const attempts=Number(state?.attempts||0);
          if(attempts>=4) return {published:false,skipped:true,reason:"Four publish attempts have already been used for "+scheduledCategory+" on "+publishDate};
          await env.DB.prepare("UPDATE category_schedule_guard SET attempts=attempts+1,started_at=CURRENT_TIMESTAMP WHERE category=? AND publish_date=?").bind(scheduledCategory,publishDate).run();
          return await publishCategoryQueue(env,scheduledCategory,publishDate);
        }));
      }
    }
  },
  async fetch(request, env) {
    // The Opstra extension posts from Chrome with its own sync key, not from the site origin.
    if (getPath(new URL(request.url)) === "/opstra/pnl") return await handleOpstraPnl(request, env);
    const origin = getOrigin(request);
    if (origin === "") return new Response("Origin not allowed", { status: 403 });
    const allowedOrigin = origin || SITE_ORIGIN;
    const url = new URL(request.url);
    const path = getPath(url);
    const method = request.method;

    if (method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": origin, ...corsHeaders } });
    }
    const route = matchRoute(method, path);
    if (!route.ok) {
      if (!route.pathKnown) return json({ error: "Route not found" }, 404, allowedOrigin);
      const response = json({ error: "Method not allowed" }, 405, allowedOrigin);
      response.headers.set("Allow", route.allowed.join(", "));
      return response;
    }
    // PUBLIC ANNOUNCEMENT: the homepage reads the single active announcement.
    if (path === "/announcement" && method === "GET") {
      try {
        if (!env.DB) return json({ error: "Announcement storage is unavailable" }, 503, allowedOrigin);
        const announcementCacheKey = publicCacheKey(url, "/announcement");
        const cached = await readPublicCache(announcementCacheKey);
        if (cached) return cached;
        await ensureAnnouncementSchema(env);
        const announcement = await env.DB.prepare("SELECT message AS content, active, updated_at FROM site_announcements WHERE id=1 AND active=1").first();
        return await writePublicCache(announcementCacheKey, json({ announcement: announcement || null }, 200, allowedOrigin), 60);
      } catch (error) {
        console.error("Homepage announcement read failed:", error);
        return json({ error: "Announcement is temporarily unavailable" }, 500, allowedOrigin);
      }
    }
    // PUBLIC TRADE PERFORMANCE: aggregate unique Indian- and global-market trade threads once per cached request.
    if (path === "/trade-performance" && method === "GET") {
      try {
        if (!env.DB) return json({ error: "Trade performance storage is unavailable" }, 503, allowedOrigin);
        const performanceCacheKey = publicCacheKey(url, "/trade-performance");
        const cached = await readPublicCache(performanceCacheKey);
        if (cached) return cached;
        await ensureTradeStatusSchema(env);
        const result = await env.DB.prepare(
          "WITH RECURSIVE thread_tree(post_id,root_id) AS (SELECT id,id FROM posts WHERE parent_post_id IS NULL UNION ALL SELECT child.id,thread_tree.root_id FROM posts child JOIN thread_tree ON child.parent_post_id=thread_tree.post_id) SELECT root.id,root.category,COALESCE(NULLIF(root.trade_status,''),MAX(NULLIF(member.trade_status,''))) AS trade_status,COALESCE(root.stock_pnl_amount,root.trade_display_value,0) AS pnl FROM thread_tree JOIN posts root ON root.id=thread_tree.root_id JOIN posts member ON member.id=thread_tree.post_id WHERE root.status='published' AND member.status='published' AND root.category IN ('nifty','stocks','sensex','bank-nifty','bitcoin','gold','silver','copper','crude-oil') GROUP BY root.id HAVING LOWER(COALESCE(NULLIF(root.trade_status,''),MAX(NULLIF(member.trade_status,'')),'')) NOT IN ('market_view','educational_chart')"
        ).all();
        const payload = countMarketTrades(result.results || []);
        return await writePublicCache(performanceCacheKey, json(payload, 200, allowedOrigin), 60);
      } catch (error) {
        console.error("Trade performance read failed:", error);
        return json({ error: "Trade performance is temporarily unavailable" }, 500, allowedOrigin);
      }
    }
    // PUBLIC MARKET HIGHLIGHTS: the homepage's Trading Performance section. One indexed read of
    // the seven market categories and the translations of the posts shown, kept for 10 minutes.
    if (path === "/market-highlights" && method === "GET") {
      try {
        if (!env.DB) return json({ error: "Market highlights storage is unavailable" }, 503, allowedOrigin);
        const highlightsCacheKey = publicCacheKey(url, "/market-highlights", { translation_version: TRANSLATION_ENGINE_VERSION });
        const cached = await readPublicCache(highlightsCacheKey);
        if (cached) return cached;
        await ensurePostIndexes(env);
        await ensureTradeStatusSchema(env);
        const result = await env.DB.prepare("SELECT id,slug,title,body,category,trade_status,trade_started_on,trade_closed_on,trade_closed_at,trade_exit_price,trade_exit_reason,trade_display_value,stock_entry_price,stock_pnl_amount,stock_change_percent,parent_post_id,created_at FROM posts WHERE status='published' AND category IN ('nifty','stocks','sensex','bank-nifty','bitcoin','gold','silver','copper','crude-oil')").all();
        const payload = await buildMarketHighlights(result.results || [], list => attachPostTranslations(env, list));
        return await writePublicCache(highlightsCacheKey, json({ generated_at: new Date().toISOString(), ...payload }, 200, allowedOrigin), 600);
      } catch (error) {
        console.error("Market highlights read failed:", error);
        return json({ error: "Market highlights are temporarily unavailable" }, 500, allowedOrigin);
      }
    }
    // PUBLIC LIVE FEED: one cached spot request supplies gold, FX and Bitcoin rates.
    if (path === "/live-feed" && method === "GET") {
      try {
        const cacheKey = new Request(new URL("/live-feed", url.origin).toString());
        const cache = caches.default;
        const cached = await cache.match(cacheKey);
        if (cached) return new Response(cached.body, { status: cached.status, headers: cached.headers });
        await ensureLiveFeedSchema(env);
        const setting = await env.DB.prepare("SELECT enabled FROM live_feed_settings WHERE id=1").first();
        const payload = Number(setting?.enabled || 0) !== 1
          ? { enabled: false }
          : await fetchLiveMarketPrices();
        const response = json(payload, 200, allowedOrigin);
        response.headers.set("Cache-Control", "public, max-age=60");
        await cache.put(cacheKey, response.clone());
        return response;
      } catch (error) {
        console.error("Live market feed error:", error);
        return json({ error: "Live market data is temporarily unavailable" }, 502, allowedOrigin);
      }
    }
    // PUBLIC NEWS: latest official PIB headlines. Cache the AI-translated
    // response at the edge so visitors do not trigger repeated model calls.
    if (path === "/news" && method === "GET") {
      const newsCacheKey = publicCacheKey(url, "/news", { translation_version: TRANSLATION_ENGINE_VERSION });
      const cachedNews = await readPublicCache(newsCacheKey);
      if (cachedNews) return cachedNews;
      try {
        const response = await getPibNews(allowedOrigin, env);
        return await writePublicCache(newsCacheKey, response, 300);
      } catch (error) {
        console.error("News feed error:", error);
        return json({ error: "Latest official news is temporarily unavailable" }, 502, allowedOrigin);
      }
    }
    if (path === "/news/sync" && method === "POST") {
      const session = await requireAdmin(request, env);
      if (!session) return json({ error: "Admin login required" }, 401, allowedOrigin);
      try { return json(await syncPibNews(env), 200, allowedOrigin); }
      catch (error) { console.error("Manual PIB sync failed:", error); return json({ error: "PIB sync failed" }, 502, allowedOrigin); }
    }
    if (!env.DB || !env.ADMIN_TOKEN) return json({ error: "Worker configuration is incomplete" }, 500, allowedOrigin);

    try {
      // Initial login: the ADMIN_TOKEN is exchanged for a short-lived session.
      // ADMIN LOGIN: exchange the secret for a time-limited session token.
      if (path === "/admin/login" && method === "POST") {
        if (origin !== SITE_ORIGIN) return json({ error: "Login must come from the NetiBharatam website" }, 403, allowedOrigin);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const ipHash = await sha256(ip + env.ADMIN_TOKEN);
        await env.DB.prepare("DELETE FROM admin_login_attempts WHERE attempted_at < datetime('now','-1 day')").run();
        const attempts = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM admin_login_attempts WHERE ip_hash = ? AND attempted_at > datetime('now','-15 minutes')"
        ).bind(ipHash).first();
        if ((attempts?.total || 0) >= 5) return json({ error: "Too many login attempts. Please wait 15 minutes." }, 429, allowedOrigin);

        const data = await readJson(request);
        const supplied = String(data?.secret || "");
        await env.DB.prepare("INSERT INTO admin_login_attempts (ip_hash) VALUES (?)").bind(ipHash).run();
        if (!constantTimeEqual(supplied, env.ADMIN_TOKEN)) return json({ error: "Incorrect admin secret" }, 401, allowedOrigin);

        const random = new Uint8Array(32);
        crypto.getRandomValues(random);
        const token = hex(random);
        const tokenHash = await sha256(token);
        await env.DB.prepare(
          "INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, datetime('now', '+8 hours'))"
        ).bind(tokenHash).run();
        await env.DB.prepare("DELETE FROM admin_login_attempts WHERE ip_hash = ?").bind(ipHash).run();
        return json({ success: true, token, expires_in: SESSION_HOURS * 60 * 60 }, 200, allowedOrigin);
      }

      if (path.startsWith("/admin/") && path !== "/admin/login") {
        const session = await requireAdmin(request, env);
        if (!session) return json({ error: "Session expired. Please log in again." }, 401, allowedOrigin);
        if (method !== "GET") await writeAuditLog(env, request, session, method, path);
        if (path === "/admin/audit-log" && method === "GET") {
          await ensureAuditLogSchema(env);
          const rows = await env.DB.prepare("SELECT id, session_id, method, path, ip_hash, created_at FROM admin_audit_log ORDER BY id DESC LIMIT 200").all();
          return json({ entries: rows.results || [] }, 200, allowedOrigin);
        }

        if (path === "/admin/logout" && method === "POST") {
          await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(session.tokenHash).run();
          return json({ success: true }, 200, allowedOrigin);
        }
        if (path === "/admin/session" && method === "GET") return json({ authenticated: true }, 200, allowedOrigin);
        if (path === "/admin/announcement" && method === "GET") {
          await ensureAnnouncementSchema(env);
          const announcement = await env.DB.prepare("SELECT message AS content, active, updated_at FROM site_announcements WHERE id=1").first();
          return json({ announcement: announcement || null }, 200, allowedOrigin);
        }
        if (path === "/admin/announcement" && method === "POST") {
          const data = await readJson(request);
          const content = String(data?.content || "").trim();
          if (!content) return json({ error: "Enter announcement text before publishing." }, 400, allowedOrigin);
          if (content.length > 1000) return json({ error: "Announcement must be 1,000 characters or fewer." }, 400, allowedOrigin);
          await ensureAnnouncementSchema(env);
          await env.DB.prepare("INSERT INTO site_announcements (id, message, active, updated_at) VALUES (1, ?, 1, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET message=excluded.message, active=1, updated_at=CURRENT_TIMESTAMP").bind(content).run();
          const announcement = await env.DB.prepare("SELECT message AS content, active, updated_at FROM site_announcements WHERE id=1").first();
          return json({ success: true, announcement }, 200, allowedOrigin);
        }
        if (path === "/admin/announcement" && method === "DELETE") {
          await ensureAnnouncementSchema(env);
          await env.DB.prepare("DELETE FROM site_announcements WHERE id=1").run();
          return json({ success: true }, 200, allowedOrigin);
        }
        if (path === "/admin/live-feed-settings" && method === "GET") {
          await ensureLiveFeedSchema(env);
          const setting = await env.DB.prepare("SELECT enabled, updated_at FROM live_feed_settings WHERE id=1").first();
          let market = null, feedError = null;
          try { market = await fetchLiveMarketPrices(); } catch (error) { feedError = error.message || "Market data unavailable"; }
          return json({ enabled: Number(setting?.enabled || 0) === 1, updated_at: setting?.updated_at || null, market, feed_error: feedError }, 200, allowedOrigin);
        }
        if (path === "/admin/live-feed-settings" && method === "POST") {
          const data = await readJson(request);
          if (typeof data?.enabled !== "boolean") return json({ error: "Choose whether the Live Feed should be shown or hidden." }, 400, allowedOrigin);
          await ensureLiveFeedSchema(env);
          await env.DB.prepare("UPDATE live_feed_settings SET enabled=?, updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(data.enabled ? 1 : 0).run();
          const cacheKey = new Request(new URL("/live-feed", url.origin).toString());
          await caches.default.delete(cacheKey);
          return json({ success: true, enabled: data.enabled }, 200, allowedOrigin);
        }

        // ADMIN STORY BACKFILL: import the prepared bilingual GitHub story files into
        // the Stories category only. This never updates or deletes market/news posts.
        if (path === "/admin/stories/publish-github-batch" && method === "POST") {
          const data = await readJson(request);
          const dates = Array.isArray(data?.publish_dates) ? data.publish_dates.map(x => String(x).trim()) : [];
          if (!dates.length || dates.length > 7 || dates.some(x => !/^\d{4}-\d{2}-\d{2}$/.test(x)) || new Set(dates).size !== dates.length) {
            return json({ error: "Provide between 1 and 7 unique story dates in YYYY-MM-DD format." }, 400, allowedOrigin);
          }
          const results = [];
          for (const publishDate of dates) {
            try {
              const result = await publishGithubStory(env, publishDate);
              results.push({ publish_date: publishDate, ...result });
            } catch (error) {
              results.push({ publish_date: publishDate, published: false, error: error.message || "Import failed" });
            }
          }
          const failed = results.filter(x => !x.published && !x.already_published);
          return json({ success: failed.length === 0, results, published_count: results.filter(x => x.published).length, already_published_count: results.filter(x => x.already_published).length, failed_count: failed.length }, failed.length ? 207 : 200, allowedOrigin);
        }

        // ADMIN STORY PUBLISH NOW: publish the latest dated GitHub story file as a fresh post.
        if (path === "/admin/stories/publish-github-now" && method === "POST") {
          try {
            const data = await readJson(request);
            const category = String(data?.category || "stories").trim();
            const publishDate = String(data?.publish_date || "").trim();
            if (!["stories","science","maths"].includes(category)) return json({error:"Choose Stories, Science or Maths."},400,allowedOrigin);
            const result = await publishLatestGithubStoryNow(env,category,publishDate);
            return json({ success:true, ...result }, 200, allowedOrigin);
          } catch (error) {
            console.error("Manual GitHub story publishing failed:", error);
            return json({ error:error.message || "Could not publish GitHub story" }, 502, allowedOrigin);
          }
        }

        // CATEGORY QUEUE: Stories, Science and Maths have independent daily slots.
        if (path === "/admin/story-queue" && method === "GET") {
          await ensureStoryQueueSchema(env);
          const category = String(url.searchParams.get("category") || "").trim();
          if (category && category !== "all" && !["stories","science","maths"].includes(category)) return json({error:"Invalid queue category."},400,allowedOrigin);
          const result = category && category !== "all"
            ? await env.DB.prepare("SELECT id,publish_date,category,theme_day,title_en,title_te,body_en,body_te,status,post_id,created_at,published_at FROM story_queue WHERE category=? AND status='queued' ORDER BY publish_date ASC,id ASC LIMIT 100").bind(category).all()
            : await env.DB.prepare("SELECT id,publish_date,category,theme_day,title_en,title_te,body_en,body_te,status,post_id,created_at,published_at FROM story_queue WHERE status='queued' ORDER BY category ASC,publish_date ASC,id ASC LIMIT 300").all();
          return json({ stories: result.results || [] }, 200, allowedOrigin);
        }
        if (path === "/admin/story-queue" && method === "POST") {
          await ensureStoryQueueSchema(env);
          const data = await readJson(request);
          const category = String(data?.category || "stories").trim();
          const publishDate = String(data?.publish_date || "").trim();
          const titleEn = String(data?.title_en || "").trim();
          const titleTe = String(data?.title_te || "").trim();
          const bodyEn = String(data?.body_en || "").trim();
          const bodyTe = String(data?.body_te || "").trim();
          if (!["stories","science","maths"].includes(category) || !/^\d{4}-\d{2}-\d{2}$/.test(publishDate) || !titleEn || !titleTe || !bodyEn || !bodyTe) {
            return json({ error: "Choose Stories, Science or Maths and provide the date, both titles and both language versions." }, 400, allowedOrigin);
          }
          if (titleEn.length > 200 || titleTe.length > 200 || bodyEn.length > 12000 || bodyTe.length > 16000) {
            return json({ error: "Title or content is too long." }, 400, allowedOrigin);
          }
          const normalizeQueueTitle=value=>String(value||"").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim();
          const [publishedHistory,queueHistory]=await Promise.all([
            env.DB.prepare("SELECT title FROM posts WHERE category IN ('stories','science','maths') AND status='published'").all(),
            env.DB.prepare("SELECT title_en,title_te FROM story_queue").all()
          ]);
          const existingTitleKeys=new Set([
            ...(publishedHistory.results||[]).flatMap(row=>{const bilingual=extractBilingual(row.title);return [bilingual.en,bilingual.te];}),
            ...(queueHistory.results||[]).flatMap(row=>[row.title_en,row.title_te])
          ].map(normalizeQueueTitle).filter(Boolean));
          if(existingTitleKeys.has(normalizeQueueTitle(titleEn))||existingTitleKeys.has(normalizeQueueTitle(titleTe))) {
            return json({error:"A matching title already exists in Stories, Science or Maths history. Please use a genuinely different topic."},409,allowedOrigin);
          }
          const similarTopic=await findSimilarEducationTopic(env,[["title",titleEn],["body",bodyEn]]);
          if(similarTopic) return json({error:"This is the same topic as an earlier item: "+similarTopic.title_en+". Please use a genuinely different topic."},409,allowedOrigin);
          const queuedCount=await env.DB.prepare("SELECT COUNT(*) AS total FROM story_queue WHERE category=? AND status='queued'").bind(category).first();
          if(Number(queuedCount?.total||0)>=7) return json({error:"This category already has 7 queued items. Publish one item before adding another."},409,allowedOrigin);
          await env.DB.prepare("INSERT INTO story_queue (publish_date,category,title_en,title_te,body_en,body_te,theme_day) VALUES (?,?,?,?,?,?,?)")
            .bind(publishDate,category,titleEn,titleTe,bodyEn,bodyTe,category==="stories"&&publishDate>=STORY_THEME_START?storyWeekday(publishDate):null).run();
          return json({ success: true, category }, 201, allowedOrigin);
        }
        if (path === "/admin/story-queue/maintain" && method === "POST") {
          const data=await readJson(request);
          const category=String(data?.category||"").trim();
          if(category!=="all"&&!QUEUE_CATEGORIES.includes(category)) return json({error:"Choose Stories, Science, Maths or All categories."},400,allowedOrigin);
          try {
            const result=category==="all"
              ? await ensureAllCategoryQueues(env)
              : await (async()=>{const queue=await maintainEducationCategoryQueue(env,category,7);return {success:Number(queue.queued||0)>=7&&!queue.backfill_in_progress&&!queue.bank_error,queues:[queue]};})();
            return json({success:result.success!==false,queues:result.queues||[]},200,allowedOrigin);
          } catch(error) {
            console.error("Education queue replenishment failed for "+category+":",error);
            return json({success:false,queues:[{category,error:error.message||"Could not generate this queue item"}]},200,allowedOrigin);
          }
        }
        if (path === "/admin/story-queue/publish-next" && method === "POST") {
          const data = await readJson(request);
          const category = String(data?.category || "stories").trim();
          if (!["stories","science","maths"].includes(category)) return json({error:"Invalid queue category."},400,allowedOrigin);
          try {
            const result = await publishCategoryQueue(env,category,indiaDateKey());
            if (!result.published && !result.already_published) return json({error:result.reason||"Queue publishing failed"},409,allowedOrigin);
            return json({success:true,...result},200,allowedOrigin);
          } catch(error) {
            console.error("Manual category queue publish failed:",error);
            return json({error:error.message||"Queue publishing failed"},502,allowedOrigin);
          }
        }
        const storyDeleteMatch = path.match(/^\/admin\/story-queue\/(\d+)$/);
        if (storyDeleteMatch && method === "DELETE") {
          await ensureStoryQueueSchema(env);
          const queueId=Number(storyDeleteMatch[1]);
          const row=await env.DB.prepare("SELECT id,category,status FROM story_queue WHERE id=?").bind(queueId).first();
          if(!row) return json({error:"Queue item not found."},404,allowedOrigin);
          if(row.status!=="queued") return json({error:"Only queued items can be deleted. Published or publishing items are protected."},409,allowedOrigin);
          const removed=await env.DB.prepare("UPDATE story_queue SET status='deleted' WHERE id=? AND status='queued'").bind(queueId).run();
          if(Number(removed.meta?.changes||0)===0) return json({error:"This item changed status. Refresh the queue and try again."},409,allowedOrigin);
          let replenishment=null,replenishment_error=null;
          try {
            replenishment=await maintainEducationCategoryQueue(env,row.category,7);
          } catch(error) { replenishment_error=error?.message||String(error); }
          return json({success:true,deleted:true,category:row.category,replenishment,replenishment_error},200,allowedOrigin);
        }
        const storyPublishMatch = path.match(/^\/admin\/story-queue\/(\d+)\/publish$/);
        if (storyPublishMatch && method === "POST") {
          const queueRow=await env.DB.prepare("SELECT category FROM story_queue WHERE id=?").bind(Number(storyPublishMatch[1])).first();
          const result = await publishQueuedStory(env, Number(storyPublishMatch[1]), queueRow?.category || "stories", null, { manual: true });
          if (!result.published) return json({ error: result.reason || "Queued topic not found or already published." }, 404, allowedOrigin);
          try {
            result.replenishment=await maintainEducationCategoryQueue(env,queueRow?.category||"stories",7);
          } catch(error) { result.replenishment_error=error?.message||String(error); }
          return json({ success: true, ...result }, 200, allowedOrigin);
        }

        // AI CONNECTION TEST: short connectivity check only; it does not test long story generation.
        if (path === "/admin/automation/test-ai" && method === "POST") {
          if(!env.AI || typeof env.AI.run!=="function") return json({error:"Workers AI binding AI is missing."},503,allowedOrigin);
          try {
            const test=await runAutomationAI(env,'Return ONLY this JSON object: {"ok":true,"message":"Workers AI binding is connected"}',120);
            return json({success:true,ai_model:AI_MODEL,test},200,allowedOrigin);
          } catch(error) {
            console.error("Workers AI binding test failed:",error);
            return json({error:error.message||"Workers AI test failed"},502,allowedOrigin);
          }
        }

        // STORY PREVIEW: generate a bilingual preview without publishing it.
        if (path === "/admin/automation/test-story" && method === "POST") {
          try {
            const data=await readJson(request);
            const publishDate=String(data?.publish_date||indiaDateKey()).trim();
            if(!/^\d{4}-\d{2}-\d{2}$/.test(publishDate)) return json({error:"Invalid story test date."},400,allowedOrigin);
            const story=await generateDailyStory(env,publishDate);
            return json({success:true,published:false,preview_only:true,...story},200,allowedOrigin);
          } catch(error) {
            console.error("Story generation preview failed:",error);
            return json({error:error.message||"Story generation preview failed"},502,allowedOrigin);
          }
        }

        // ADMIN CRON HEALTH: first page shows only the last hour; older logs are paged.
        if (path === "/admin/cron-status" && method === "GET") {
          await env.DB.prepare(`CREATE TABLE IF NOT EXISTS cron_execution_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cron TEXT NOT NULL,
            task TEXT NOT NULL,
            status TEXT NOT NULL,
            scheduled_at TEXT NOT NULL,
            started_at TEXT DEFAULT CURRENT_TIMESTAMP,
            finished_at TEXT,
            details TEXT
          )`).run();
          const requestedPage = Math.max(0, Math.min(10000, Number(url.searchParams.get("older_page") || 0) || 0));
          const pageSize = 50;
          if (requestedPage === 0) {
            const [recent, olderCount] = await Promise.all([
              env.DB.prepare("SELECT id, cron, task, status, scheduled_at, started_at, finished_at, details FROM cron_execution_log WHERE julianday(scheduled_at) >= julianday('now','-1 hour') ORDER BY id DESC LIMIT 200").all(),
              env.DB.prepare("SELECT COUNT(*) AS total FROM cron_execution_log WHERE julianday(scheduled_at) < julianday('now','-1 hour')").first()
            ]);
            return json({ logs: recent.results || [], view: "last_hour", older_total: Number(olderCount?.total || 0), page_size: pageSize }, 200, allowedOrigin);
          }
          const olderCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM cron_execution_log WHERE julianday(scheduled_at) < julianday('now','-1 hour')").first();
          const result = await env.DB.prepare(
            "SELECT id, cron, task, status, scheduled_at, started_at, finished_at, details FROM cron_execution_log WHERE julianday(scheduled_at) < julianday('now','-1 hour') ORDER BY id DESC LIMIT ? OFFSET ?"
          ).bind(pageSize, (requestedPage - 1) * pageSize).all();
          return json({ logs: result.results || [], view: "older", older_page: requestedPage, older_total: Number(olderCount?.total || 0), page_size: pageSize }, 200, allowedOrigin);
        }

        // ADMIN QUIZ DRAFT: keep the preview panel informative from Sunday 4 PM IST.
        if (path === "/admin/quiz/draft" && method === "GET") {
          await ensureQuizSchema(env);
          const clock=indiaClockParts(), minutes=Number(clock.hour)*60+Number(clock.minute), weekStart=quizWeekStart();
          if(clock.weekday!=="Sun" || minutes<960) return json({available:false,draft:null,week_start:weekStart,state:"waiting",message:"The weekly quiz draft becomes available after 4:00 PM IST every Sunday."},200,allowedOrigin);
          const draft=await env.DB.prepare("SELECT week_start,questions_json,created_at FROM weekly_quizzes WHERE week_start=? AND status='draft'").bind(weekStart).first();
          if(!draft) {
            let latest=null;
            try { latest=await env.DB.prepare("SELECT status,details,scheduled_at,finished_at FROM cron_execution_log WHERE task='Weekly quiz draft generation' AND julianday(scheduled_at)>=julianday('now','-1 day') ORDER BY id DESC LIMIT 1").first(); } catch {}
            const failed=latest?.status==="error";
            return json({available:false,draft:null,week_start:weekStart,state:failed?"error":"generating",message:failed?"Automatic quiz generation failed. Check the latest Cron detail, then use Generate / Retry Draft.":"Waiting for the Sunday quiz generation task. Refresh this preview in a few minutes.",last_attempt:latest||null},200,allowedOrigin);
          }
          return json({available:true,state:"ready",draft:{week_start:draft.week_start,created_at:draft.created_at,questions:JSON.parse(draft.questions_json)}},200,allowedOrigin);
        }
        // ADMIN QUIZ DRAFT GENERATION: explicit admin retry; generation never publishes the quiz.
        if (path === "/admin/quiz/draft/generate" && method === "POST") {
          await ensureQuizSchema(env);
          const clock=indiaClockParts(), minutes=Number(clock.hour)*60+Number(clock.minute);
          if(clock.weekday!=="Sun" || minutes<960) return json({error:"Manual quiz generation is available only after 4:00 PM IST on Sunday."},403,allowedOrigin);
          const weekStart=quizWeekStart(), existing=await env.DB.prepare("SELECT status FROM weekly_quizzes WHERE week_start=?").bind(weekStart).first();
          if(existing?.status==="published") return json({error:"This week's quiz is already published."},409,allowedOrigin);
          // Reads the file again even when a draft exists. If that fails, the saved draft stays.
          try {
            const result=await generateWeeklyQuiz(env,new Date(),{reload:true});
            if(result.already_published) return json({error:"This week's quiz is already published."},409,allowedOrigin);
            return json({success:true,...result},200,allowedOrigin);
          }
          catch(error) { console.error("Manual weekly quiz draft generation failed:",error); return json({error:error?.message||"Weekly quiz draft generation failed."},502,allowedOrigin); }
        }

        // ADMIN QUIZ: view the current quiz and its participant results.
        if (path === "/admin/quiz" && method === "GET") {
          await ensureQuizSchema(env);
          const clock=indiaClockParts();
          if(clock.weekday!=="Sun")return json({quiz:null,attempts:[]},200,allowedOrigin);
          const weekStart=quizWeekStart();
          const quiz=await env.DB.prepare("SELECT id,week_start,status,created_at FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(weekStart).first();
          if(!quiz)return json({quiz:null,attempts:[]},200,allowedOrigin);
          const attempts=await env.DB.prepare("SELECT participant_name,started_at,submitted_at,score FROM quiz_attempts WHERE quiz_id=? ORDER BY score DESC,submitted_at ASC").bind(quiz.id).all();
          return json({quiz,attempts:attempts.results||[]},200,allowedOrigin);
        }
        if (path === "/admin/quiz" && method === "POST") {
          await ensureQuizSchema(env);
          const data=await readJson(request), weekStart=String(data?.week_start||"").trim();
          let questions; try{questions=JSON.parse(String(data?.questions_json||""));}catch{return json({error:"Questions JSON is not valid."},400,allowedOrigin);}
          if(!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)||!validQuizQuestions(questions))return json({error:"Enter a Monday week-start date and exactly 25 bilingual questions, each with four bilingual options and an answer index from 0 to 3."},400,allowedOrigin);
          await env.DB.prepare("INSERT INTO weekly_quizzes (week_start,questions_json,status) VALUES (?,?,'published') ON CONFLICT(week_start) DO UPDATE SET questions_json=excluded.questions_json,status='published'").bind(weekStart,JSON.stringify(questions)).run();
          return json({success:true,week_start:weekStart},201,allowedOrigin);
        }
        // ADMIN MULTILINGUAL BACKFILL: translate existing posts in small, explicit batches.
        if (path === "/admin/translations/backfill" && method === "POST") {
          await ensurePostTranslationsSchema(env);
          const data=await readJson(request);
          const afterId=Math.max(0,Number(data?.after_id)||0);
          const limit=Math.min(5,Math.max(1,Number(data?.limit)||3));
          const rows=await env.DB.prepare("SELECT id,title,body,category FROM posts WHERE status='published' AND id>? ORDER BY id ASC LIMIT ?").bind(afterId,limit).all();
          let translated=0,failed=0,lastId=afterId;
          for(const post of rows.results||[]){
            lastId=Number(post.id);
            const result=await translateAndSavePost(env,post);
            if(result.success)translated++;else failed++;
          }
          const remaining=await env.DB.prepare("SELECT COUNT(*) AS total FROM posts WHERE status='published' AND id>?").bind(lastId).first();
          return json({success:true,translated,failed,after_id:lastId,remaining:Number(remaining?.total||0)},200,allowedOrigin);
        }
                // ADMIN POSTS: create, edit, and delete posts and their continuation chains.
        if (path === "/admin/posts" && method === "GET") {await ensurePostIndexes(env);await ensureTradeStatusSchema(env);const result=await env.DB.prepare("SELECT id,slug,title,body,category,status,trade_status,trade_started_on,trade_closed_on,trade_display_value,stock_entry_price,stock_current_price,stock_points,stock_pnl_amount,stock_change_percent,stock_quantity,stock_symbol,parent_post_id,created_at,updated_at FROM posts ORDER BY created_at DESC").all();return json({posts:result.results||[]},200,allowedOrigin);}

        if (path === "/admin/posts" && method === "POST") {
          await ensureTradeStatusSchema(env);
          const data = await readJson(request);
          const title = String(data?.title || "").trim();
          const body = String(data?.body || "").trim();
          const slug = slugify(data?.slug || title);
          const category = String(data?.category || "nifty");
          const status=data?.status==="draft"?"draft":"published";const allowedTradeStatuses=["","active","target_hit_closed","stop_loss","trade_closed","early_exit","completed","educational_chart","market_view"];let tradeStatus=allowedTradeStatuses.includes(String(data?.trade_status||""))?(String(data?.trade_status||"")||null):null;if(!["nifty","stocks","sensex","bank-nifty","bitcoin","gold","silver","copper","crude-oil"].includes(category))tradeStatus=null;
          const parentId = data?.parent_post_id ? getId(data.parent_post_id) : null;
          if (!title || !body || !slug || !validCategory(category)) return json({ error: "Title, body, slug and valid category are required" }, 400, allowedOrigin);
          if (title.length > 200 || body.length > 50000) return json({ error: "Title or body is too long" }, 400, allowedOrigin);
          if (data?.parent_post_id && !parentId) return json({ error: "Invalid follow-up post selection" }, 400, allowedOrigin);
          let finalTradeStatus=tradeStatus;if(parentId){const parent=await env.DB.prepare("SELECT id,trade_status FROM posts WHERE id=?").bind(parentId).first();if(!parent)return json({error:"Parent post not found"},404,allowedOrigin);if(finalTradeStatus===null)finalTradeStatus=parent.trade_status||null;}
          const pnlExtraction=status==="published"?await extractPublishedActiveTradeTotalPnl(env,{status,category,tradeStatus:finalTradeStatus,body,confirmedValue:confirmedTotalPnl(data,category)}):{value:null,status:"not_eligible"};
          const displayCategory=MARKET_TRADE_CATEGORIES.has(category);const rawDisplayValue=data?.trade_display_value;const manualDisplayValue=displayCategory&&category!=="stocks"&&rawDisplayValue!==null&&rawDisplayValue!==undefined&&rawDisplayValue!==""&&Number.isFinite(Number(rawDisplayValue))?Number(rawDisplayValue):null;const displayValue=pnlExtraction.value!==null?pnlExtraction.value:manualDisplayValue;const result=await env.DB.prepare("INSERT INTO posts (slug,title,body,category,status,trade_status,trade_display_value,parent_post_id,created_at) VALUES (?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)").bind(slug,title,body,category,status,finalTradeStatus,displayValue,parentId).run();if(category==="stocks"){const stockSymbol=normalizeNseStockSymbol(data?.stock_symbol);if(stockSymbol){const rootForSymbol=await getStockThreadRoot(env,parentId||result.meta.last_row_id);await env.DB.prepare("UPDATE posts SET stock_symbol=? WHERE id=? AND category='stocks'").bind(stockSymbol,Number(rootForSymbol?.id||result.meta.last_row_id)).run();}}const stockExtraction=status==="published"&&category==="stocks"?await processStockTradePost(env,{postId:result.meta.last_row_id,parentId,body,isFollowup:Boolean(parentId),refreshEntry:!parentId,quantity:data?.stock_quantity,currentPriceOverride:data?.stock_current_price_override,markerImage:data?.stock_price_marker_image}):{status:"not_eligible",performance:null};if(status==="published"&&parentId&&displayValue!==null&&category!=="stocks")await updateThreadThumbnailPnl(env,parentId,displayValue);if(status==="published"&&finalTradeStatus)await setTradeStatusForThread(env,parentId||result.meta.last_row_id,finalTradeStatus);if(status==="published")await recordPublishedEducationPost(env,{id:result.meta.last_row_id,title,body,category,status});const translation=status==="published"?await translateAndSavePost(env,{id:result.meta.last_row_id,title,body,category}):{success:false,error:"Saved as draft; translation will be generated when published"};return json({success:true,id:result.meta.last_row_id,slug,category,status,trade_status:finalTradeStatus,trade_display_value:stockExtraction.performance?.points??displayValue,stock_extraction:stockExtraction.status,stock_performance:stockExtraction.performance,pnl_extraction:pnlExtraction.status,translation},201,allowedOrigin);
        }

        // ADMIN STOCK P&L RECALCULATION: refresh one existing Stocks thread without
        // replaying the normal post-edit/publish pipeline or running translations.
        const stockRecalcMatch = path.match(/^\/admin\/posts\/(\d+)\/recalculate-stock-pnl$/);
        if (stockRecalcMatch && method === "POST") {
          const id = Number(stockRecalcMatch[1]);
          const data = await readJson(request);
          try {
            const result = await processStockTradePost(env, {
              postId: id,
              parentId: null,
              body: "",
              isFollowup: false,
              refreshEntry: true,
              quantity: data?.stock_quantity,
              currentPriceOverride: data?.stock_current_price_override,
              markerImage: data?.stock_price_marker_image
            });
            if (result.status === "captured") {
              return json({ success: true, id, category: "stocks", stock_extraction: result.status, stock_performance: result.performance }, 200, allowedOrigin);
            }
            return json({
              success: false,
              id,
              category: "stocks",
              stock_extraction: result.status,
              stock_error: result.error || null,
              message: result.status === "current_price_unconfirmed"
                ? "The latest published screenshot did not provide two matching, clear current-price readings. Saved P&L was left unchanged."
                : result.status === "entry_price_unconfirmed"
                  ? "The original trade entry price could not be confirmed. Saved P&L was left unchanged."
                  : result.status === "screenshot_missing"
                    ? "No published screenshot was found in this Stocks thread."
                    : "Stocks P&L could not be recalculated. Saved values were left unchanged."
            }, 200, allowedOrigin);
          } catch (error) {
            if (isWorkersAiDailyQuotaError(error)) {
              console.warn("Admin Stocks P&L recalculation paused for thread #" + id + ": Workers AI daily free quota exhausted.");
              return json({
                success: false,
                id,
                category: "stocks",
                stock_extraction: "ai_daily_quota_exhausted",
                stock_error: "Workers AI's daily free allocation has been used up. No P&L values were changed. Please wait until the free allocation resets, then retry."
              }, 503, allowedOrigin);
            }
            console.error("Admin Stocks P&L recalculation failed for thread #" + id + ":", error?.stack || error);
            return json({
              success: false,
              id,
              category: "stocks",
              stock_extraction: "processing_failed",
              stock_error: String(error?.message || error)
            }, 500, allowedOrigin);
          }
        }

        const postMatch = path.match(/^\/admin\/posts\/(\d+)$/);
        if (postMatch) {
          const id = Number(postMatch[1]);
          if (method === "PUT") {
            await ensureTradeStatusSchema(env);
            const data = await readJson(request);
            const title = String(data?.title || "").trim();
            const body = String(data?.body || "").trim();
            const slug = slugify(data?.slug || title);
            const category = String(data?.category || "nifty");
            const status=data?.status==="draft"?"draft":"published";const allowedTradeStatuses=["","active","target_hit_closed","stop_loss","trade_closed","early_exit","completed","educational_chart","market_view"];const rawTradeStatus=allowedTradeStatuses.includes(String(data?.trade_status||""))?(String(data?.trade_status||"")||null):null;const tradeStatus=["nifty","stocks","sensex","bank-nifty","bitcoin","gold","silver","copper","crude-oil"].includes(category)?rawTradeStatus:null;
            const parentId = data?.parent_post_id ? getId(data.parent_post_id) : null;
            if (!title || !body || !slug || !validCategory(category)) return json({ error: "Title, body, slug and valid category are required" }, 400, allowedOrigin);
            if (parentId === id) return json({ error: "A post cannot be its own follow-up" }, 400, allowedOrigin);
            const existingPost=await env.DB.prepare("SELECT status,category,trade_status,body,stock_symbol FROM posts WHERE id=?").bind(id).first();if(!existingPost)return json({error:"Post not found"},404,allowedOrigin);const screenshotChanged=latestTradeScreenshotUrl(body)!==latestTradeScreenshotUrl(existingPost.body);const normalizedTradeStatus=String(tradeStatus||"").toLowerCase();const previousTradeStatus=String(existingPost.trade_status||"").toLowerCase();const tradeBecameActive=normalizedTradeStatus==="active"&&previousTradeStatus!=="active";const indexTradeBecameClosed=["nifty","sensex","bank-nifty"].includes(category)&&normalizedTradeStatus==="trade_closed"&&previousTradeStatus!=="trade_closed";const categoryChanged=String(existingPost.category||"")!==category;const stockBodyChanged=category==="stocks"&&body!==existingPost.body;const isPublishEvent=status==="published"&&(existingPost.status!=="published"||screenshotChanged||tradeBecameActive||indexTradeBecameClosed||categoryChanged||stockBodyChanged);const pnlExtraction=isPublishEvent?await extractPublishedActiveTradeTotalPnl(env,{status,category,tradeStatus,body,confirmedValue:confirmedTotalPnl(data,category)}):{value:null,status:"not_eligible"};const displayCategory=MARKET_TRADE_CATEGORIES.has(category);const rawDisplayValue=data?.trade_display_value;const manualDisplayValue=displayCategory&&category!=="stocks"&&rawDisplayValue!==null&&rawDisplayValue!==undefined&&rawDisplayValue!==""&&Number.isFinite(Number(rawDisplayValue))?Number(rawDisplayValue):null;const displayValue=pnlExtraction.value!==null?pnlExtraction.value:manualDisplayValue;await env.DB.prepare("UPDATE posts SET slug=?,title=?,body=?,category=?,status=?,trade_display_value=CASE WHEN category='stocks' AND ?='stocks' THEN trade_display_value ELSE ? END,parent_post_id=?,created_at=CASE WHEN COALESCE(status,'')!='published' AND ?='published' THEN CURRENT_TIMESTAMP ELSE created_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(slug,title,body,category,status,category,displayValue,parentId,status,id).run();if(category==="stocks"){const rootForSymbol=await getStockThreadRoot(env,parentId||id);const stockSymbol=data?.stock_symbol===undefined?normalizeNseStockSymbol(rootForSymbol?.stock_symbol):normalizeNseStockSymbol(data.stock_symbol);await env.DB.prepare("UPDATE posts SET stock_symbol=? WHERE id=? AND category='stocks'").bind(stockSymbol,Number(rootForSymbol?.id||id)).run();}let stockExtraction={status:"not_eligible",performance:null};if(status==="published"){if(category==="stocks"){try{await recordPublishedEducationPost(env,{id,title,body,category,status});}catch(error){console.error("Stocks post-save education indexing failed:",error);}try{if(tradeStatus||existingPost.trade_status||MARKET_TRADE_CATEGORIES.has(category)||MARKET_TRADE_CATEGORIES.has(existingPost.category))await setTradeStatusForThread(env,id,tradeStatus);}catch(error){console.error("Stocks post-save trade-status update failed:",error);}try{stockExtraction=await processStockTradePost(env,{postId:id,parentId,body,isFollowup:Boolean(parentId),refreshEntry:isPublishEvent,quantity:data?.stock_quantity,currentPriceOverride:data?.stock_current_price_override,markerImage:data?.stock_price_marker_image});}catch(error){console.error("Stocks post-save P&L processing failed:",error);stockExtraction={status:"processing_failed",performance:null};}}else{await recordPublishedEducationPost(env,{id,title,body,category,status});if(tradeStatus||existingPost.trade_status||MARKET_TRADE_CATEGORIES.has(category)||MARKET_TRADE_CATEGORIES.has(existingPost.category))await setTradeStatusForThread(env,id,tradeStatus);if(parentId&&displayValue!==null)await updateThreadThumbnailPnl(env,parentId,displayValue);}}const tradeDates=displayCategory?await env.DB.prepare("SELECT trade_started_on,trade_closed_on FROM posts WHERE id=?").bind(id).first():null;const translation=status==="published"?await translateAndSavePost(env,{id,title,body,category}):{success:false,error:"Saved as draft; translation will be generated when published"};return json({success:true,id,slug,category,status,trade_status:tradeStatus,trade_display_value:stockExtraction.performance?.points??displayValue,stock_extraction:stockExtraction.status,stock_performance:stockExtraction.performance,pnl_extraction:pnlExtraction.status,trade_started_on:tradeDates?.trade_started_on||null,trade_closed_on:tradeDates?.trade_closed_on||null,translation},200,allowedOrigin);
          }
          if (method === "DELETE") {
            const data = await readJson(request);
            const requested = Array.isArray(data?.delete_ids) ? [...new Set(data.delete_ids.map(getId).filter(Boolean))] : [id];
            if (!requested.includes(id)) return json({ error: "The main post must be included in the deletion selection." }, 400, allowedOrigin);
            const tree = await env.DB.prepare(
              "WITH RECURSIVE descendants(id, parent_post_id) AS (SELECT id, parent_post_id FROM posts WHERE parent_post_id = ? UNION SELECT p.id, p.parent_post_id FROM posts p JOIN descendants d ON p.parent_post_id = d.id) SELECT id, parent_post_id FROM descendants"
            ).bind(id).all();
            const descendantRows = tree.results || [];
            const allowed = new Set([id, ...descendantRows.map(row => Number(row.id))]);
            if (requested.some(postId => !allowed.has(postId))) return json({ error: "One or more selected posts are not continuations of this main post. Refresh and try again." }, 400, allowedOrigin);
            const selected = new Set(requested);
            const retainedChildren = descendantRows.filter(row => !selected.has(Number(row.id)) && selected.has(Number(row.parent_post_id)));
            for (const child of retainedChildren) {
              await env.DB.prepare("UPDATE posts SET parent_post_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(child.id).run();
            }
            const placeholders = requested.map(() => "?").join(",");
            const imageRows = await env.DB.prepare(
              "SELECT body FROM posts WHERE id IN (" + placeholders + ")"
            ).bind(...requested).all();
            const imageBodies = (imageRows.results || []).map(row => row.body || "");
            await env.DB.prepare("DELETE FROM comments WHERE post_id IN (" + placeholders + ")").bind(...requested).run();
            await env.DB.prepare("DELETE FROM posts WHERE id IN (" + placeholders + ")").bind(...requested).run();
            const imageCleanup = await deleteUnusedGithubImages(env, imageBodies, requested);
            return json({
              success: true,
              deleted_id: id,
              deleted_ids: requested,
              deleted_images: imageCleanup.deleted,
              retained_or_failed_images: imageCleanup.skipped
            }, 200, allowedOrigin);
          }
        }

        // ADMIN TOTAL P&L READ: reads one uploaded trade screenshot so Admin can
        // show the value in the Total P&L box for checking before publishing.
        // No D1 reads; one Workers AI read (two only for medium confidence).
        if (path === "/admin/trade-pnl/read" && method === "POST") {
          const data = await readJson(request);
          try {
            const imageDataUrl = await fetchTradeScreenshotDataUrl(String(data?.image_url || ""));
            if (!imageDataUrl) return json({ value: null, status: "screenshot_unavailable" }, 200, allowedOrigin);
            const value = await extractTotalPnlFromImage(env, imageDataUrl);
            return json({ value, status: value === null ? "not_confirmed" : "captured" }, 200, allowedOrigin);
          } catch (error) {
            const quota = isWorkersAiDailyQuotaError(error);
            console.warn("[trade-pnl] Admin pre-read failed:", error?.message || error);
            return json({ value: null, status: quota ? "ai_quota_exhausted" : "unavailable" }, 200, allowedOrigin);
          }
        }
        // ADMIN IMAGE UPLOAD: accepts compressed WebP and uploads it to the existing media branch.
        if (path === "/admin/images" && method === "POST") {
          if (!env.GITHUB_TOKEN) return json({ error: "Image storage is not configured yet. Add the GITHUB_TOKEN Worker secret first." }, 503, allowedOrigin);
          const data = await readJson(request);
          const match = String(data?.data_url || "").match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/);
          if (!match) return json({ error: "Only JPG, PNG and WebP images are accepted." }, 400, allowedOrigin);
          const mimeSubtype = match[1];
          const encoded = match[2];
          if (encoded.length > 3600000) return json({ error: "Original image is too large to upload (maximum approximately 2.7 MB). Please use a smaller file." }, 413, allowedOrigin);
          const extension = mimeSubtype === "jpeg" ? "jpg" : mimeSubtype;
          const imageName = crypto.randomUUID() + "." + extension;
          const date = new Date();
          const imagePath = "uploads/" + date.getUTCFullYear() + "/" + String(date.getUTCMonth() + 1).padStart(2, "0") + "/" + imageName;
          const githubResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + imagePath, {
            method: "PUT",
            headers: {
              "Accept": "application/vnd.github+json",
              "Authorization": "Bearer " + env.GITHUB_TOKEN,
              "X-GitHub-Api-Version": "2022-11-28",
              "Content-Type": "application/json",
              "User-Agent": "NetiBharatam-Image-Upload"
            },
            body: JSON.stringify({ message: "Upload compressed Neti Bharatam image", content: encoded, branch: "media" })
          });
          const githubData = await githubResponse.json().catch(() => ({}));
          if (!githubResponse.ok) {
            console.error("GitHub image upload failed:", githubResponse.status, githubData?.message || "");
            return json({ error: githubResponse.status === 401 || githubResponse.status === 403
              ? "GitHub upload permission failed. Check GITHUB_TOKEN and Contents: Read and write permission."
              : "Image upload failed (" + githubResponse.status + "). Please try again." }, 502, allowedOrigin);
          }
          return json({ success: true, url: "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/" + imagePath, path: imagePath }, 201, allowedOrigin);
        }

        // ADMIN IMAGE DELETE: removes a wrongly uploaded image before it is published.
        // Runs only on an Admin click; the file stays if any saved post or draft uses it.
        if (path === "/admin/images" && method === "DELETE") {
          const data = await readJson(request);
          const url = String(data?.url || "");
          if (!/^https:\/\/raw\.githubusercontent\.com\/mad7289\/Neti-Bharatam\/media\/uploads\/\d{4}\/\d{2}\/[a-f0-9-]{36}\.(?:webp|png|jpg)$/.test(url)) {
            return json({ error: "Only images uploaded from this Admin page can be deleted." }, 400, allowedOrigin);
          }
          const cleanup = await deleteUnusedGithubImages(env, [url], []);
          return json({ success: true, deleted: cleanup.deleted === 1 }, 200, allowedOrigin);
        }

        // ADMIN DIRECT COMMENT: publish an admin-authored comment on a selected published post.
        if (path === "/admin/comments" && method === "POST") {
          await ensureAdminCommentAuthorSchema(env);
          const data = await readJson(request);
          const slug = String(data?.post_slug || "").trim();
          const name = String(data?.visitor_name || "Neti Bharatam").trim();
          const comment = String(data?.comment_text || "").trim();
          if (!slug || !name || !comment) return json({ error: "Post, display name and comment are required" }, 400, allowedOrigin);
          if (name.length > 60 || comment.length > 2000) return json({ error: "Display name or comment is too long" }, 400, allowedOrigin);
          const post = await env.DB.prepare("SELECT id FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
          if (!post) return json({ error: "Published post not found" }, 404, allowedOrigin);
          const result = await env.DB.prepare("INSERT INTO comments (post_id, visitor_name, comment_text, status, admin_authored) VALUES (?, ?, ?, 'approved', 1)").bind(post.id, name, comment).run();
          return json({ success: true, id: result.meta.last_row_id, status: "approved" }, 201, allowedOrigin);
        }
        // ADMIN COMMENTS: review visitor comments and add admin replies.
        if (path === "/admin/comments" && method === "GET") {
          await ensureAdminCommentAuthorSchema(env);
          await ensureCommentThreadSchema(env);
          await ensureAutoApprovalTrackingSchema(env);
          const status = url.searchParams.get("status") || "pending";
          const category = String(url.searchParams.get("category") || "").trim();
          const validCategories = ["nifty","sensex","bank-nifty","stocks","bitcoin","gold","silver","copper","crude-oil","stories","science","maths","career-guidance","news"];
          if (!["pending","approved","rejected","auto-approved"].includes(status)) return json({ error: "Invalid comment status" }, 400, allowedOrigin);
          if (category && !validCategories.includes(category)) return json({ error: "Invalid comment page" }, 400, allowedOrigin);
          const pendingCount = await env.DB.prepare("SELECT COUNT(*) AS total FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.status = 'pending' AND p.status = 'published'").first();
          const reviewState = await env.DB.prepare("SELECT last_reviewed_comment_id FROM comment_admin_review_state WHERE id=1").first();
          const lastReviewedId = Number(reviewState?.last_reviewed_comment_id || 0);
          const tracking = await env.DB.prepare("SELECT SUM(CASE WHEN date(c.auto_approved_at, '+4 hours') = date('now', '+4 hours') THEN 1 ELSE 0 END) AS today, SUM(CASE WHEN datetime(c.auto_approved_at) >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS last_7_days, SUM(CASE WHEN datetime(c.auto_approved_at) >= datetime('now', '-30 days') THEN 1 ELSE 0 END) AS last_30_days, SUM(CASE WHEN c.id > ? THEN 1 ELSE 0 END) AS unreviewed, MAX(c.id) AS latest_id FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.auto_approved_at IS NOT NULL AND p.status='published'").bind(lastReviewedId).first();
          const statusCondition = status === "auto-approved" ? "c.auto_approved_at IS NOT NULL" : "c.status = ?";
          const baseQuery = "SELECT c.id, c.visitor_name, c.comment_text, c.admin_reply, c.admin_authored, c.parent_comment_id, parent.comment_text AS parent_comment_text, c.status, c.created_at, c.auto_approved_at, p.title AS post_title, p.slug AS post_slug, p.category AS post_category FROM comments c JOIN posts p ON p.id = c.post_id LEFT JOIN comments parent ON parent.id = c.parent_comment_id WHERE " + statusCondition;
          const query = baseQuery + (category ? " AND p.category = ?" : "") + " ORDER BY COALESCE(c.auto_approved_at, c.created_at) DESC";
          const bindings = [];
          if (status !== "auto-approved") bindings.push(status);
          if (category) bindings.push(category);
          const result = await env.DB.prepare(query).bind(...bindings).all();
          return json({ comments: result.results || [], pending_count: Number(pendingCount?.total || 0), auto_approved_counts: { today: Number(tracking?.today || 0), last_7_days: Number(tracking?.last_7_days || 0), last_30_days: Number(tracking?.last_30_days || 0), unreviewed: Number(tracking?.unreviewed || 0), latest_id: Number(tracking?.latest_id || 0), last_reviewed_comment_id: lastReviewedId } }, 200, allowedOrigin);
        }
        if (path === "/admin/comments/reviewed" && method === "POST") {
          await ensureAutoApprovalTrackingSchema(env);
          const latest = await env.DB.prepare("SELECT MAX(id) AS latest_id FROM comments WHERE auto_approved_at IS NOT NULL").first();
          const reviewedThrough = Number(latest?.latest_id || 0);
          await env.DB.prepare("UPDATE comment_admin_review_state SET last_reviewed_comment_id = MAX(last_reviewed_comment_id, ?), updated_at = CURRENT_TIMESTAMP WHERE id=1").bind(reviewedThrough).run();
          return json({ success: true, reviewed_through_id: reviewedThrough }, 200, allowedOrigin);
        }
        const commentMatch = path.match(/^\/admin\/comments\/(\d+)$/);
        if (commentMatch && method === "PATCH") {
          await ensureAdminCommentAuthorSchema(env);
          await ensureAutoApprovalTrackingSchema(env);
          const data = await readJson(request);
          const id = Number(commentMatch[1]);
          if (typeof data?.comment_text === "string") {
            const comment = data.comment_text.trim();
            if (!comment || comment.length > 2000) return json({ error: "Comment must contain 1 to 2000 characters" }, 400, allowedOrigin);
            const existing = await env.DB.prepare("SELECT admin_authored FROM comments WHERE id = ?").bind(id).first();
            if (!existing) return json({ error: "Comment not found" }, 404, allowedOrigin);
            if (Number(existing.admin_authored) !== 1) return json({ error: "Only comments created directly by the administrator can be edited here" }, 403, allowedOrigin);
            await env.DB.prepare("UPDATE comments SET comment_text = ? WHERE id = ?").bind(comment, id).run();
            return json({ success: true, id, comment_text: comment }, 200, allowedOrigin);
          }
          if (typeof data?.reply === "string") {
            const reply = data.reply.trim();
            if (!reply || reply.length > 2000) return json({ error: "Reply must contain 1 to 2000 characters" }, 400, allowedOrigin);
            const result = await env.DB.prepare("UPDATE comments SET admin_reply = ? WHERE id = ?").bind(reply, id).run();
            if (!result.meta.changes) return json({ error: "Comment not found" }, 404, allowedOrigin);
            return json({ success: true, id, reply }, 200, allowedOrigin);
          }
          const status = data?.status;
          if (!["approved","rejected"].includes(status)) return json({ error: "Status must be approved or rejected" }, 400, allowedOrigin);
          const result = await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
          if (!result.meta.changes) return json({ error: "Comment not found" }, 404, allowedOrigin);
          return json({ success: true, id, status }, 200, allowedOrigin);
        }
        return json({ error: "Admin route not found" }, 404, allowedOrigin);
      }

      // Public endpoints

      // PUBLIC QUIZ WINNERS: reveal after Sunday 10 PM IST.
      // Up to 10 completed attempts: show everyone; above 10: show scores greater than 18.
      if (path === "/quiz/winners" && method === "GET") {
        // The same for every visitor; cache it at the edge for 5 minutes.
        const winnersCacheKey = new Request(new URL("/quiz/winners", url.origin).toString(), { method: "GET" });
        const cachedWinners = await readPublicCache(winnersCacheKey);
        if (cachedWinners) return cachedWinners;
        const winnersResponse = await (async () => {
        await ensureQuizSchema(env);
        const nowParts=indiaClockParts(), minutes=Number(nowParts.hour)*60+Number(nowParts.minute);
        if(nowParts.weekday==="Sun" && minutes<1320) return json({visible:false,week_start:null,total_attempts:0,winners:[]},200,allowedOrigin);
        const weekDate=new Date(Date.UTC(Number(nowParts.year),Number(nowParts.month)-1,Number(nowParts.day)));
        let weekStart=quizWeekStart();
        if(nowParts.weekday!=="Sun" || minutes<1320){weekDate.setUTCDate(weekDate.getUTCDate()-7);weekStart=weekDate.toISOString().slice(0,10);const d=new Date(weekStart+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);weekStart=d.toISOString().slice(0,10);}
        const quiz=await env.DB.prepare("SELECT id FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(weekStart).first();
        if(!quiz)return json({visible:false,week_start:weekStart,total_attempts:0,winners:[]},200,allowedOrigin);
        const count=await env.DB.prepare("SELECT COUNT(*) AS total FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NOT NULL").bind(quiz.id).first();
        const totalAttempts=Number(count?.total||0);
        if(totalAttempts===0)return json({visible:false,week_start:weekStart,total_attempts:0,winners:[]},200,allowedOrigin);
        const result=await env.DB.prepare(
          totalAttempts<=10
            ? "SELECT participant_name AS name,score FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NOT NULL ORDER BY score DESC,submitted_at ASC"
            : "SELECT participant_name AS name,score FROM quiz_attempts WHERE quiz_id=? AND submitted_at IS NOT NULL AND score>18 ORDER BY score DESC,submitted_at ASC"
        ).bind(quiz.id).all();
        return json({visible:true,week_start:weekStart,total_attempts:totalAttempts,winners:result.results||[]},200,allowedOrigin);
        })();
        return await writePublicCache(winnersCacheKey, winnersResponse, 300);
      }

      // PUBLIC QUIZ: availability, name-based attempt start, and score submission.
      if (path === "/quiz/current" && method === "GET") {
        await ensureQuizSchema(env);
        const week_start=quizWeekStart();
        const quiz=await env.DB.prepare("SELECT id FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(week_start).first();
        return json({available:!!quiz,week_start,window_open:quizWindowOpen(),duration_minutes:25},200,allowedOrigin);
      }
      if (path === "/quiz/start" && method === "POST") {
        await ensureQuizSchema(env);
        if(await rateLimited(env,request,"quiz-start",3,3600))return json({error:"Too many quiz attempts from your connection. Please try again later."},429,allowedOrigin);
        if(!quizWindowOpen())return json({error:"The weekly quiz is open only on Sunday from 8:00 PM to 10:00 PM IST."},403,allowedOrigin);
        const week_start=quizWeekStart(), quiz=await env.DB.prepare("SELECT id,questions_json FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(week_start).first();
        if(!quiz)return json({error:"This week's quiz is not published yet."},404,allowedOrigin);
        const data=await readJson(request), name=String(data?.name||"").trim().replace(/\s+/g," "), nameKey=name.toLocaleLowerCase("en");
        const requestedLanguage=String(data?.lang||"en").toLowerCase();
        if(!["en","te","hi"].includes(requestedLanguage))return json({error:"Choose English, Telugu or Hindi."},400,allowedOrigin);
        if(!name||name.length>60)return json({error:"Please enter your name (maximum 60 characters)."},400,allowedOrigin);
        let questions=JSON.parse(quiz.questions_json); if(!validQuizQuestions(questions))return json({error:"Quiz questions are not configured correctly."},500,allowedOrigin);
        try { questions=await ensureQuizHindiTranslations(env,quiz.id,questions); }
        catch(error) {
          console.error("Weekly quiz Hindi translation failed:",String(error?.message||error));
          if(requestedLanguage==="hi")return json({error:"Hindi quiz translation is temporarily unavailable. Please try again shortly."},503,allowedOrigin);
        }
        const prior=await env.DB.prepare("SELECT id FROM quiz_attempts WHERE quiz_id=? AND name_key=?").bind(quiz.id,nameKey).first();
        if(prior)return json({error:"An attempt has already been registered with this name for this week's quiz."},409,allowedOrigin);
        const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const token=hex(bytes),tokenHash=await sha256(token),now=Date.now(),expires=now+1500000;
        const result=await env.DB.prepare("INSERT INTO quiz_attempts (quiz_id,participant_name,name_key,token_hash,started_at,expires_at) VALUES (?,?,?,?,?,?)").bind(quiz.id,name,nameKey,tokenHash,now,expires).run();
        return json({attempt_id:result.meta.last_row_id,token,expires_at:expires,questions:questions.map(({en,te,hi,options})=>({en,te,hi,options:options.map(({en,te,hi})=>({en,te,hi}))}))},201,allowedOrigin);
      }
      if (path === "/quiz/submit" && method === "POST") {
        await ensureQuizSchema(env);
        const data=await readJson(request), id=Number(data?.attempt_id), token=String(data?.token||"");
        if(!Number.isInteger(id)||id<1||!/^([a-f0-9]{64})$/i.test(token))return json({error:"Invalid quiz attempt."},400,allowedOrigin);
        const tokenHash=await sha256(token), attempt=await env.DB.prepare("SELECT a.*,q.questions_json FROM quiz_attempts a JOIN weekly_quizzes q ON q.id=a.quiz_id WHERE a.id=? AND a.token_hash=?").bind(id,tokenHash).first();
        if(!attempt)return json({error:"Quiz attempt not found."},404,allowedOrigin);
        if(attempt.submitted_at)return json({success:true,score:attempt.score,total:25,already_submitted:true},200,allowedOrigin);
        const questions=JSON.parse(attempt.questions_json), answers=Array.isArray(data?.answers)?data.answers.slice(0,25):[];
        // A two-minute grace covers slow networks; later submissions are not scored.
        if(Date.now()>Number(attempt.expires_at)+120000)return json({error:"The 25-minute time limit has passed, so this attempt cannot be scored."},403,allowedOrigin);
        if(Date.now()<Number(attempt.expires_at)&&answers.length!==25)return json({error:"Please answer all 25 questions before submitting."},400,allowedOrigin);
        const score=questions.reduce((n,q,i)=>n+(Number(answers[i])===q.answer?1:0),0);
        await env.DB.prepare("UPDATE quiz_attempts SET submitted_at=?,score=?,answers_json=? WHERE id=? AND submitted_at IS NULL").bind(Date.now(),score,JSON.stringify(answers),id).run();
        return json({success:true,score,total:25},200,allowedOrigin);
      }
// PUBLIC POSTS: category-filtered published posts only.
      if (path === "/posts" && method === "GET") {
        // Every view of a feed (?view=headlines, ?limit=N) shares ONE cache entry,
        // so these options never add D1 reads: they are applied to the cached JSON.
        // The feed is the same in every language (each post carries en/te/hi),
        // so only the category and translation version are part of the key.
        const feedCacheKey = publicCacheKey(url, "/posts", {
          category: url.searchParams.get("category"),
          translation_version: TRANSLATION_ENGINE_VERSION
        });
        const wantsShape = url.searchParams.has("view") || url.searchParams.has("limit");
        const shapeFeed = (list) => {
          let shaped = Array.isArray(list) ? list : [];
          if (url.searchParams.get("view") === "headlines") shaped = shaped.map(({ body, body_te, body_hi, body_en, ...rest }) => rest);
          const limit = Number(url.searchParams.get("limit"));
          if (Number.isInteger(limit) && limit > 0) shaped = shaped.slice(0, Math.min(limit, 200));
          return shaped;
        };
        const shapedResponse = (list, ttl) => {
          const response = json({ posts: shapeFeed(list) }, 200, allowedOrigin);
          response.headers.set("Cache-Control", "public, max-age=" + ttl + ", s-maxage=" + ttl);
          return response;
        };
        const cached = await readPublicCache(feedCacheKey);
        if (cached) {
          if (!wantsShape) return cached;
          const cachedData = await cached.json();
          return shapedResponse(cachedData.posts, url.searchParams.get("category") === "news" ? 300 : 60);
        }
        await ensurePostIndexes(env);
        await ensureTradeStatusSchema(env);
        const category = url.searchParams.get("category");
        // Never fall back to all posts when a category filter is supplied but invalid.
        // This prevents category-specific pages (including the homepage News feed)
        // from accidentally exposing unrelated posts such as Nifty updates.
        if (category && !validCategory(category)) {
          return json({ error: "Invalid post category" }, 400, allowedOrigin);
        }
        const query = category === "news"
          ? "SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, parent_post_id, created_at, updated_at, news_translations FROM posts WHERE status = 'published' AND category = 'news' AND created_at >= datetime('now','-" + NEWS_FEED_DAYS + " days') ORDER BY created_at DESC, id DESC"
          : category === "stocks"
            ? "SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, stock_entry_price, stock_current_price, stock_points, stock_pnl_amount, stock_change_percent, stock_quantity, parent_post_id, created_at, updated_at FROM posts WHERE status = 'published' AND category = ? ORDER BY created_at DESC, id DESC"
            : category
              ? "SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, parent_post_id, created_at, updated_at FROM posts WHERE status = 'published' AND category = ? ORDER BY created_at DESC, id DESC"
              : "SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, parent_post_id, created_at, updated_at FROM posts WHERE status = 'published' ORDER BY created_at DESC, id DESC";
        const result = category && category !== "news"
          // Global Markets trades also need their closing time and price (global-pnl.js).
          ? await env.DB.prepare(Object.hasOwn(GLOBAL_TRADE_PRICE_SOURCES, category) ? query.replace("trade_closed_on,", "trade_closed_on, trade_closed_at, trade_exit_price, trade_exit_reason,") : query).bind(category).all()
          : await env.DB.prepare(query).all();
        let posts = result.results || [];
        if (category === "news") {
          // Keep the public News archive to the latest seven days only.
          // Limit translation concurrency to protect the free Worker runtime.
          const translatedPosts = new Array(posts.length);
          let translationIndex = 0;
          const translationWorkers = Array.from({ length: Math.min(4, posts.length) }, async () => {
            while (translationIndex < posts.length) {
              const index = translationIndex++;
              translatedPosts[index] = await ensureNewsTranslation(env, posts[index], false);
            }
          });
          await Promise.all(translationWorkers);
          posts = translatedPosts;
        }
        posts = await attachPostTranslations(env, posts);
        // Public reads only attach translations already stored by publish/edit or
        // the scheduled backfill. Never invoke Workers AI or translation writes
        // because a visitor selected a language.
        const feedCacheTtl = category === "news" ? 300 : 60;
        const fullFeed = await writePublicCache(feedCacheKey, json({ posts }, 200, allowedOrigin), feedCacheTtl);
        return wantsShape ? shapedResponse(posts, feedCacheTtl) : fullFeed;
      }
      // PUBLIC ARTICLE: one post plus its published continuation posts.
      if (path.startsWith("/posts/") && method === "GET") {
        let slug;
        try { slug = decodeURIComponent(path.slice(7)); }
        catch { return json({ error: "Post not found" }, 404, allowedOrigin); }
        const articleCacheKey = publicCacheKey(url, "/posts/" + encodeURIComponent(slug), { translation_version: TRANSLATION_ENGINE_VERSION });
        const cached = await readPublicCache(articleCacheKey);
        if (cached) return cached;
        await ensureTradeStatusSchema(env);
        if (slug.startsWith("pib-") || slug.startsWith("world-") || slug.startsWith("us-jobs-")) { await ensurePibNewsSchema(env); await ensureGlobalNewsSchema(env); await ensureUSJobsSchema(env); }
        let post = (slug.startsWith("pib-") || slug.startsWith("world-") || slug.startsWith("us-jobs-"))
          ? await env.DB.prepare("SELECT p.id, p.slug, p.title, p.body, p.category, p.parent_post_id, p.created_at, p.updated_at, p.news_translations, r.canonical_url AS pib_source_url, g.source_urls_json AS global_source_urls, u.report_month AS us_jobs_report FROM posts p LEFT JOIN pib_news_registry r ON r.post_id = p.id LEFT JOIN global_news_registry g ON g.post_id = p.id LEFT JOIN us_jobs_news_registry u ON u.post_id = p.id WHERE p.slug = ? AND p.status = 'published' AND p.category = 'news' AND datetime(p.created_at) >= datetime('now','-" + NEWS_ARCHIVE_DAYS + " days')").bind(slug).first()
          : await env.DB.prepare("SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, stock_entry_price, stock_current_price, stock_points, stock_pnl_amount, stock_change_percent, stock_quantity, parent_post_id, created_at, updated_at FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
        if (!post) return json({ error: "Post not found" }, 404, allowedOrigin);
        if (post.category === "news") post = await ensureNewsTranslation(env, post, true);
        if (post.category === "news") post = withNewsSources(post);
        // Attach only persisted translations; page views never trigger AI work.
        const followupQuery=post.category==="stocks"?"SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, stock_entry_price, stock_current_price, stock_points, stock_pnl_amount, stock_change_percent, stock_quantity, created_at, updated_at FROM posts WHERE parent_post_id = ? AND status = 'published' ORDER BY created_at DESC, id DESC":"SELECT id, slug, title, body, category, trade_status, trade_started_on, trade_closed_on, trade_display_value, created_at, updated_at FROM posts WHERE parent_post_id = ? AND status = 'published' ORDER BY created_at DESC, id DESC";const followups = await env.DB.prepare(followupQuery).bind(post.id).all();
        const translatedThread = await attachPostTranslations(env, [post, ...(followups.results || [])]);
        post = translatedThread[0];
        const translatedFollowups = translatedThread.slice(1);
        return await writePublicCache(articleCacheKey, json({ post, followups: translatedFollowups }, 200, allowedOrigin), 60);
      }
      // ============================================================
      // PUBLIC FOLLOWERS AND NOTIFICATIONS
      // Visitor follows are anonymous: a random browser ID is stored locally by the site.
      if (path === "/follow" && method === "POST") {
        const data = await readJson(request);
        const browserId = String(data?.browser_id || "");
        const categories = Array.isArray(data?.categories)
          ? [...new Set(data.categories.filter(validCategory))].slice(0, 20)
          : [];
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        if (!categories.length) return json({ error: "Choose at least one category to follow" }, 400, allowedOrigin);
        await env.DB.prepare(
          "INSERT INTO site_followers (browser_id, categories) VALUES (?, ?) ON CONFLICT(browser_id) DO UPDATE SET categories = excluded.categories, updated_at = CURRENT_TIMESTAMP"
        ).bind(browserId, JSON.stringify(categories)).run();
        return json({ success: true, categories }, 201, allowedOrigin);
      }
      if (path === "/follow" && method === "GET") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        const follower = await env.DB.prepare(
          "SELECT categories FROM site_followers WHERE browser_id = ?"
        ).bind(browserId).first();
        let categories = [];
        try { categories = JSON.parse(follower?.categories || "[]"); } catch {}
        return json({ following: categories.length > 0, categories }, 200, allowedOrigin);
      }
      if (path === "/follow" && method === "DELETE") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        await env.DB.prepare("DELETE FROM site_followers WHERE browser_id = ?").bind(browserId).run();
        return json({ success: true }, 200, allowedOrigin);
      }
      if (path === "/notifications" && method === "GET") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        const since = String(url.searchParams.get("since") || "1970-01-01T00:00:00Z");
        if (since.length > 40 || Number.isNaN(Date.parse(since))) return json({ error: "Invalid notification cursor" }, 400, allowedOrigin);
        // Read the subscriber's saved categories and matching posts in one D1 query.
        // json_each replaces the separate follower lookup + dynamic IN-list query.
        const result = await env.DB.prepare(
          "SELECT p.id, p.slug, p.title, p.category, p.created_at FROM posts p JOIN json_each((SELECT categories FROM site_followers WHERE browser_id = ?)) followed ON followed.value = p.category WHERE p.status = 'published' AND p.category IN ('nifty','stocks','sensex','bank-nifty','stories','science','maths','career-guidance','bitcoin','gold','silver','copper','crude-oil','news') AND p.created_at > ? ORDER BY p.created_at ASC LIMIT 100"
        ).bind(browserId, d1Timestamp(Date.parse(since))).all();
        const notifications = await attachPostTranslations(env,result.results || []);
        return json({ notifications }, 200, allowedOrigin);
      }

      // PUBLIC SITE TRANSLATION: translate short interface text on demand and cache it.
      if (path === "/translate" && method === "POST") {
        const data = await readJson(request);
        const targetLang = String(data?.target_lang || "").toLowerCase();
        const texts = Array.isArray(data?.texts) ? data.texts.map(value=>String(value||"").trim()).filter(Boolean) : [String(data?.text||"").trim()].filter(Boolean);
        if (!["en","te","hi"].includes(targetLang)) return json({ error: "Choose English, Telugu or Hindi." }, 400, allowedOrigin);
        if (!texts.length || texts.length>30 || texts.some(value=>value.length>5000) || texts.reduce((sum,value)=>sum+value.length,0)>30000) return json({ error: "Provide up to 30 text items, with no item over 5,000 characters." }, 400, allowedOrigin);
        await once("site_translation_cache", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS site_translation_cache (source_hash TEXT NOT NULL, target_lang TEXT NOT NULL CHECK(target_lang IN ('en','te','hi')), translated_text TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(source_hash,target_lang))").run());
        const translations = new Array(texts.length);
        const hashes = await Promise.all(texts.map(value => sha256(value)));
        // One batched D1 read for the entire UI-label request (up to 30 strings),
        // instead of one SELECT per label.
        const uniqueHashes = [...new Set(hashes)];
        const cachedRows = uniqueHashes.length
          ? await env.DB.prepare("SELECT source_hash,translated_text FROM site_translation_cache WHERE target_lang=? AND source_hash IN (" + uniqueHashes.map(() => "?").join(",") + ")").bind(targetLang, ...uniqueHashes).all()
          : { results: [] };
        const cached = new Map((cachedRows.results || []).map(row => [row.source_hash, row.translated_text]));
        const missing = [...new Map(hashes.map((hash, index) => [hash, { hash, index, sourceText: texts[index] }])).values()].filter(item => !cached.has(item.hash));
        const aiAllowed = missing.length ? !(await rateLimited(env, request, "site-translate", 60, 3600)) : true;
        let cursor = 0;
        const workers = Array.from({ length: Math.min(3, missing.length) }, async () => {
          while (cursor < missing.length) {
            const item = missing[cursor++];
            if (!aiAllowed) { translations[item.index] = ""; continue; }
            const translatedText = await translateTextToLanguage(item.sourceText, targetLang, "en", env);
            if (!translatedText) { translations[item.index] = ""; continue; }
            await env.DB.prepare("INSERT INTO site_translation_cache (source_hash,target_lang,translated_text,updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(source_hash,target_lang) DO UPDATE SET translated_text=excluded.translated_text,updated_at=CURRENT_TIMESTAMP").bind(item.hash, targetLang, translatedText).run();
            cached.set(item.hash, translatedText);
          }
        });
        await Promise.all(workers);
        hashes.forEach((hash, index) => { translations[index] = cached.get(hash) || translations[index] || ""; });
        return json({ translations }, 200, allowedOrigin);
      }

      // PUBLIC COMMENT TRANSLATION: translate on demand; the original comment is never changed.
      if (path === "/comments/translate" && method === "POST") {
        const data = await readJson(request);
        const sourceText = String(data?.text || "").trim();
        const targetLang = String(data?.target_lang || "").toLowerCase();
        if (!sourceText || sourceText.length > 2000) return json({ error: "Comment text is required and must be 2,000 characters or fewer." }, 400, allowedOrigin);
        if (!["en","te","hi"].includes(targetLang)) return json({ error: "Choose English, Telugu or Hindi." }, 400, allowedOrigin);
        await once("comment_translation_cache", () => env.DB.prepare("CREATE TABLE IF NOT EXISTS comment_translation_cache (source_hash TEXT NOT NULL, target_lang TEXT NOT NULL CHECK(target_lang IN ('en','te','hi')), translated_text TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(source_hash,target_lang))").run());
        const sourceHash = await sha256(TRANSLATION_ENGINE_VERSION+"\n"+sourceText);
        const cached = await env.DB.prepare("SELECT translated_text FROM comment_translation_cache WHERE source_hash=? AND target_lang=?").bind(sourceHash,targetLang).first();
        if (cached?.translated_text) return json({ translated_text: cached.translated_text, cached: true }, 200, allowedOrigin);
        if (await rateLimited(env, request, "comment-translate", 30, 3600)) return json({ error: "Too many translation requests. Please try again later." }, 429, allowedOrigin);
        const translatedText = await translateTextToLanguage(sourceText,targetLang,"auto",env);
        if (!translatedText) return json({ error: "Translation is temporarily unavailable. Please try again." }, 503, allowedOrigin);
        await env.DB.prepare("INSERT INTO comment_translation_cache (source_hash,target_lang,translated_text,updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(source_hash,target_lang) DO UPDATE SET translated_text=excluded.translated_text,updated_at=CURRENT_TIMESTAMP").bind(sourceHash,targetLang,translatedText).run();
        return json({ translated_text: translatedText, cached: false }, 200, allowedOrigin);
      }

      // PUBLIC COMMENTS: visitors can read approved comments and submit new ones for review.
      if (path === "/comments" && method === "GET") {
        const slug = url.searchParams.get("post");
        if (!slug) return json({ error: "Post slug is required" }, 400, allowedOrigin);
        const commentsCacheKey = publicCacheKey(url, "/comments", { post: slug });
        const cached = await readPublicCache(commentsCacheKey);
        if (cached) return cached;
        await ensureCommentIndexes(env);
        await ensureCommentThreadSchema(env);
        const result = await env.DB.prepare(
          "SELECT c.id, c.visitor_name, c.comment_text, c.admin_reply, c.parent_comment_id, c.created_at FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.slug = ? AND p.status = 'published' AND c.status = 'approved' ORDER BY c.created_at ASC"
        ).bind(slug).all();
        return await writePublicCache(commentsCacheKey, json({ comments: result.results || [] }, 200, allowedOrigin), 60);
      }
      if (path === "/comments" && method === "POST") {
        await ensureCommentThreadSchema(env);
        const data = await readJson(request);
        const slug = String(data?.post_slug || "").trim();
        const name = String(data?.visitor_name || "").trim();
        const comment = String(data?.comment_text || "").trim();
        const honeypot = String(data?.website || "").trim();
        if (honeypot) return json({ success: true, message: "Comment submitted for review" }, 201, allowedOrigin);
        if (!slug || !name || !comment) return json({ error: "Post, name and comment are required" }, 400, allowedOrigin);
        if (name.length > 60 || comment.length > 2000) return json({ error: "Name or comment is too long" }, 400, allowedOrigin);
        const post = await env.DB.prepare("SELECT id FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
        if (!post) return json({ error: "Post not found" }, 404, allowedOrigin);
        const parentId = data?.parent_comment_id ? getId(data.parent_comment_id) : null;
        if (data?.parent_comment_id && !parentId) return json({ error: "Invalid reply target" }, 400, allowedOrigin);
        if (parentId) {
          const parent = await env.DB.prepare("SELECT id, post_id, status, admin_reply FROM comments WHERE id = ?").bind(parentId).first();
          if (!parent || Number(parent.post_id) !== Number(post.id) || parent.status !== "approved" || !String(parent.admin_reply || "").trim()) {
            return json({ error: "You can reply only beneath an approved Neti Bharatam response on this post" }, 400, allowedOrigin);
          }
        }
        if (await rateLimited(env, request, "comment-post", 10, 600)) return json({ error: "Too many comments from your connection. Please wait a few minutes and try again." }, 429, allowedOrigin);
        const recent = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM comments WHERE post_id = ? AND visitor_name = ? AND created_at >= datetime('now', '-10 minutes')"
        ).bind(post.id, name).first();
        if (Number(recent?.total || 0) >= 5) return json({ error: "Too many comments from this name on this post. Please wait before trying again." }, 429, allowedOrigin);
        const duplicate = await env.DB.prepare(
          "SELECT id FROM comments WHERE post_id = ? AND visitor_name = ? AND comment_text = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1"
        ).bind(post.id, name, comment).first();
        if (duplicate) return json({ error: "This comment was already submitted. Please wait for review." }, 429, allowedOrigin);
        await ensureAutoApprovalTrackingSchema(env);
        const status = commentNeedsModeration(name, comment) ? "pending" : "approved";
        const result = await env.DB.prepare("INSERT INTO comments (post_id, visitor_name, comment_text, status, parent_comment_id, auto_approved_at) VALUES (?, ?, ?, ?, ?, CASE WHEN ? = 'approved' THEN CURRENT_TIMESTAMP ELSE NULL END)").bind(post.id, name, comment, status, parentId, status).run();
        try {
          await caches.default.delete(publicCacheKey(url, "/comments", { post: slug }));
        } catch {}
        return json({ success: true, status, message: status === "approved" ? "Comment published" : "Comment submitted for moderation", id: result.meta.last_row_id }, 201, allowedOrigin);
      }
      return json({ error: "Route not found" }, 404, allowedOrigin);
    } catch (error) {
      console.error("Worker error:", error);
      return json({ error: errorMessage(error) }, 500, allowedOrigin);
    }
  }
};