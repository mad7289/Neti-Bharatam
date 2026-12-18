// Guard the intended D1-read reductions against accidental regression.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const worker = readFileSync(new URL("../cloudflare-worker.js", import.meta.url), "utf8");
const admin = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
const follow = readFileSync(new URL("../follow.js", import.meta.url), "utf8");
const postBrowser = readFileSync(new URL("../post-browser.js", import.meta.url), "utf8");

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


const pnlUploadBlock = worker.slice(worker.indexOf("// ADMIN IMAGE UPLOAD:"), worker.indexOf("// ADMIN DIRECT COMMENT:"));
assert.doesNotMatch(pnlUploadBlock, /extractTotalPnlFromImage/, "image upload must not run AI for drafts");
assert.match(worker, /shouldExtractTotalPnlOnPublish/);
assert.match(worker, /status==="published"\?await extractPublishedActiveTradeTotalPnl/);
assert.match(worker, /isPublishEvent\?await extractPublishedActiveTradeTotalPnl/);
assert.doesNotMatch(worker, /\/admin\/trade-pnl\/backfill/, "no full-table P&L scan route remains");
assert.match(worker, /WITH RECURSIVE thread\(id, parent_post_id\)/, "thread root update resolves in one D1 statement");
assert.match(worker, /let tradeStatusSchemaPromise = null/);
assert.match(worker, /tradeStatusSchemaPromise=\(async\(\)=>\{/);
const statusPropagation = worker.slice(worker.indexOf("async function setTradeStatusForThread"), worker.indexOf("// Build common post indexes", worker.indexOf("async function setTradeStatusForThread")));
assert.match(statusPropagation, /WITH RECURSIVE ancestors/);
assert.doesNotMatch(statusPropagation, /\.all\(\)|\.first\(\)|for\s*\(/, "thread status propagation must not read/loop over posts");
assert.match(worker, /SELECT status,category,trade_status,body FROM posts WHERE id=\?/);
assert.match(worker, /if\(tradeStatus\|\|existingPost\.trade_status\|\|MARKET_TRADE_CATEGORIES\.has\(category\)/, "non-market post edits must not traverse trade threads");
assert.match(worker, /TOTAL_PNL_MARKET_CATEGORIES = new Set\(\["nifty", "sensex", "bank-nifty", "bitcoin", "gold", "crude-oil"\]\)/);
assert.doesNotMatch(admin, /scanActiveTradePnlButton|trade-pnl\/backfill/);
assert.match(worker, /MARKET_TRADE_CATEGORIES = new Set\(\["nifty", "sensex", "bank-nifty", "stocks", "bitcoin", "gold", "crude-oil"\]\)/);
assert.match(postBrowser, /"bitcoin","gold","crude-oil"\]\.includes\(category\)/, "Global Markets thumbnail performance must be displayed");
assert.match(admin, /const ok=\["nifty","stocks","sensex","bank-nifty","bitcoin","gold","crude-oil"\]\.includes\(category\)/);
assert.match(admin, /tradeDisplayValueField"\)\.style\.display=ok/);

console.log("D1 read guards verified: background polls are throttled and Total P&L runs only on publish events without a full-table scan.");
