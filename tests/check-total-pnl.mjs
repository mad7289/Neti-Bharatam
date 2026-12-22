import assert from "node:assert/strict";
import { parseTotalPnlEvidence, shouldExtractTotalPnlOnPublish } from "../cloudflare-worker.js";

const accepted = (label, evidence, confidence=0.99) =>
  parseTotalPnlEvidence({ label_text: label, evidence_text: evidence, confidence })?.value ?? null;

// Accept the exact Total P&L label and its associated value in the same visual metric block.
assert.equal(accepted("Total P&L", "Total P&L: ₹-1.94"), -1.94);
assert.equal(accepted("Total P&L", "Total P&L 12,345.67"), 12345.67);
assert.equal(accepted("Total P&L", "Total P&L: +250"), 250);
assert.equal(accepted("Total P&L", "Total P&L: INR 1,25,000"), 125000);
assert.equal(accepted("Total P&L", "Total P&L: Rs. 500"), 500);
// The OCR prompt normalizes vertically stacked metric blocks to this label-value form.
assert.equal(accepted("Total P&L", "Total P&L: +1,183"), 1183);
assert.equal(accepted("Total P&L", "Total P&L: -5,762"), -5762);

// Never substitute a different P&L category or another number on the screen.
assert.equal(accepted("Realized P&L", "Realized P&L: ₹500"), null);
assert.equal(accepted("Realised P&L", "Realised P&L: ₹500"), null);
assert.equal(accepted("Unbooked P&L", "Unbooked P&L: ₹500"), null);
assert.equal(accepted("Unrealized P&L", "Unrealized P&L: ₹500"), null);
assert.equal(accepted("Day P&L", "Day P&L: ₹500"), null);
assert.equal(accepted("Total P&L", "Unrealized Total P&L: ₹500"), null);
assert.equal(accepted("Total P&L", "Realized P&L: ₹500"), null);
assert.equal(accepted("Total P&L", "Total P&L: unclear"), null);
assert.equal(accepted("Total P&L", "Total P&L"), null);
assert.equal(accepted("Profit and Loss", "Profit and Loss: ₹500"), null);
assert.equal(accepted("Total P&L", "Total P&L: ₹500", 0.97), 500);
assert.equal(accepted("Total P&L", "Total P&L: ₹500.123"), 500.123);

// Tolerate realistic OCR punctuation/spacing while retaining the exact label.
assert.equal(accepted("Total P&L", "Total P&L : INR 1,25,000", 0.94), 125000);
assert.equal(accepted("Total P&L", "Total P&L - Rs 2,500", 0.90), 2500);
assert.equal(accepted("Total P&L", "Total P&L: ₹500", 0.89), null);


const screenshot = "![trade](https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/uploads/2026/12/trade.webp)";
for (const category of ["nifty", "sensex", "bank-nifty", "bitcoin", "gold", "crude-oil"]) {
  assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category, tradeStatus:"active", body:screenshot}), true, category);
}
for (const tradeStatus of ["", "stop_loss", "target_hit_closed", "completed"]) {
  assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category:"nifty", tradeStatus, body:screenshot}), false, tradeStatus);
}
for (const category of ["nifty", "sensex", "bank-nifty"]) {
  assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category, tradeStatus:"trade_closed", body:screenshot}), true, category + " Trade closed");
}
for (const category of ["bitcoin", "gold", "crude-oil"]) {
  assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category, tradeStatus:"trade_closed", body:screenshot}), false, category + " must not gain closed-status scans");
}
assert.equal(shouldExtractTotalPnlOnPublish({status:"draft", category:"nifty", tradeStatus:"active", body:screenshot}), false);
assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category:"stocks", tradeStatus:"active", body:screenshot}), false, "Stocks retains its existing points-from-entry display");
assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category:"news", tradeStatus:"active", body:screenshot}), false);
assert.equal(shouldExtractTotalPnlOnPublish({status:"published", category:"bitcoin", tradeStatus:"active", body:"No screenshot"}), false);


// High-confidence screenshots need only one AI pass; medium-confidence evidence
// is independently checked by the extraction path. The parser preserves score.
assert.equal(parseTotalPnlEvidence({
  label_text: "Total P&L", evidence_text: "Total P&L: ₹14,654", confidence: 0.96
}).confidence, 0.96);

console.log("Total P&L evidence and publish eligibility tests passed.");
