// Verifies Education publishing dates against a real SQLite database:
// - an item Admin publishes early under a future date no longer blocks that day;
// - the scheduled job still publishes only once per category per day;
// - Admin's manual publish uses today's date, or a "-manual-<id>" slug when
//   today's post is already out, never the queue item's future date.
// Run: node --no-warnings tests/check-education-publish-dates.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

globalThis.fetch = async () => new Response("{}", { status: 503 });
console.error = () => {}; console.warn = () => {};
const { findEducationDayPost, publishQueuedStory, publishCategoryQueue } = await import(new URL("../cloudflare-worker.js", import.meta.url));

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(`CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE, title TEXT, body TEXT, category TEXT, status TEXT, parent_post_id INTEGER, trade_status TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`);
// A minimal D1-style adapter over SQLite, counting row reads by statement.
const DB = { prepare(sql) {
  let args = [];
  const st = {
    bind(...values) { args = values; return st; },
    async first() { try { return sqlite.prepare(sql).get(...args) ?? null; } catch (error) { if (/no such table/.test(error.message)) return null; throw error; } },
    async all() { try { return { results: sqlite.prepare(sql).all(...args) }; } catch (error) { if (/no such table/.test(error.message)) return { results: [] }; throw error; } },
    async run() { const info = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } }; }
  };
  return st;
  },
  async batch(statements) { const results = []; for (const statement of statements) results.push(await statement.run()); return results; }
};
const env = { DB };

const dateKey = offsetDays => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() + offsetDays * 86400000)).map(p => [p.type, p.value]));
  return parts.year + "-" + parts.month + "-" + parts.day;
};
const today = dateKey(0), future = dateKey(5);
await publishQueuedStory(env, null, "maths"); // creates story_queue
let nextId = 1;
// Each queue item gets its own future slot date (the table allows one per day).
const queue = category => {
  sqlite.prepare("INSERT INTO story_queue (publish_date,category,title_en,title_te,body_en,body_te,status) VALUES (?,?,?,?,?,?, 'queued')").run(dateKey(10 + nextId), category, "Topic " + nextId, "అంశం", "Body", "వివరణ");
  return nextId++;
};
const slugs = category => sqlite.prepare("SELECT slug FROM posts WHERE category=? ORDER BY id").all(category).map(r => r.slug);

// 1. The old bug state: maths-<future> was published early (today), before its date.
sqlite.prepare("INSERT INTO posts (slug,title,body,category,status) VALUES (?, 'Early', 'Early', 'maths', 'published')").run("maths-" + future);
let day = await findEducationDayPost(env, "maths", future);
assert.equal(day.published, null, "an early post must not count as that day's post");
assert.equal(day.slug, "maths-" + future + "-r");

// 2. On that day the scheduled job publishes under the "-r" slug, once.
queue("maths");
let result = await publishCategoryQueue(env, "maths", future);
assert.equal(result.published, true, "the blocked day must publish");
assert.deepEqual(slugs("maths"), ["maths-" + future, "maths-" + future + "-r"]);
queue("maths");
result = await publishCategoryQueue(env, "maths", future);
assert.equal(result.already_published, true, "a retry the same day must not publish twice");
assert.equal(slugs("maths").length, 2);

// 3. Admin manual publish of a future-dated item uses today's date.
const futureItem = queue("science");
result = await publishQueuedStory(env, futureItem, "science", null, { manual: true });
assert.equal(result.published, true);
assert.equal(result.slug, "science-" + today, "manual publish must use today's date, not the queue date");
assert.ok(!slugs("science").includes("science-" + future), "the future day's slot stays free");

// 4. A second manual publish the same day gets its own slug.
const extraItem = queue("science");
result = await publishQueuedStory(env, extraItem, "science", null, { manual: true });
assert.equal(result.slug, "science-" + today + "-manual-" + extraItem);

// 5. Today's scheduled job sees today's manual post and does not publish again.
queue("science");
result = await publishCategoryQueue(env, "science", today);
assert.equal(result.already_published, true);
assert.equal(slugs("science").length, 2);

// 6. Normal day: publishes the plain slug, and the queue item is not consumed when skipped.
queue("stories");
result = await publishCategoryQueue(env, "stories", today);
assert.equal(result.slug, "story-" + today);
const waiting = queue("stories");
result = await publishQueuedStory(env, waiting, "stories", today);
assert.equal(result.already_published, true);
assert.equal(sqlite.prepare("SELECT status FROM story_queue WHERE id=?").get(waiting).status, "queued", "a skipped scheduled run must keep the queue item");

console.log("Education publishing: early posts no longer block their date, one post per day, manual publishes use today's date.");
