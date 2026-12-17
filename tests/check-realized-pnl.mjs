import assert from "node:assert/strict";
import { parseRealizedPnlEvidence } from "../cloudflare-worker.js";

const accepted = (label, evidence, confidence=0.99) =>
  parseRealizedPnlEvidence({ label_text: label, evidence_text: evidence, confidence })?.value ?? null;

assert.equal(accepted("Realized P&L", "Realized P&L: ₹-1.94"), -1.94);
assert.equal(accepted("Realised P&L", "Realised P&L 12,345.67"), 12345.67);
assert.equal(accepted("Realized P&L", "Realized P&L: +250"), 250);

// Never substitute another P&L category, even when its value is clear.
assert.equal(accepted("Total P&L", "Total P&L: ₹500"), null);
assert.equal(accepted("Unbooked P&L", "Unbooked P&L: ₹500"), null);
assert.equal(accepted("Unrealized P&L", "Unrealized P&L: ₹500"), null);
assert.equal(accepted("Day P&L", "Day P&L: ₹500"), null);

// A valid label alone is insufficient: evidence must contain its paired value.
assert.equal(accepted("Realized P&L", "Realized P&L"), null);
assert.equal(accepted("Realized P&L", "Total P&L: ₹500"), null);
assert.equal(accepted("Realized P&L", "Realized P&L: unclear"), null);
assert.equal(accepted("Realized P&L", "Realized P&L: ₹500", 0.97), null);
assert.equal(accepted("Profit and Loss", "Profit and Loss: ₹500"), null);

console.log("Realized P&L evidence tests passed.");
