import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";

const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const worker = read("cloudflare-worker.js");
const news = read("news.html");
const article = read("news-article.html");
const posts = read("posts.js");
const quiz = read("quiz.html");
const postBrowser = read("post-browser.js");
const ticker = read("ticker.js");
const homepage = read("script.js");

assert.match(worker, /const TRANSLATION_ENGINE_VERSION = "nb-contextual-ai-v6"/);
assert.match(worker, /env\.AI\.run\(AI_MODEL/);
assert.match(worker, /async function translatePublishedNewsPost/);
assert.match(worker, /translatePublishedNewsPost\(env, \{ id: Number\(postResult\.meta\.last_row_id\)/);
assert.match(worker, /translatePublishedNewsPost\(env, \{ id: postId, title: headline, body: fullBody/);
assert.match(worker, /Translate meaning and context, not individual words/);
assert.match(worker, /Never summarize, shorten, omit, reorder/);
assert.match(worker, /ZXQPH/);
assert.match(worker, /output = output\.replace\(\/\(\?:NBKEEP\|ZXQPH\)/);
assert.doesNotMatch(worker, /Do not translate or modify NBKEEP####TOKEN/);
assert.match(worker, /polished, idiomatic newspaper Telugu/);
assert.doesNotMatch(worker, /translate\.googleapis\.com/);
assert.match(worker, /row.source_hash!==expectedHashes.get/);
assert.match(worker, /post_translations_v2/);
assert.match(worker, /function splitPostTranslationSource/);
assert.match(worker, /function isMarketTranslationPost/);
assert.match(worker, /translation_source_lang/);
assert.doesNotMatch(worker, /translateAndSavePost\(env,\s*post,\s*\[requestedLanguage\]\)/);
assert.doesNotMatch(worker, /translateAndSavePost\(env,\s*item,\s*\[requestedLanguage\]\)/);
assert.match(worker, /return text\.slice\(0, 50000\)/);

assert.match(news, /reloadNewsForLanguage/);
assert.match(news, /nb:languagechange",\(\)=>\{reloadNewsForLanguage\(\);\}/);
assert.match(news, /renderBody\(translatedBody,body\)/);
assert.match(news, /availablePosts/);
assert.doesNotMatch(news, /post\.title_hi\|\|"अनुवाद तैयार किया जा रहा है/);
assert.match(article, /const shownBody=lang==="hi"\?activePost\.body_hi/);
assert.match(article, /This article is hidden until its complete translation is ready/);
assert.match(posts, /&lang="\+encodeURIComponent\(document\.documentElement\.lang\|\|"en"\)/);
assert.doesNotMatch(posts, /अनुवाद तैयार किया जा रहा है।/);
assert.doesNotMatch(posts, /అనువాదం సిద్ధమవుతోంది\./);
assert.match(worker, /ensureQuizHindiTranslations/);
assert.match(worker, /SELECT source_hash,translated_text FROM site_translation_cache WHERE target_lang=\? AND source_hash IN/);
assert.match(worker, /Public reads only attach translations already stored/);
assert.match(worker, /page views never trigger AI work/);
assert.match(read("page.js"), /nb-ui-translation:/);
assert.match(read("page.js"), /localStorage\.setItem\(cacheKey/);
assert.match(worker, /requestedLanguage==="hi"/);
assert.match(quiz, /lang === "te" \? "hi" : "en"/);
assert.match(quiz, /JSON\.stringify\(\{ name, lang \}\)/);
assert.match(postBrowser, /पूरा अनुवाद अभी उपलब्ध नहीं है/);
assert.match(ticker, /translateHeadlines\(nextPosts, requestedLanguage\)/);
assert.match(ticker, /अनुवाद तैयार किया जा रहा है/);
assert.match(homepage, /translateHomepageHeadlines\(data\.posts, requestedLanguage\)/);
assert.match(homepage, /अनुवाद तैयार किया जा रहा है/);

// Language switches re-render already-loaded data (every response holds all three
// languages), so a click adds no Worker requests and no D1 reads.
assert.match(news, /const articleCache=new Map\(\)/);
assert.doesNotMatch(news.slice(news.indexOf("const reloadNewsForLanguage")), /^\s*const response=await fetch/m);
assert.match(posts, /fetchAndRenderPosts\(lastPostsData\)/);
assert.match(posts, /commentsCache\.get\(post\.slug\)/);
assert.match(ticker, /addEventListener\("nb:languagechange", switchLanguage\)/);
assert.match(read("stories.html"), /new MutationObserver\(\(\)=>load\(true\)\)/);
console.log("Contextual translation, language reload, and full-article checks passed.");
