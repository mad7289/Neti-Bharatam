import assert from "node:assert/strict";
import {
  parseExplicitStockEntryPrice,
  resolveStockEntryPrice,
  parseStockCurrentPriceEvidence,
  calculateStockPerformance,
  extractStockCurrentPriceFromImage
} from "../cloudflare-worker.js";

// The first post may state the entry price using any of the accepted labels.
assert.equal(parseExplicitStockEntryPrice("Entry price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Current trading price : 895"), 895);
assert.equal(parseExplicitStockEntryPrice("Current traded price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Current price: ₹897"), 897);
assert.equal(parseExplicitStockEntryPrice("Godrej Consumer Products Limited\nCurrent trading price : 895\nTarget : 1100/1261"), 895);
assert.equal(parseExplicitStockEntryPrice("Godrej Consumer Products Limited\\nCurrent trading price : 895"), 895,
  "edited root post's explicit entry price must be re-read even when an older value is already stored");
assert.equal(parseExplicitStockEntryPrice("Current traded price is Rs. 897.50"), 897.5);
assert.equal(parseExplicitStockEntryPrice("Current price = INR 1,234.25"), 1234.25);
assert.equal(parseExplicitStockEntryPrice("No entry or current price was stated."), null);
assert.equal(parseExplicitStockEntryPrice("Unbooked P&L: ₹5,762"), null);
assert.equal(parseExplicitStockEntryPrice("Target: ₹920"), null);
assert.equal(parseExplicitStockEntryPrice("Current price: unclear"), null);
assert.equal(resolveStockEntryPrice({
  body: "Godrej Consumer Products Limited\\nCurrent trading price : 895",
  stock_entry_price: 897
}), 895, "an edited root post's explicit entry price must override a stale saved entry");
assert.equal(resolveStockEntryPrice({
  body: "Godrej Consumer Products Limited\\nTarget : 1100/1261",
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

console.log("Stocks-only 50-share price and P&L tests passed.");
