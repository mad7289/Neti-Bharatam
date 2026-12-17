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

console.log("D1 read guards verified: translation backfill 15m/1 post, admin polls visibility-aware, visitor notification poll 5m.");
