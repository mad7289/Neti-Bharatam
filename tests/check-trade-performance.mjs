import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const worker = readFileSync(new URL("../cloudflare-worker.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const admin = readFileSync(new URL("../admin.html", import.meta.url), "utf8");

for (const category of ["nifty", "bank-nifty", "sensex", "stocks", "bitcoin", "gold", "crude-oil"]) {
  assert.ok(worker.includes(category + ":") || worker.includes("\"" + category + "\":"), "API category missing: " + category);
}
assert.match(worker, /category: key, \.\.\.categoryNames\[key\]/);
for (const key of ["profit_5k_plus", "profit_5_10k", "profit_10_15k", "profit_15_20k", "target_hit_closed", "stop_loss", "trade_closed", "active", "early_exit"]) {
  assert.ok(worker.includes(key), "API must return " + key);
}
assert.match(worker, /pnl >= 5000 && pnl < 10000/);
assert.match(worker, /pnl >= 10000 && pnl < 15000/);
assert.match(worker, /pnl >= 15000 && pnl < 20000/);
assert.match(html, /id="tradePerformanceRows"/);
for (const label of ["₹5K–10K", "₹10K–15K", "₹15K–20K", "Target Hit &amp; Trade Closed", "Stop Loss", "Trade Closed"]) {
  assert.ok(html.includes(label), "Dashboard column missing: " + label);
}
assert.match(script, /performance-page-link/);
assert.match(script, /loadTradePerformance\(\);/);
assert.match(css, /\.performance-table-wrap/);
console.log("Trading performance dashboard category links, profit bands, status columns and responsive styles are present.");

assert.match(script, /document\.querySelector\('\.digital-performance'\)/, "Dashboard loading must target the redesigned panel, not the removed legacy grid ID");
assert.ok(css.includes("grid-template-columns: minmax(0, 2.3fr) minmax(340px, 1fr)"), "Desktop trading performance must use the expanded left-side layout");

assert.ok(worker.includes("COALESCE(NULLIF(root.trade_status,''),MAX(NULLIF(member.trade_status,''))) AS trade_status"), "The original trade's status must take precedence over continuation labels.");
assert.ok(worker.includes("GROUP BY root.id HAVING LOWER(COALESCE(NULLIF(root.trade_status,''),MAX(NULLIF(member.trade_status,'')),'')) NOT IN ('market_view','educational_chart')"), "Only the effective thread status should exclude market-view and educational-chart posts.");
console.log("Market view and educational chart threads are excluded from trade performance totals.");

assert.doesNotMatch(html, /₹20K\+/);
assert.match(worker, /status === "target_hit_closed".*target_hit_closed/);
assert.match(script, /cell\(item\.target_hit_closed,'closed-value'\)/);
console.log("Target Hit & Trade Closed replaces the ₹20K+ column and counts that status independently.");

assert.doesNotMatch(html, /TOTAL PUBLISHED TRADES|ACTIVE \/ RUNNING|PROFIT BOOKED ₹5K\+|performance-summary-strip|performanceTotal|performanceActive|performanceProfitTotal/);
assert.doesNotMatch(script, /performanceTotal|performanceActive|performanceProfitTotal|profit_5k_plus/);
assert.match(script, /'target_hit_closed'/);
console.log("Top-level performance summary metrics are removed; table totals remain aligned with the status columns.");

assert.match(worker, /normalizedStatus === "active"[\s\S]*isIndexMarket && normalizedStatus === "trade_closed"/, "Total P&L extraction must run for Active trades and closed Nifty, Sensex and Bank Nifty trades.");
assert.match(worker, /indexTradeBecameClosed[\s\S]*\|\|indexTradeBecameClosed\|\|/, "Changing an already-published index trade to Trade closed must trigger a fresh screenshot scan.");
assert.match(worker, /\["nifty", "sensex", "bank-nifty"\]\.includes\((?:category|String\(category \|\| ""\))\)/, "Trade-closed screenshot scans must remain limited to Nifty, Sensex and Bank Nifty.");
console.log("Trade-closed status changes trigger latest-screenshot Total P&L refresh for Nifty, Sensex and Bank Nifty only.");


assert.match(admin, /Active\/Running or Trade closed market post is published/, "Admin help must explain screenshot scans for both active and closed index trades.");
assert.match(admin, /If there is no screenshot or Total P&L cannot be confirmed, enter the amount here manually/, "Admin must explicitly support manual Total P&L entry when no screenshot is available.");
assert.match(admin, /Manual Total P&L .* was saved to the thread thumbnail/, "Admin must confirm manual thumbnail P&L updates.");
console.log("Admin supports manual thread-thumbnail Total P&L entry when screenshot evidence is unavailable.");
