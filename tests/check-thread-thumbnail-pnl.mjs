import assert from "node:assert/strict";
import { updateThreadThumbnailPnl } from "../cloudflare-worker.js";

function mockDb(rows) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              calls.push({ type: "first", sql, args });
              return rows.get(Number(args[0])) || null;
            },
            async run() {
              calls.push({ type: "run", sql, args });
              return { success: true };
            }
          };
        }
      };
    }
  };
}

// A nested follow-up must resolve all the way to the original standalone post.
{
  const DB = mockDb(new Map([
    [30, { id: 30, parent_post_id: 20 }],
    [20, { id: 20, parent_post_id: 10 }],
    [10, { id: 10, parent_post_id: null }]
  ]));
  assert.equal(await updateThreadThumbnailPnl({ DB }, 30, -1250.5), 10);
  const update = DB.calls.find(call => call.type === "run");
  assert.deepEqual(update.args, [-1250.5, 10]);
}

// Zero is a valid confirmed Total P&L and must replace the previous value.
{
  const DB = mockDb(new Map([
    [20, { id: 20, parent_post_id: 10 }],
    [10, { id: 10, parent_post_id: null }]
  ]));
  assert.equal(await updateThreadThumbnailPnl({ DB }, 20, 0), 10);
  assert.deepEqual(DB.calls.find(call => call.type === "run").args, [0, 10]);
}

// Negative values are valid; the latest confirmed value is copied, not added.
{
  const DB = mockDb(new Map([
    [20, { id: 20, parent_post_id: 10 }],
    [10, { id: 10, parent_post_id: null }]
  ]));
  await updateThreadThumbnailPnl({ DB }, 20, -450);
  assert.deepEqual(DB.calls.find(call => call.type === "run").args, [-450, 10]);
}

// Missing/unclear P&L is a no-op. Draft handlers do not call this helper.
{
  const DB = mockDb(new Map());
  assert.equal(await updateThreadThumbnailPnl({ DB }, 20, null), null);
  assert.equal(DB.calls.length, 0);
}

// A broken chain must fail rather than silently updating the wrong post.
{
  const DB = mockDb(new Map([[20, { id: 20, parent_post_id: 999 }]]));
  await assert.rejects(() => updateThreadThumbnailPnl({ DB }, 20, 100), /Post not found/);
}

console.log("Thread thumbnail Total P&L tests passed.");
