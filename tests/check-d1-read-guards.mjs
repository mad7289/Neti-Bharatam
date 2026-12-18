// Guard the intended D1-read reductions against accidental regression.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const worker = readFileSync(new URL("../cloudflare-worker.js", import.meta.url), "utf8");
const admin = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
const follow = readFileSync(new URL("../follow.js", import.meta.url), "utf8");

// Translation backfill is maintenance-only: once per quarter-hour, one post per run.
// Normal published-post creation/update still performs its translation in the request path.
assert.match(worker, /if \(quarterHourTick\)\s*\{\s*ctx\.waitUntil\(runCronTask\(env, cron, "Multilingual post translation backfill", \(\) => backfillPostTranslations\(env, 1\)/);
assert.doesNotMatch(worker, /if \(everyMinuteCron\)\s*\{\s*ctx\.waitUntil\(runCronTask\(env, cron, "Multilingual post translation backfill"/);

// Admin background refreshes pause while the tab is hidden and poll less often.
assert.match(admin, /commentPollTimer=setInterval\(\(\)=>\{if\(sessionToken&&document\.visibilityState==="visible"\)loadComments\(\{background:true\}\);\},120000\)/);
assert.match(admin, /quizDraftPollTimer=setInterval\(\(\)=>\{if\(sessionToken&&document\.visibilityState==="visible"\)loadPreparedQuizDraft\(\);\},900000\)/);

// Visitor notification polling remains immediate/on-open, but the periodic interval is five minutes.
assert.match(follow, /if \(!hasFollowCategories \|\| checkingNotifications\) return;/);
assert.match(follow, /loadFollow\(\)\.then\(\(\) => \{ if \(hasFollowCategories\) checkNotifications\(\); \}\)/);
assert.match(follow, /if \(!panel\.hidden\) \{ await loadFollow\(\); if \(hasFollowCategories\) await checkNotifications\(\); \}/);
assert.match(follow, /window\.setInterval\(\(\) => \{ if \(!document\.hidden\) checkNotifications\(\); \}, 300000\)/);

console.log("D1 read guards verified: translation backfill 15m/1 post, active-trade P&L scan 15m/1 thread, admin polls visibility-aware, visitor notification poll 5m.");

// Active trade Total P&L scanning is deliberately bounded: one indexed root/thread
// per quarter-hour tick, one candidate SELECT, and no per-candidate D1 read loop.
const scannerStart = worker.indexOf("export async function scanNextActiveTradeTotalPnl");
const scannerEnd = worker.indexOf("// Common Workers AI caller", scannerStart);
assert.ok(scannerStart >= 0 && scannerEnd > scannerStart, "active trade scanner must exist");
const scanner = worker.slice(scannerStart, scannerEnd);
assert.ok(scanner.includes("trade_status='active'"));
assert.ok(scanner.includes("category IN ('nifty','bank-nifty','sensex','stocks')"));
assert.ok(scanner.includes("ORDER BY id ASC LIMIT 1"));
assert.ok(scanner.includes("latest_screenshot AS"));
assert.ok(scanner.includes(".first()"));
assert.ok(!scanner.includes(".all()"), "scanner must not load an unbounded D1 result set");
assert.ok(!scanner.includes("for (") && !scanner.includes("for("), "scanner must not perform per-candidate D1 reads in a loop");
assert.ok(scanner.includes("screenshot_unchanged"));
assert.ok(scanner.includes("error_retry_cooldown"));
assert.ok(worker.includes("Active trade Total P&L screenshot scan"));
assert.ok(worker.includes("if (quarterHourTick)"));
assert.ok(worker.includes("trade_status='active' AND trade_display_value IS NULL"));
assert.ok(!worker.includes("trade_status IN ('active','trade_closed','completed','target_hit_closed')"));
