import assert from "node:assert/strict";
import {
  parseExplicitStockEntryPrice,
  resolveStockEntryPrice,
  parseStockCurrentPriceEvidence,
  calculateStockPerformance,
  extractStockCurrentPriceFromImage,
  normalizeStockQuantity,
  firstTradeScreenshotUrl,
  resolveStockEntryPriceFromRoot,
  extractStockCurrentPriceFromUrl
} from "../cloudflare-worker.js";

// The first post may state the entry price using any of the accepted labels.
assert.equal(parseExplicitStockEntryPrice("Entry price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Current trading price : 895"), 895);
assert.equal(parseExplicitStockEntryPrice("Current traded price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Current price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Godrej Consumer Products Limited\nCurrent trading price : 895\nTarget : 1100/1261"), 895);
assert.equal(parseExplicitStockEntryPrice("Godrej Consumer Products Limited\nCurrent trading price : 895"), 895,
  "edited root post's explicit entry price must be re-read even when an older value is already stored");
assert.equal(parseExplicitStockEntryPrice("Current traded price is Rs. 897.50"), 897.5);
assert.equal(parseExplicitStockEntryPrice("Current price = INR 1,234.25"), 1234.25);
assert.equal(parseExplicitStockEntryPrice("No entry or current price was stated."), null);
assert.equal(parseExplicitStockEntryPrice("Unbooked P&L: ₹5,762"), null);
assert.equal(parseExplicitStockEntryPrice("Target: ₹920"), null);
assert.equal(parseExplicitStockEntryPrice("Current price: unclear"), null);
assert.equal(resolveStockEntryPrice({
  body: "Godrej Consumer Products Limited\nCurrent trading price : 895",
  stock_entry_price: 897
}), 895, "an edited root post's explicit entry price must override a stale saved entry");
assert.equal(resolveStockEntryPrice({
  body: "Godrej Consumer Products Limited\nTarget : 1100/1261",
  stock_entry_price: 897
}), 897, "retain the saved entry when the root post has no explicit entry label");

// Accept only evidence explicitly tied to the right-edge current traded price marker.
assert.equal(parseStockCurrentPriceEvidence({
  label_text: "Current traded price",
  evidence_text: "Current traded price: ₹880.00",
  confidence: 0.99
})?.value, 880);
assert.equal(parseStockCurrentPriceEvidence({
  label_text: "Close",
  evidence_text: "Close: 896.00",
  confidence: 0.99
}), null);
assert.equal(parseStockCurrentPriceEvidence({
  label_text: "Current traded price",
  evidence_text: "BUY: 880.00",
  confidence: 0.99
}), null);
assert.equal(parseStockCurrentPriceEvidence({
  label_text: "Current traded price",
  evidence_text: "Current traded price: 880.00",
  confidence: 0.89
}), null);
assert.equal(parseStockCurrentPriceEvidence({
  label_text: "Current traded price",
  evidence_text: "Current traded price: unclear",
  confidence: 0.99
}), null);

// Confirm the reference case: ₹897 entry, ₹880 current, fixed 50 shares.
assert.deepEqual(calculateStockPerformance(897, 880), {
  entry_price: 897,
  current_price: 880,
  quantity: 50,
  points: -17,
  pnl_amount: -850,
  change_percent: -1.9
});
assert.deepEqual(calculateStockPerformance(880, 897), {
  entry_price: 880,
  current_price: 897,
  quantity: 50,
  points: 17,
  pnl_amount: 850,
  change_percent: 1.93
});
assert.equal(calculateStockPerformance(0, 880), null);
assert.equal(calculateStockPerformance(897, NaN), null);


{
  let calls = 0;
  const env = { AI: { async run(model, input) {
    calls++;
    assert.match(input.messages[0].content, /RIGHT EDGE/);
    assert.match(input.messages[0].content, /OHLC values/);
    return { response: JSON.stringify({
      label_text: "Current traded price",
      evidence_text: "Current traded price: ₹880.00",
      confidence: 0.99,
      rejected: false
    }) };
  } } };
  assert.equal(await extractStockCurrentPriceFromImage(env, "data:image/png;base64,AA=="), 880);
  assert.equal(calls, 2, "price marker must be independently read twice");
}
{
  let calls = 0;
  const env = { AI: { async run() {
    calls++;
    const value = calls === 1 ? 880 : 896;
    return { response: JSON.stringify({
      label_text: "Current traded price",
      evidence_text: "Current traded price: " + value,
      confidence: 0.99,
      rejected: false
    }) };
  } } };
  assert.equal(await extractStockCurrentPriceFromImage(env, "data:image/png;base64,AA=="), null);
  assert.equal(calls, 2, "conflicting readings must be rejected");
}

// Quantity is set per trade; 50 shares by default.
assert.equal(normalizeStockQuantity(""), null);
assert.equal(normalizeStockQuantity("100"), 100);
assert.equal(normalizeStockQuantity(0), null);
assert.equal(normalizeStockQuantity(2.5), null);
assert.equal(calculateStockPerformance(895, 871.2).quantity, 50);
assert.deepEqual(calculateStockPerformance(895, 871.2), {
  entry_price: 895, current_price: 871.2, quantity: 50,
  points: -23.8, pnl_amount: -1190, change_percent: -2.66
});
assert.deepEqual(calculateStockPerformance(895, 871.2, 100), {
  entry_price: 895, current_price: 871.2, quantity: 100,
  points: -23.8, pnl_amount: -2380, change_percent: -2.66
});
assert.equal(calculateStockPerformance(895, 871.2, "bad").quantity, 50);

// Entry price: first screenshot of the thread first, written price as fallback.
{
  const godrejRoot = { body: "Godrej Consumer Products Limited\nCurrent trading price : 895\nTarget : 1100/1261\n\n![image](https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/2026/12/first.webp)\n\n![image](https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/2026/12/second.webp)" };
  assert.equal(firstTradeScreenshotUrl(godrejRoot.body), "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/2026/12/first.webp");
  const seen = [];
  const readOk = async (_env, url) => { seen.push(url); return 895.65; };
  assert.deepEqual(await resolveStockEntryPriceFromRoot({}, godrejRoot, readOk), { value: 895.65, source: "screenshot" });
  assert.deepEqual(seen, ["https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/2026/12/first.webp"]);
  const readFail = async () => null;
  assert.deepEqual(await resolveStockEntryPriceFromRoot({}, godrejRoot, readFail), { value: 895, source: "text" },
    "fall back to the written entry/current price when the screenshot cannot be read");
  assert.deepEqual(await resolveStockEntryPriceFromRoot({}, { body: "Entry price: ₹897" }, readOk), { value: 897, source: "text" });
  assert.equal(await resolveStockEntryPriceFromRoot({}, { body: "Target: 920" }, readFail), null);
}

// The real screenshot reader used for the entry price must exist in the Worker
// (the tests above use a stand-in, so check the real one separately).
assert.equal(typeof extractStockCurrentPriceFromUrl, "function");
assert.equal(await extractStockCurrentPriceFromUrl({}, null), null);
assert.equal(await extractStockCurrentPriceFromUrl({}, "https://example.com/not-allowed.png"), null);
assert.equal((await resolveStockEntryPriceFromRoot({}, { body: "Current trading price : 895" }, extractStockCurrentPriceFromUrl))?.value, 895);

console.log("Stocks-only price, quantity and P&L tests passed.");
