// Stocks current-price sources: typed price in Admin, and the marker crop that
// Admin cuts from the chart. Kept separate from check-stocks-pnl.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizeStockPriceOverride,
  resolveStockEntryPriceFromThreadBodies,
  parseStockMarkerReading,
  isStockMarkerImage,
  readStockPriceFromMarkerImage
} from "../cloudflare-worker.js";

// Admin can type the current price when a screenshot can't be read.
assert.equal(normalizeStockPriceOverride(""), null);
assert.equal(normalizeStockPriceOverride(null), null);
assert.equal(normalizeStockPriceOverride("871.20"), 871.2);
assert.equal(normalizeStockPriceOverride("₹1,036.90"), 1036.9);
assert.equal(normalizeStockPriceOverride("-5"), null);
assert.equal(normalizeStockPriceOverride("abc"), null);
assert.match(readFileSync(new URL("../cloudflare-worker.js", import.meta.url), "utf8"), /const typedOrMarkerPrice = manualCurrentPrice \?\? markerPrice;/, "a typed current price must win over the marker and screenshot reads");

// Admin sends a crop of the green/red current-price marker; reading it is
// independent of crosshair or line labels elsewhere on the chart.
assert.equal(parseStockMarkerReading({ price: "871.20", confidence: 0.98, rejected: false }), 871.2);
assert.equal(parseStockMarkerReading({ price: "1,036.90", confidence: 0.98 }), 1036.9);
assert.equal(parseStockMarkerReading({ price: "01:46:42", confidence: 0.98 }), null, "the countdown timer is never a price");
assert.equal(parseStockMarkerReading({ price: "871.20", confidence: 0.5 }), null);
assert.equal(parseStockMarkerReading({ price: "871.20", confidence: 0.99, rejected: true }), null);
assert.equal(isStockMarkerImage("data:image/png;base64,AAAA"), true);
assert.equal(isStockMarkerImage("data:image/jpeg;base64,AAAA"), false);
assert.equal(isStockMarkerImage("https://example.com/x.png"), false);
{
  let calls = 0;
  const env = { AI: { async run(_model, input) {
    calls++;
    assert.match(input.messages[0].content, /top line/);
    return { response: JSON.stringify({ price: "871.20", confidence: 0.97, rejected: false }) };
  } } };
  assert.equal(await readStockPriceFromMarkerImage(env, "data:image/png;base64,AAAA"), 871.2);
  assert.equal(calls, 2, "the marker crop is read twice independently");
}
{
  let calls = 0;
  const env = { AI: { async run() { calls++; return { response: JSON.stringify({ price: calls === 1 ? "871.20" : "877.20", confidence: 0.97 }) }; } } };
  assert.equal(await readStockPriceFromMarkerImage(env, "data:image/png;base64,AAAA"), null, "disagreeing reads are rejected");
}
assert.equal(await readStockPriceFromMarkerImage({ AI: { async run() { throw new Error("should not run"); } } }, "not-an-image"), null);

console.log("Stocks typed-price and marker-crop tests passed.");


// Entry price recovery for Stocks threads: root explicit price wins; otherwise
// use the newest eligible published follow-up body (caller supplies newest first).
assert.equal(resolveStockEntryPriceFromThreadBodies({ body: "Entry price: 895", stock_entry_price: 900 }, ["Current trading price: 910"]), 895, "root entry price wins");
assert.equal(resolveStockEntryPriceFromThreadBodies({ body: "Educational chart; targets 1100/1261" }, [
  "Update #03\\nCurrent trading price: ₹895.65",
  "Update #02\\nEntry price: 880"
]), 895.65, "newest labelled follow-up entry price is recovered");
assert.equal(resolveStockEntryPriceFromThreadBodies({ body: "Educational chart" }, [
  "Update #03\\nTarget: 1100",
  "Update #02\\nUnrealized P&L: 500"
]), null, "target and P&L labels are not treated as entry prices");
assert.equal(resolveStockEntryPriceFromThreadBodies({ body: "Educational chart" }, [
  "Update #03\\nPrice: 895"
]), null, "unlabelled prices are not treated as entry prices");
