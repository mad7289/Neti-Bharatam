import assert from "node:assert/strict";
import { parseTotalPnlEvidence } from "../cloudflare-worker.js";

const accepted = (label, evidence, confidence=0.99) =>
  parseTotalPnlEvidence({ label_text: label, evidence_text: evidence, confidence })?.value ?? null;

// Accept only the exact Total P&L label and the value on that same row.
assert.equal(accepted("Total P&L", "Total P&L: ₹-1.94"), -1.94);
assert.equal(accepted("Total P&L", "Total P&L 12,345.67"), 12345.67);
assert.equal(accepted("Total P&L", "Total P&L: +250"), 250);
assert.equal(accepted("Total P&L", "Total P&L: INR 1,25,000"), 125000);
assert.equal(accepted("Total P&L", "Total P&L: Rs. 500"), 500);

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
assert.equal(accepted("Total P&L", "Total P&L: ₹500", 0.97), null);
assert.equal(accepted("Total P&L", "Total P&L: ₹500.123"), 500.123);

// Tolerate realistic OCR punctuation/spacing while retaining the exact label.
assert.equal(accepted("Total P&L", "Total P&L : INR 1,25,000", 0.94), 125000);
assert.equal(accepted("Total P&L", "Total P&L - Rs 2,500", 0.90), 2500);
assert.equal(accepted("Total P&L", "Total P&L: ₹500", 0.89), null);

console.log("Total P&L evidence tests passed.");
