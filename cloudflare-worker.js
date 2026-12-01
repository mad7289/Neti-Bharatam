// ============================================================
// 1. SITE CONFIGURATION AND COMMON RESPONSE HELPERS
// Site URL, CORS headers, JSON responses, IDs, and shared utilities.
// ============================================================
const SITE_ORIGIN = "https://neti-bharatam.pages.dev";
const SESSION_HOURS = 8;
const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(data, status = 200, origin = SITE_ORIGIN) {
  const headers = { "Content-Type": "application/json; charset=utf-8", ...corsHeaders };
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}
function getOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return null;
  return origin === SITE_ORIGIN ? SITE_ORIGIN : "";
}
function getPath(url) { return url.pathname.replace(/\/+$/, "") || "/"; }
function getId(value) { return /^\d+$/.test(String(value)) ? Number(value) : null; }
async function readJson(request) { try { return await request.json(); } catch { return null; } }
function slugify(value) {
  return String(value || "").toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
}
function hex(bytes) { return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i % (x.length || 1)] || 0) ^ (y[i % (y.length || 1)] || 0);
  return diff === 0;
}
// ============================================================
// 2. ADMIN AUTHENTICATION AND SESSION MANAGEMENT
// Validates admin sessions stored in the existing D1 database.
// ============================================================
async function getSession(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const match = auth.match(/^Bearer ([a-f0-9]{64})$/i);
  if (!match) return null;
  const tokenHash = await sha256(match[1]);
  const row = await env.DB.prepare(
    "SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > datetime('now')"
  ).bind(tokenHash).first();
  return row ? { tokenHash } : null;
}
async function requireAdmin(request, env) { return await getSession(request, env); }
function validCategory(value) {
  return ["nifty","stocks","sensex","bank-nifty","stories","career-guidance","bitcoin","gold","news"].includes(value);
}
// ============================================================
// 3. IMAGE CLEANUP HELPERS
// Removes GitHub-hosted images only when no remaining post uses them.
// ============================================================
async function deleteUnusedGithubImages(env, postBodies, deletedPostIds) {
  if (!env.GITHUB_TOKEN) return { deleted: 0, skipped: 0 };
  const managedPrefix = "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/";
  const paths = new Set();
  for (const body of postBodies) {
    const text = String(body || "");
    const pattern = /https:\/\/raw\.githubusercontent\.com\/mad7289\/Neti-Bharatam\/media\/(uploads\/[A-Za-z0-9_./%-]+?\.webp)(?:[?#][^\s"'<>)]*)?/gi;
    for (const match of text.matchAll(pattern)) {
      try {
        const path = decodeURIComponent(match[1].split("?")[0]);
        if (path.startsWith("uploads/") && path.endsWith(".webp")) paths.add(path);
      } catch {}
    }
  }
  if (!paths.size) return { deleted: 0, skipped: 0 };

  const allRemaining = await env.DB.prepare("SELECT body FROM posts").all();
  const remainingBodies = (allRemaining.results || []).map(row => String(row.body || ""));
  const deletedIds = new Set(deletedPostIds.map(Number));
  let deleted = 0, skipped = 0;

  for (const imagePath of paths) {
    const imageUrl = managedPrefix + imagePath;
    if (remainingBodies.some(body => body.includes(imageUrl))) { skipped++; continue; }
    try {
      const apiPath = imagePath.split("/").map(encodeURIComponent).join("/");
      const headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": "Bearer " + env.GITHUB_TOKEN,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "NetiBharatam-Image-Cleanup"
      };
      const fileResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + apiPath + "?ref=media", { headers });
      if (fileResponse.status === 404) { skipped++; continue; }
      if (!fileResponse.ok) {
        console.error("GitHub image cleanup lookup failed:", fileResponse.status, imagePath);
        skipped++; continue;
      }
      const fileData = await fileResponse.json();
      if (!fileData?.sha) { skipped++; continue; }
      const deleteResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + apiPath, {
        method: "DELETE",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Remove image after its final post was deleted",
          sha: fileData.sha,
          branch: "media"
        })
      });
      if (deleteResponse.ok) deleted++;
      else {
        const detail = await deleteResponse.text().catch(() => "");
        console.error("GitHub image cleanup failed:", deleteResponse.status, imagePath, detail.slice(0, 200));
        skipped++;
      }
    } catch (error) {
      console.error("GitHub image cleanup error:", imagePath, String(error));
      skipped++;
    }
  }
  return { deleted, skipped };
}

function errorMessage(error) {
  const message = String(error && error.message || "");
  if (message.includes("UNIQUE constraint failed")) return "That URL slug is already in use. Change the slug and try again.";
  return "Internal server error";
}


// ============================================================
// 4. PIB NEWS FEED, ARTICLE EXTRACTION, AND TELUGU TRANSLATION
// Reads official PIB releases, removes page markup, and prepares bilingual news.
// ============================================================
function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\s+/g, " ").trim();
}
function rssField(item, name) {
  const match = item.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i"));
  return match ? decodeXml(match[1]) : "";
}
async function translateHeadlineToTelugu(title) {
  try {
    const endpoint = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=te&dt=t&q=" + encodeURIComponent(title);
    const response = await fetch(endpoint, { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!response.ok) return "";
    const data = await response.json();
    return Array.isArray(data?.[0]) ? data[0].map(part => part?.[0] || "").join("").trim() : "";
  } catch { return ""; }
}
async function getPibNews(origin) {
  const feedUrl = "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3&reg=3";
  const response = await fetch(feedUrl, {
    headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
    cf: { cacheTtl: 300, cacheEverything: true }
  });
  if (!response.ok) throw new Error("PIB news feed returned " + response.status);
  const xml = await response.text();
  const items = [];
  const itemMatches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    const item = match[1];
    const title = rssField(item, "title");
    const link = rssField(item, "link");
    const pubDate = rssField(item, "pubDate");
    const parsedDate = pubDate ? new Date(pubDate) : null;
    if (!title || !link) continue;
    let safeUrl;
    try { safeUrl = new URL(link); } catch { continue; }
    if (!["pib.gov.in", "www.pib.gov.in"].includes(safeUrl.hostname)) continue;
    safeUrl.protocol = "https:";
    items.push({
      title: title.slice(0, 500),
      title_te: "",
      url: safeUrl.toString(),
      published_at: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null,
      source: "Press Information Bureau, Government of India"
    });
    if (items.length >= 12) break;
  }
  if (!items.length) throw new Error("No valid PIB news items found");
  await Promise.all(items.map(async item => { item.title_te = await translateHeadlineToTelugu(item.title); }));
  return new Response(JSON.stringify({
    source: "Press Information Bureau, Government of India",
    updated_at: new Date().toISOString(),
    items
  }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": origin || SITE_ORIGIN,
      ...corsHeaders
    }
  });
}


// D1 table used to track PIB release IDs and prevent duplicate news posts.
async function ensurePibNewsSchema(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pib_news_registry (
    prid TEXT PRIMARY KEY,
    canonical_url TEXT NOT NULL UNIQUE,
    title_key TEXT NOT NULL UNIQUE,
    post_id INTEGER NOT NULL,
    title_te TEXT DEFAULT '',
    body_te TEXT DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
}
function normalizeNewsTitle(value) {
  return String(value || "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}
function htmlToPibText(html) {
  let source = String(html || "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<(nav|header|footer|form|aside)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  source = source.replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<t[dh]\b[^>]*>/gi, " | ");
  let text = decodeXml(source)
    .replace(/<[^>]*>/g, " ")
    .replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n").trim();
  // Strip encoded markup fragments and PIB page labels from extracted release text.
  text = text
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/(?:పత్రికా ప్రకటన\s*:\s*)?Press Information Bureau\s+suo motu\s*/gi, "")
    .replace(/(?:అధికారిక విడుదల|పత్రికా ప్రకటన)\s*:?\s*/gi, "")
    .replace(/(?:Official release|Press release)\s*:?\s*/gi, "")
    .replace(/\s*\/?\s*>\s*/g, " ")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\n{3,}/g, "\n\n").trim();
  const posted = text.search(/Posted\s*On\s*:/i);
  if (posted >= 0) {
    const afterPosted = text.slice(posted);
    const lineEnd = afterPosted.indexOf("\n");
    if (lineEnd >= 0) text = afterPosted.slice(lineEnd + 1);
  }
  const releaseEnd = text.search(/\(Release\s*ID\s*:/i);
  if (releaseEnd > 0) text = text.slice(0, releaseEnd);
  text = text.replace(/Read this release in:[\s\S]*$/i, "").trim();
  return text.slice(0, 45000);
}
async function translateTextToTelugu(value) {
  const input = String(value || "").trim();
  if (!input) return "";
  const chunks = [];
  let remaining = input;
  while (remaining.length) {
    if (remaining.length <= 3200) { chunks.push(remaining); break; }
    let cut = remaining.lastIndexOf("\n", 3200);
    if (cut < 1200) cut = remaining.lastIndexOf(" ", 3200);
    if (cut < 1200) cut = 3200;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).trimStart();
  }
  const translated = [];
  for (const chunk of chunks) {
    try {
      const endpoint = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=te&dt=t&q=" + encodeURIComponent(chunk);
      const response = await fetch(endpoint, { cf: { cacheTtl: 86400, cacheEverything: true } });
      if (!response.ok) return "";
      const data = await response.json();
      const part = Array.isArray(data?.[0]) ? data[0].map(row => row?.[0] || "").join("") : "";
      if (!part) return "";
      translated.push(part);
    } catch { return ""; }
  }
  return translated.join("\n");
}
async function fetchPibArticle(item) {
  const match = String(item.url || "").match(/[?&]PRID=(\d+)/i);
  if (!match) return null;
  const prid = match[1];
  // PIB's standard PressReleasePage endpoint returns 403 to Cloudflare Workers.
  // Use the public iframe release page format confirmed to open in a normal browser.
  const canonicalUrl = "https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=" + prid + "&reg=48&lang=2";
  const candidates = [
    "https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=" + prid + "&reg=48&lang=1",
    canonicalUrl
  ];
  let body = "";
  for (const articleUrl of candidates) {
    try {
      const response = await fetch(articleUrl, {
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9"
        },
        redirect: "follow",
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) continue;
      const html = await response.text();
      const extracted = htmlToPibText(html);
      if (extracted.length >= 100) { body = extracted; break; }
    } catch (error) {
      console.error("PIB iframe article fetch failed:", articleUrl, String(error));
    }
  }
  if (body.length < 100) return null;
  const title = String(item.title || "").trim().slice(0, 200);
  if (!title) return null;
  const attributedBody = body + "\n\nSource: Press Information Bureau, Government of India";
  return {
    prid, canonicalUrl, title, body: attributedBody,
    titleKey: normalizeNewsTitle(title),
    titleTe: await translateTextToTelugu(title),
    bodyTe: await translateTextToTelugu(attributedBody),
    publishedAt: item.published_at || new Date().toISOString()
  };
}
async function syncPibNews(env) {
  await ensurePibNewsSchema(env);
  const feedUrl = "https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3&reg=3";
  const response = await fetch(feedUrl, {
    headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) throw new Error("PIB RSS returned " + response.status);
  const xml = await response.text();
  let inserted = 0, updated = 0, skipped = 0;
  const matches = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 12);
  for (const match of matches) {
    const itemXml = match[1];
    const title = rssField(itemXml, "title");
    const link = rssField(itemXml, "link");
    const pubDate = rssField(itemXml, "pubDate");
    if (!title || !link) { skipped++; continue; }
    let url;
    try { url = new URL(link); } catch { skipped++; continue; }
    if (!["pib.gov.in", "www.pib.gov.in"].includes(url.hostname)) { skipped++; continue; }
    const pridMatch = url.searchParams.get("PRID")?.match(/^\d+$/);
    if (!pridMatch) { skipped++; continue; }
    const prid = pridMatch[0];
    const canonicalUrl = "https://www.pib.gov.in/PressReleasePage.aspx?PRID=" + prid + "&lang=1";
    const titleKey = normalizeNewsTitle(title);

    // Check all duplicate keys before downloading or translating the release.
    const existing = await env.DB.prepare(
      "SELECT prid, post_id, updated_at FROM pib_news_registry WHERE prid = ? OR canonical_url = ? OR title_key = ? LIMIT 1"
    ).bind(prid, canonicalUrl, titleKey).first();
    if (existing) {
      const lastRefresh = Date.parse(String(existing.updated_at || "").replace(" ", "T") + "Z") || 0;
      if (existing.prid === prid && Date.now() - lastRefresh > 24 * 60 * 60 * 1000) {
        const oldDate = pubDate ? new Date(pubDate) : null;
        const refreshed = await fetchPibArticle({
          title, url: canonicalUrl,
          published_at: oldDate && !Number.isNaN(oldDate.getTime()) ? oldDate.toISOString() : null
        });
        if (refreshed) {
          await env.DB.prepare(
            "UPDATE posts SET title = ?, body = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND category = 'news'"
          ).bind(refreshed.title, refreshed.body, existing.post_id).run();
          await env.DB.prepare(
            "UPDATE pib_news_registry SET title_key = ?, title_te = ?, body_te = ?, updated_at = CURRENT_TIMESTAMP WHERE prid = ?"
          ).bind(titleKey, refreshed.titleTe, refreshed.bodyTe, prid).run();
          updated++;
          break;
        }
      }
      continue;
    }

    const recentNewsTitles = await env.DB.prepare(
      "SELECT title FROM posts WHERE category = 'news' ORDER BY created_at DESC LIMIT 300"
    ).all();
    const manualDuplicate = (recentNewsTitles.results || []).some(row =>
      normalizeNewsTitle(row.title) === titleKey
    );
    if (manualDuplicate) { skipped++; continue; }

    const parsedDate = pubDate ? new Date(pubDate) : null;
    const article = await fetchPibArticle({
      title, url: canonicalUrl,
      published_at: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null
    });
    if (!article) { skipped++; continue; }

    const slug = "pib-" + prid;
    const postResult = await env.DB.prepare(
      "INSERT INTO posts (slug, title, body, category, status, parent_post_id) VALUES (?, ?, ?, 'news', 'published', NULL)"
    ).bind(slug, article.title, article.body).run();
    await env.DB.prepare(
      "INSERT INTO pib_news_registry (prid, canonical_url, title_key, post_id, title_te, body_te) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(prid, canonicalUrl, titleKey, postResult.meta.last_row_id, article.titleTe, article.bodyTe).run();
    inserted++;
    // One full release per scheduled run keeps processing within the free CPU budget.
    break;
  }
  return { inserted, updated, skipped, checked: matches.length, completed_at: new Date().toISOString() };
}



// ============================================================
// 5. INDIA TIME HELPERS AND WEEKLY QUIZ SCHEDULING
// All story/quiz date calculations use the Asia/Kolkata time zone.
// ============================================================
function indiaClockParts(date = new Date()) {
 const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
 return Object.fromEntries(p.map(x=>[x.type,x.value]));
}
function quizWeekStart(date = new Date()) {
 const p=indiaClockParts(date), d=new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)));
 d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7); return d.toISOString().slice(0,10);
}
function quizWindowOpen(date = new Date()) {
 const p=indiaClockParts(date), mins=Number(p.hour)*60+Number(p.minute);
 return p.weekday==="Sun" && mins>=1200 && mins<1320;
}
async function ensureQuizSchema(env) {
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS weekly_quizzes (id INTEGER PRIMARY KEY AUTOINCREMENT, week_start TEXT NOT NULL UNIQUE, questions_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'published', created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS quiz_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, quiz_id INTEGER NOT NULL, participant_name TEXT NOT NULL, name_key TEXT NOT NULL, token_hash TEXT NOT NULL, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, submitted_at INTEGER, score INTEGER, answers_json TEXT, UNIQUE(quiz_id,name_key))").run();
}
function validQuizQuestions(qs) {
 return Array.isArray(qs)&&qs.length===25&&qs.every(q=>q&&typeof q.en==="string"&&q.en.trim()&&typeof q.te==="string"&&q.te.trim()&&Array.isArray(q.options)&&q.options.length===4&&q.options.every(o=>o&&typeof o.en==="string"&&o.en.trim()&&typeof o.te==="string"&&o.te.trim())&&Number.isInteger(q.answer)&&q.answer>=0&&q.answer<4);
}

// ============================================================
// 6. AUTOMATED STORY GENERATION (ENGLISH + TELUGU)
// Defines weekday themes, calls Workers AI, validates both story versions.
// ============================================================
const STORY_THEMES = {
  Mon: "Indian real-life inspiration and courage: a child-safe narrative based on a documented Indian person's real act of courage, service, discovery or kindness. Prefer a specific incident over a generic moral tale.",
  Tue: "India's freedom movement: a vivid, age-appropriate account of a specific event, movement or lesser-known freedom fighter. Possible subjects include the Dandi March, Quit India Movement, Alluri Sitarama Raju, Rani Gaidinliu, Matangini Hazra and the many unsung contributors. Be factual and respectful.",
  Wed: "Indian sports stories: an exciting, child-friendly retelling of a real match, achievement or turning point involving Indian sportspersons or teams. Possible subjects include the 1983 Cricket World Cup, 2011 World Cup, Milkha Singh, P. V. Sindhu, Mary Kom, Neeraj Chopra, the Indian hockey team and para-athletes. Explain the actual challenge and achievement.",
  Thu: "Indian epics, mythology and heritage: a respectful, age-appropriate retelling of a meaningful episode from the Ramayana, Mahabharata or Indian traditions. Clearly treat it as an epic/traditional retelling, not a verified modern historical event. Vary characters and episodes; do not repeat the same familiar tale.",
  Fri: "Indian history, kingdoms and historical turning points: a story grounded in a specific, well-established event, ruler, invention, journey or cultural achievement. Possible subjects include Ashoka, the Cholas, the Vijayanagara empire, Rani Durgavati, Shivaji Maharaj, the ancient universities and India's scientific heritage. Do not invent facts.",
  Sat: "India's Constitution, science, discoveries and heritage: explain a real constitutional moment, institution, Indian scientific achievement, heritage site, art form or tradition through an engaging story. Possible subjects include the Constituent Assembly, Dr. B. R. Ambedkar's work, ISRO missions, India's space scientists, the national movement's social reformers and regional heritage."
};
const AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
// Parses JSON returned by Workers AI, including fenced or wrapped responses.
function extractJsonPayload(value) {
  const source=String(value||"").trim().replace(/^\uFEFF/,"");
  if(!source) throw new Error("Workers AI returned an empty text response");
  const candidates=[source];
  const fenceStart=source.indexOf("```");
  if(fenceStart>=0) {
    const firstLine=source.indexOf("\n",fenceStart);
    const fenceEnd=source.indexOf("```",firstLine+1);
    if(firstLine>=0&&fenceEnd>firstLine) candidates.unshift(source.slice(firstLine+1,fenceEnd).trim());
  }
  for(const candidate of candidates) {
    try { return JSON.parse(candidate); } catch {}
    for(let start=0;start<candidate.length;start++) {
      if(candidate[start]!=="{"&&candidate[start]!=="[") continue;
      const stack=[];
      let quoted=false,escaped=false;
      for(let i=start;i<candidate.length;i++) {
        const ch=candidate[i];
        if(quoted) {
          if(escaped) { escaped=false; continue; }
          if(ch==="\\") { escaped=true; continue; }
          if(ch==='"') quoted=false;
          continue;
        }
        if(ch==='"') { quoted=true; continue; }
        if(ch==="{"||ch==="[") stack.push(ch);
        else if(ch==="}"||ch==="]") {
          const expected=ch==="}"?"{":"[";
          if(stack.pop()!==expected) break;
          if(stack.length===0) {
            let raw=candidate.slice(start,i+1),fixed="",inside=false,slash=false;
            for(let j=0;j<raw.length;j++) {
              const c=raw[j],n=raw.charCodeAt(j);
              if(inside) {
                if(slash) { fixed+=c; slash=false; continue; }
                if(c==="\\") { fixed+=c; slash=true; continue; }
                if(c==='"') { fixed+=c; inside=false; continue; }
                if(n<32) { fixed+=c==="\n"?"\\n":c==="\r"?"\\r":c==="\t"?"\\t":" "; continue; }
                fixed+=c;
              } else {
                if(c==='"') inside=true;
                fixed+=c;
              }
            }
            try { return JSON.parse(fixed); } catch { break; }
          }
        }
      }
    }
  }
  throw new Error("Workers AI response did not contain parseable JSON (length "+source.length+"). Start: "+source.replace(/\s+/g," ").slice(0,140)+" | End: "+source.replace(/\s+/g," ").slice(-180));
}
function normalizeAIJsonPayload(value) {
  let current=value;
  for(let depth=0;depth<5;depth++) {
    if(typeof current==="string") return extractJsonPayload(current);
    if(Array.isArray(current)) return current;
    if(current && typeof current==="object") {
      const keys=["response","output_text","generated_text","text","content","result"];
      let nextKey=keys.find(key=>current[key]!==undefined && current[key]!==null);
      if(nextKey) { current=current[nextKey]; continue; }
      return current;
    }
    break;
  }
  throw new Error("Workers AI returned an unsupported response format");
}
// Common Workers AI caller used by story generation, quiz generation, and AI test.
async function runAutomationAI(env, prompt, maxTokens=3500) {
  if(!env.AI || typeof env.AI.run!=="function") throw new Error("Workers AI binding AI is missing. Add the Workers AI binding named AI.");
  const result=await env.AI.run(AI_MODEL,{
    messages:[
      {role:"system",content:"Follow the user's requested output schema exactly. Return one complete, valid JSON object only. Do not add markdown fences, explanations, or commentary. Generate only the fields requested in the user message; do not add extra fields."},
      {role:"user",content:prompt}
    ],
    response_format:{type:"json_object"},
    max_tokens:maxTokens,
    temperature:0.2
  });
  if(result===undefined||result===null) throw new Error("Workers AI returned an empty response");
  return normalizeAIJsonPayload(result);
}
function countStoryLines(text) { return String(text||"").split(/\n+/).map(x=>x.trim()).filter(Boolean).length; }
// Converts a single-paragraph English AI response into readable 1–2 sentence paragraphs.
function normalizeEnglishStoryParagraphs(text) {
  // Some model responses encode paragraph breaks as the two characters \\ and n.
  const source=String(text||"").replace(/\\\\n/g,"\n").trim();
  const existing=source.split(/\n+/).map(x=>x.trim()).filter(Boolean);
  if(existing.length>1) return existing;
  const sentences=[];
  let start=0;
  for(let i=0;i<source.length;i++) {
    if(source[i]!=="."&&source[i]!=="!"&&source[i]!=="?") continue;
    let end=i+1;
    while(end<source.length && /["'”’)]/.test(source[end])) end++;
    // Do not require an uppercase next character: AI responses sometimes start sentences in lowercase.
    if(end<source.length && /\s/.test(source[end])) {
      const sentence=source.slice(start,end).trim();
      if(sentence) sentences.push(sentence);
      start=end;
      while(start<source.length && /\s/.test(source[start])) start++;
      i=start-1;
    }
  }
  const last=source.slice(start).trim();
  if(last) sentences.push(last);
  if(sentences.length<15) return existing;
  const paragraphCount=Math.min(25,Math.max(15,Math.ceil(sentences.length/2)));
  const base=Math.floor(sentences.length/paragraphCount);
  const extra=sentences.length%paragraphCount;
  const paragraphs=[];
  let offset=0;
  for(let i=0;i<paragraphCount;i++) {
    const take=base+(i<extra?1:0);
    paragraphs.push(sentences.slice(offset,offset+take).join(" "));
    offset+=take;
  }
  return paragraphs;
}
// Generates one complete English story, then creates its child-friendly Telugu version.
async function generateDailyStory(env, publishDate=indiaDateKey()) {
  const p=indiaClockParts(new Date(publishDate+"T12:00:00Z"));
  const theme=STORY_THEMES[p.weekday];
  if(!theme) return {generated:false,reason:"No story is scheduled for Sunday"};
  const prompt=`Create a high-quality, engaging children's story for Neti Bharatam.
Date: ${publishDate}
Scheduled theme: ${theme}
IMPORTANT STORY CHOICE:
- The main subject MUST be a specific Indian person, real incident, sports match, freedom movement, historical event, scientific achievement or documented act of courage that fits today's theme. Do not create an imaginary tree, forest, animal, village child or generic fable as the main story.
- Select one clear incident with a real beginning, challenge, decisions/actions, turning point and actual outcome. Use concrete details that make the reader curious about what happens next.
- Make the story feel like a compelling narrative, not a textbook chapter, list of facts, biography summary or moral lecture. Start close to the action; avoid long scene-setting and unnecessary introductions.
- Every paragraph must move the incident forward by adding a new verified detail, action, obstacle, decision, consequence or useful context. If a paragraph does not add something new, delete it. Never repeat the same lesson, praise, emotion or outcome in different words.
- End soon after the real outcome. Do not add multiple paragraphs saying the person inspired others, became a symbol, was remembered forever, or taught a lesson unless those are specific documented consequences.
- Do not add a separate moral. Let children understand the value from the real choices and events.
- Use a different subject and setting from recent stories. Avoid generic filler, poetic padding, repetitive summaries and invented side plots.
- For real events, preserve known names, dates, places, achievements and outcomes. Never invent a dramatic incident, quote, conversation, statistic or achievement and present it as fact. If a brief imagined scene is essential for children to follow the story, clearly label it as an imagined retelling, not a recorded quote. Do not create fake first-person testimony.
- If the chosen subject is mythology or an epic, call it a traditional/epic retelling rather than claiming it is verified modern history.
Return ONLY valid JSON with exactly these two string fields: title_en and body_en. Generate the English story only. Do not generate or include Telugu.
STORY QUALITY:
- The story must feel thoughtfully written by a good children's author, not like a generic AI sample. Choose one clear, interesting idea and build a believable story around it.
- Start with a memorable character and situation. Introduce a real challenge, surprise, mystery, or goal; show what the character tries; develop the events with useful details; and finish with a satisfying, logical ending.
- Give the story enough substance for a child to enjoy. Do not rush from beginning to moral in a few sentences. Include specific actions, reactions, setting details, and natural dialogue when they genuinely help the story.
- Avoid meaningless incidents, random twists, illogical character behaviour, repeated sentences, empty descriptions, preachy lectures, forced morals, and overused plots such as a character simply learning to work hard after one ordinary event.
- The takeaway must arise naturally from what happens. Do not add a separate moral paragraph or moral heading.
LENGTH AND FORMAT:
- Write 16–20 substantial English paragraphs; aim for 18. Do not stretch the story to meet a count: every paragraph must add a new development. Never exceed 20.
- Put each paragraph on its own line. Each line should normally contain 1–2 complete, connected sentences. Do not split one sentence across multiple lines or create tiny fragments to inflate the count.
- Each paragraph must add a new event, verified detail, decision, obstacle, consequence or essential context. Remove every repetitive or decorative paragraph.
LANGUAGE:
- Write for children in Grades 3–6 (approximately ages 8–12), who should be able to read the story independently.
- Use simple, familiar everyday words and short-to-medium sentences. Keep the language warm, lively, clear, and natural when read aloud.
- English must be simple and fluent, not babyish or overly formal.
- This call generates English only. The Telugu version will be created in a separate call and must match this story exactly.
SAFETY AND ACCURACY:
- Keep the story child-safe. No graphic violence, disturbing horror, bullying glorification, political persuasion, or unsafe instructions.
- For history and mythology, respect the source tradition and known facts. Do not invent historical events or present imaginative dialogue/details as verified fact; label a retelling as an imaginative story when needed.
OUTPUT:
- Do not include markdown, HTML, a separate moral heading, or commentary outside the JSON.
- Titles must be short, attractive, meaningful, and natural in their own language.`;
  let story;
  try {
    story=await runAutomationAI(env,prompt,3600);
  } catch(error) {
    console.error("English story generation AI call failed:",error);
    throw new Error("English story generation failed: "+(error?.message||String(error)));
  }
  // Some model responses contain the title but omit the longer story body. Request missing fields separately.
  let titleEn=String(story?.title_en??story?.title??"").trim();
  let bodyEn=String(story?.body_en??story?.body??story?.story??story?.content??"").trim();
  let titleTe="";
  let bodyTe="";
  if(!bodyEn) {
    console.warn("English story response omitted body_en; requesting the story body separately.");
    const bodyOnlyPrompt=`Write the complete English children's story for Neti Bharatam.
Date: ${publishDate}
Theme: ${theme}
Existing title: ${titleEn||"Create a suitable title"}
Return ONLY valid JSON with exactly one string field: body_en.
Write 16–20 meaningful paragraphs, each on its own line, with 1–2 complete sentences per paragraph. Do not pad, repeat the moral, or add a second ending. Use simple, fluent English for children aged 8–12. Include a clear beginning, engaging problem or goal, developed events, and a satisfying logical ending. Make it a substantial, original story; do not return a summary, outline, title, or commentary. Do not include Telugu.`;
    try {
      const bodyResult=await runAutomationAI(env,bodyOnlyPrompt,3600);
      bodyEn=String(bodyResult?.body_en??bodyResult?.body??bodyResult?.story??bodyResult?.content??"").trim();
    } catch(error) {
      console.error("Separate English story body request failed:",error);
      throw new Error("English story body generation failed: "+(error?.message||String(error)));
    }
  }
  if(!titleEn) {
    const titlePrompt=`Create a short, attractive English title for this children's story. Return ONLY valid JSON with exactly one string field title_en. Story: ${bodyEn.slice(0,1800)}`;
    try {
      const titleResult=await runAutomationAI(env,titlePrompt,300);
      titleEn=String(titleResult?.title_en??titleResult?.title??"").trim();
    } catch(error) {
      console.error("English story title request failed:",error);
      throw new Error("English story title generation failed: "+(error?.message||String(error)));
    }
  }
  if(!titleEn||!bodyEn) {
    const returnedKeys=story&&typeof story==="object"?Object.keys(story).join(", "):typeof story;
    throw new Error("English story response is incomplete after retry (returned keys: "+(returnedKeys||"none")+")");
  }
  if(titleEn.length>200||bodyEn.length>12000) {
    throw new Error("English story exceeded the allowed size (title: "+titleEn.length+"/200 characters; body: "+bodyEn.length+"/12000 characters)");
  }
  // Normalize paragraph formatting because the model may return the whole story as one paragraph.
  const englishParagraphs=normalizeEnglishStoryParagraphs(bodyEn);
  if(englishParagraphs.length<15||englishParagraphs.length>20) {
    throw new Error("English story needs 15–20 complete paragraphs for formatting (received "+englishParagraphs.length+" paragraphs). Please retry the preview.");
  }
  bodyEn=englishParagraphs.join("\n");
  // Translate only three paragraphs per AI call to prevent long Telugu responses from being truncated.
  const translateTeluguPart=async(partParagraphs,partNumber,previousContext="")=>{
    const isFirstPart=partNumber===1;
    const fields=isFirstPart?"title_te and body_te":"body_te";
    const prompt=`You are a native Telugu children's story writer from Andhra Pradesh/Telangana.
Translate ONLY the English paragraphs supplied below into natural, fluent Telugu for children in Classes 3–6.

RULES:
- Use simple everyday Telugu that a child who completed 3rd class can understand. Use natural Telugu grammar and word order; do not translate English sentence structure literally.
- Avoid bookish, Sanskrit-heavy, archaic or uncommon words, unnecessary "యొక్క", and awkward phrases.
- Preserve every event, character, detail and feeling. Do not add incidents, skip events, or change the meaning.
- Translate each input paragraph into exactly one complete Telugu paragraph, in the same order. Do not merge or split paragraphs.
- Keep each paragraph concise but complete. Use natural spoken Telugu.
- Return one complete JSON object with exactly these string field(s): ${fields}. No markdown or commentary.
- Use the literal newline escape \\n between paragraphs in body_te. Finish every sentence and close the JSON object.

${previousContext?"PREVIOUS PARAGRAPH FOR CONTEXT ONLY (do not translate or repeat):\n"+previousContext+"\n\n":""}${isFirstPart?"ENGLISH TITLE: "+titleEn+"\n":""}ENGLISH PARAGRAPHS TO TRANSLATE (${partParagraphs.length} paragraphs):
${partParagraphs.map((paragraph,index)=>(index+1)+". "+paragraph).join("\n")}`;
    let result;
    try {
      result=await runAutomationAI(env,prompt,1400);
    } catch(error) {
      console.error("Telugu story part "+partNumber+" translation failed:",error);
      throw new Error("Telugu translation part "+partNumber+" failed: "+(error?.message||String(error)));
    }
    const translatedTitle=isFirstPart?String(result?.title_te||"").trim():"";
    const translatedBody=String(result?.body_te||"").trim();
    if(isFirstPart&&!translatedTitle) throw new Error("Telugu translation part 1 did not return title_te");
    if(!translatedBody) throw new Error("Telugu translation part "+partNumber+" did not return body_te");
    const translatedParagraphs=translatedBody.split(/\n+/).map(line=>line.trim()).filter(Boolean);
    if(translatedParagraphs.length!==partParagraphs.length) {
      throw new Error("Telugu translation part "+partNumber+" returned "+translatedParagraphs.length+" paragraphs; expected "+partParagraphs.length);
    }
    return {title:translatedTitle,body:translatedParagraphs.join("\n")};
  };
  const translatedParts=[];
  for(let offset=0,partNumber=1;offset<englishParagraphs.length;offset+=3,partNumber++) {
    const part=englishParagraphs.slice(offset,offset+3);
    const previousContext=offset>0?englishParagraphs[offset-1]:"";
    translatedParts.push(await translateTeluguPart(part,partNumber,previousContext));
  }
  titleTe=translatedParts[0].title;
  bodyTe=translatedParts.map(part=>part.body).join("\n");
  if(!titleTe||!bodyTe||titleTe.length>200||bodyTe.length>16000) throw new Error("AI-generated Telugu localization failed content validation");
  if(countStoryLines(bodyEn)<15||countStoryLines(bodyEn)>20||countStoryLines(bodyTe)<15||countStoryLines(bodyTe)>20) throw new Error("AI-generated story must contain 15–20 meaningful paragraphs in both languages");
  return {generated:true,publish_date:publishDate,title_en:titleEn,title_te:titleTe,body_en:bodyEn,body_te:bodyTe,theme};
}
// Publishes today's story using the existing queue/GitHub/AI fallback order.
async function publishAutomatedStory(env,publishDate=indiaDateKey()) {
  const p=indiaClockParts(new Date(publishDate+"T12:00:00Z"));
  if(!STORY_THEMES[p.weekday]) return {published:false,reason:"Sunday is reserved for the weekly quiz"};
  const slug="story-"+publishDate;
  const existing=await env.DB.prepare("SELECT id,status FROM posts WHERE slug=? LIMIT 1").bind(slug).first();
  if(existing?.status==="published") return {published:false,already_published:true,post_id:existing.id,publish_date:publishDate};
  await ensureStoryQueueSchema(env);
  const queued=await env.DB.prepare("SELECT id FROM story_queue WHERE publish_date=? AND status='queued'").bind(publishDate).first();
  if(queued) return await publishQueuedStory(env,queued.id);
  const githubResult=await publishGithubStory(env,publishDate);
  if(githubResult.published||githubResult.already_published) return githubResult;
  const story=await generateDailyStory(env,publishDate);
  const title="[[EN]]"+story.title_en+"[[TE]]"+story.title_te;
  const body="[[EN]]\n"+story.body_en+"\n[[TE]]\n"+story.body_te;
  let postId=existing?.id;
  if(existing) {
    await env.DB.prepare("UPDATE posts SET title=?,body=?,category='stories',status='published',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title,body,postId).run();
  } else {
    const result=await env.DB.prepare("INSERT INTO posts (slug,title,body,category,status,parent_post_id) VALUES (?,?,?,'stories','published',NULL)").bind(slug,title,body).run();
    postId=result.meta.last_row_id;
  }
  return {published:true,post_id:postId,publish_date:publishDate,title_en:story.title_en,source:"Workers AI",theme:story.theme};
}
function datePlusDays(dateString,days) {
  const d=new Date(dateString+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
function extractBilingual(value) {
  const s=String(value||"");
  const m=s.match(/^\[\[EN\]\]([\s\S]*?)\[\[TE\]\]([\s\S]*)$/);
  return m?{en:m[1].trim(),te:m[2].trim()}:{en:s,te:""};
}
// Builds the 25-question bilingual quiz from the six published stories of the week.
async function generateWeeklyQuiz(env,date=new Date()) {
  await ensureQuizSchema(env);
  const weekStart=quizWeekStart(date);
  const existing=await env.DB.prepare("SELECT id FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(weekStart).first();
  if(existing) return {generated:false,already_published:true,week_start:weekStart};
  const stories=[];
  for(let i=0;i<6;i++){
    const day=datePlusDays(weekStart,i),slug="story-"+day;
    const post=await env.DB.prepare("SELECT title,body FROM posts WHERE slug=? AND category='stories' AND status='published' LIMIT 1").bind(slug).first();
    if(!post) throw new Error("Cannot create this week's quiz yet: missing published story for "+day);
    const title=extractBilingual(post.title),body=extractBilingual(post.body);
    if(!title.en||!title.te||!body.en||!body.te) throw new Error("A story is missing its English or Telugu version: "+day);
    stories.push({date:day,title_en:title.en,title_te:title.te,body_en:body.en.slice(0,7000),body_te:body.te.slice(0,9000)});
  }
  const prompt=`Create exactly 25 multiple-choice questions for Neti Bharatam's Sunday weekly quiz.
The quiz must be based ONLY on the six supplied stories below. Do not use outside facts.
Return ONLY a JSON array of exactly 25 objects. Each object must have:
{"en":"English question","te":"Telugu question","options":[{"en":"English A","te":"Telugu A"},{"en":"English B","te":"Telugu B"},{"en":"English C","te":"Telugu C"},{"en":"English D","te":"Telugu D"}],"answer":0}
Rules:
- Exactly four options per question; answer is zero-based 0, 1, 2, or 3.
- Both languages must ask the same question and options must have matching meanings.
- Only one option is correct. Ensure the answer index matches the correct option.
- Cover all six stories fairly; avoid duplicate questions.
- Questions must be clear and suitable for children aged 8-15.
- Do not reveal answers outside the JSON.
STORIES:
${JSON.stringify(stories)}`;
  const result=await runAutomationAI(env,prompt,6000);
  let questions=Array.isArray(result)?result:result.questions;
  if(!validQuizQuestions(questions)) throw new Error("AI-generated quiz did not pass the 25-question bilingual validation");
  await env.DB.prepare("INSERT INTO weekly_quizzes (week_start,questions_json,status) VALUES (?,?, 'published') ON CONFLICT(week_start) DO UPDATE SET questions_json=excluded.questions_json,status='published'").bind(weekStart,JSON.stringify(questions)).run();
  return {generated:true,published:true,week_start:weekStart,question_count:questions.length,source_story_count:stories.length};
}

// ============================================================
// 7. STORY QUEUE AND STORY PUBLISHING HELPERS
// Supports queued stories, GitHub story JSON files, and scheduled publishing.
// ============================================================
async function ensureStoryQueueSchema(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS story_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    publish_date TEXT NOT NULL UNIQUE,
    title_en TEXT NOT NULL,
    title_te TEXT NOT NULL,
    body_en TEXT NOT NULL,
    body_te TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    post_id INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    published_at TEXT
  )`).run();
}
function indiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
// Publishes a bilingual story JSON file from the repository into the existing posts table.
async function publishGithubStory(env, publishDate = indiaDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishDate)) throw new Error("Invalid story publish date");
  const rawUrl = "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/main/stories/" + publishDate + ".json";
  const response = await fetch(rawUrl, { headers: { "Accept": "application/json" }, cache: "no-store" });
  if (response.status === 404) return { published: false, reason: "No GitHub story file for " + publishDate };
  if (!response.ok) throw new Error("GitHub story fetch failed: " + response.status);
  const story = await response.json();
  const titleEn = String(story.title_en || "").trim();
  const titleTe = String(story.title_te || "").trim();
  const bodyEn = String(story.body_en || "").trim();
  const bodyTe = String(story.body_te || "").trim();
  if (story.publish_date !== publishDate || !titleEn || !titleTe || !bodyEn || !bodyTe) {
    throw new Error("GitHub story file has invalid date or missing bilingual fields");
  }
  if (titleEn.length > 200 || titleTe.length > 200 || bodyEn.length > 12000 || bodyTe.length > 16000) {
    throw new Error("GitHub story content exceeds allowed limits");
  }
  const slug = "story-" + publishDate;
  const title = "[[EN]]" + titleEn + "[[TE]]" + titleTe;
  const body = "[[EN]]\n" + bodyEn + "\n[[TE]]\n" + bodyTe;
  const existing = await env.DB.prepare("SELECT id, status FROM posts WHERE slug = ? LIMIT 1").bind(slug).first();
  let postId = existing?.id;
  if (existing && existing.status === "published") {
    return { published: false, already_published: true, post_id: postId, publish_date: publishDate };
  }
  if (existing) {
    await env.DB.prepare("UPDATE posts SET title = ?, body = ?, category = 'stories', status = 'published', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(title, body, postId).run();
  } else {
    const result = await env.DB.prepare(
      "INSERT INTO posts (slug, title, body, category, status, parent_post_id) VALUES (?, ?, ?, 'stories', 'published', NULL)"
    ).bind(slug, title, body).run();
    postId = result.meta.last_row_id;
  }
  return { published: true, post_id: postId, publish_date: publishDate, title_en: titleEn, source: "GitHub" };
}
// Publishes a queued story for its scheduled date without creating a duplicate post.
async function publishQueuedStory(env, queueId = null) {
  await ensureStoryQueueSchema(env);
  const row = queueId
    ? await env.DB.prepare("SELECT * FROM story_queue WHERE id = ? AND status = 'queued'").bind(queueId).first()
    : await env.DB.prepare("SELECT * FROM story_queue WHERE status = 'queued' AND publish_date = ? ORDER BY publish_date ASC, id ASC LIMIT 1").bind(indiaDateKey()).first();
  if (!row) return { published: false, reason: "No queued story is due" };
  const slug = "story-" + row.publish_date;
  const title = "[[EN]]" + row.title_en + "[[TE]]" + row.title_te;
  const body = "[[EN]]\n" + row.body_en + "\n[[TE]]\n" + row.body_te;
  const existing = await env.DB.prepare("SELECT id FROM posts WHERE slug = ? LIMIT 1").bind(slug).first();
  let postId = existing?.id;
  if (!postId) {
    const result = await env.DB.prepare(
      "INSERT INTO posts (slug, title, body, category, status, parent_post_id) VALUES (?, ?, ?, 'stories', 'published', NULL)"
    ).bind(slug, title, body).run();
    postId = result.meta.last_row_id;
  }
  await env.DB.prepare("UPDATE story_queue SET status = 'published', post_id = ?, published_at = CURRENT_TIMESTAMP WHERE id = ?")
    .bind(postId, row.id).run();
  return { published: true, id: row.id, post_id: postId, publish_date: row.publish_date, title_en: row.title_en };
}

// Track which comments were created directly by the site administrator.
async function ensureAdminCommentAuthorSchema(env) {
  const columns = await env.DB.prepare("PRAGMA table_info(comments)").all();
  const hasColumn = (columns.results || []).some(column => column.name === "admin_authored");
  if (!hasColumn) {
    await env.DB.prepare("ALTER TABLE comments ADD COLUMN admin_authored INTEGER NOT NULL DEFAULT 0").run();
    await env.DB.prepare("UPDATE comments SET admin_authored = 1 WHERE visitor_name = 'Neti Bharatam' AND status = 'approved'").run();
  }
}

// ============================================================
// 8. WORKER ENTRY POINT: CRON JOBS AND HTTP API ROUTES
// Keep route paths and cron expressions aligned with Cloudflare settings.
// ============================================================
export default {
  async scheduled(controller, env, ctx) {
    // PIB: scheduled official-news sync.
    if (controller.cron === "*/15 * * * *") {
      ctx.waitUntil(syncPibNews(env).catch(error => console.error("Scheduled PIB sync failed:", error)));
    }
    // Stories: daily publish at 17:00 IST (11:30 UTC).
    if (controller.cron === "30 11 * * *") {
      ctx.waitUntil(publishAutomatedStory(env).catch(error => console.error("Scheduled automatic story generation/publishing failed:", error)));
    }
    // Quiz: this handler checks India-local Sunday evening after the configured UTC cron fires.
    if (controller.cron === "*/15 13-15 * * 1") {
      const p=indiaClockParts();
      if(p.weekday==="Sun" && Number(p.hour)>=19 && Number(p.hour)<21) {
        ctx.waitUntil(generateWeeklyQuiz(env).catch(error => console.error("Scheduled weekly quiz generation failed:", error)));
      }
    }
  },
  async fetch(request, env) {
    const origin = getOrigin(request);
    if (origin === "") return new Response("Origin not allowed", { status: 403 });
    const allowedOrigin = origin || SITE_ORIGIN;
    const url = new URL(request.url);
    const path = getPath(url);
    const method = request.method;

    if (method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": origin, ...corsHeaders } });
    }
    // PUBLIC NEWS: latest official PIB headlines.
    if (path === "/news" && method === "GET") {
      try { return await getPibNews(allowedOrigin); }
      catch (error) { console.error("News feed error:", error); return json({ error: "Latest official news is temporarily unavailable" }, 502, allowedOrigin); }
    }
    if (path === "/news/sync" && method === "POST") {
      const session = await requireAdmin(request, env);
      if (!session) return json({ error: "Admin login required" }, 401, allowedOrigin);
      try { return json(await syncPibNews(env), 200, allowedOrigin); }
      catch (error) { console.error("Manual PIB sync failed:", error); return json({ error: "PIB sync failed" }, 502, allowedOrigin); }
    }
    if (!env.DB || !env.ADMIN_TOKEN) return json({ error: "Worker configuration is incomplete" }, 500, allowedOrigin);

    try {
      // Initial login: the ADMIN_TOKEN is exchanged for a short-lived session.
      // ADMIN LOGIN: exchange the secret for a time-limited session token.
      if (path === "/admin/login" && method === "POST") {
        if (origin !== SITE_ORIGIN) return json({ error: "Login must come from the NetiBharatam website" }, 403, allowedOrigin);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const ipHash = await sha256(ip + env.ADMIN_TOKEN);
        await env.DB.prepare("DELETE FROM admin_login_attempts WHERE attempted_at < datetime('now','-1 day')").run();
        const attempts = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM admin_login_attempts WHERE ip_hash = ? AND attempted_at > datetime('now','-15 minutes')"
        ).bind(ipHash).first();
        if ((attempts?.total || 0) >= 5) return json({ error: "Too many login attempts. Please wait 15 minutes." }, 429, allowedOrigin);

        const data = await readJson(request);
        const supplied = String(data?.secret || "");
        await env.DB.prepare("INSERT INTO admin_login_attempts (ip_hash) VALUES (?)").bind(ipHash).run();
        if (!constantTimeEqual(supplied, env.ADMIN_TOKEN)) return json({ error: "Incorrect admin secret" }, 401, allowedOrigin);

        const random = new Uint8Array(32);
        crypto.getRandomValues(random);
        const token = hex(random);
        const tokenHash = await sha256(token);
        await env.DB.prepare(
          "INSERT INTO admin_sessions (token_hash, expires_at) VALUES (?, datetime('now', '+8 hours'))"
        ).bind(tokenHash).run();
        await env.DB.prepare("DELETE FROM admin_login_attempts WHERE ip_hash = ?").bind(ipHash).run();
        return json({ success: true, token, expires_in: SESSION_HOURS * 60 * 60 }, 200, allowedOrigin);
      }

      if (path.startsWith("/admin/") && path !== "/admin/login") {
        const session = await requireAdmin(request, env);
        if (!session) return json({ error: "Session expired. Please log in again." }, 401, allowedOrigin);

        if (path === "/admin/logout" && method === "POST") {
          await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(session.tokenHash).run();
          return json({ success: true }, 200, allowedOrigin);
        }
        if (path === "/admin/session" && method === "GET") return json({ authenticated: true }, 200, allowedOrigin);

        // ADMIN STORY PUBLISH: manually publish today's repository story.
        if (path === "/admin/stories/publish-github" && method === "POST") {
          const data = await readJson(request);
          const publishDate = String(data?.publish_date || indiaDateKey()).trim();
          try {
            const result = await publishGithubStory(env, publishDate);
            if (!result.published && !result.already_published) return json({ error: result.reason }, 404, allowedOrigin);
            return json({ success: true, ...result }, 200, allowedOrigin);
          } catch (error) {
            console.error("Manual GitHub story publishing failed:", error);
            return json({ error: error.message || "Could not publish GitHub story" }, 502, allowedOrigin);
          }
        }

        // STORY QUEUE: list and add stories waiting for publication.
        if (path === "/admin/story-queue" && method === "GET") {
          await ensureStoryQueueSchema(env);
          const result = await env.DB.prepare("SELECT id, publish_date, title_en, title_te, status, post_id, created_at, published_at FROM story_queue ORDER BY publish_date DESC, id DESC LIMIT 100").all();
          return json({ stories: result.results || [] }, 200, allowedOrigin);
        }
        if (path === "/admin/story-queue" && method === "POST") {
          await ensureStoryQueueSchema(env);
          const data = await readJson(request);
          const publishDate = String(data?.publish_date || "").trim();
          const titleEn = String(data?.title_en || "").trim();
          const titleTe = String(data?.title_te || "").trim();
          const bodyEn = String(data?.body_en || "").trim();
          const bodyTe = String(data?.body_te || "").trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(publishDate) || !titleEn || !titleTe || !bodyEn || !bodyTe) {
            return json({ error: "Publish date, English and Telugu titles and both story versions are required." }, 400, allowedOrigin);
          }
          if (titleEn.length > 200 || titleTe.length > 200 || bodyEn.length > 12000 || bodyTe.length > 16000) {
            return json({ error: "Story title or content is too long." }, 400, allowedOrigin);
          }
          await env.DB.prepare("INSERT INTO story_queue (publish_date, title_en, title_te, body_en, body_te) VALUES (?, ?, ?, ?, ?)")
            .bind(publishDate, titleEn, titleTe, bodyEn, bodyTe).run();
          return json({ success: true }, 201, allowedOrigin);
        }
        const storyPublishMatch = path.match(/^\/admin\/story-queue\/(\d+)\/publish$/);
        if (storyPublishMatch && method === "POST") {
          const result = await publishQueuedStory(env, Number(storyPublishMatch[1]));
          if (!result.published) return json({ error: "Queued story not found or already published." }, 404, allowedOrigin);
          return json({ success: true, ...result }, 200, allowedOrigin);
        }


        // AI CONNECTION TEST: short connectivity check only; it does not test long story generation.
        if (path === "/admin/automation/test-ai" && method === "POST") {
          if(!env.AI || typeof env.AI.run!=="function") return json({error:"Workers AI binding AI is missing."},503,allowedOrigin);
          try {
            const test=await runAutomationAI(env,'Return ONLY this JSON object: {"ok":true,"message":"Workers AI binding is connected"}',120);
            return json({success:true,ai_model:AI_MODEL,test},200,allowedOrigin);
          } catch(error) {
            console.error("Workers AI binding test failed:",error);
            return json({error:error.message||"Workers AI test failed"},502,allowedOrigin);
          }
        }

        // STORY PREVIEW: generate a bilingual preview without publishing it.
        if (path === "/admin/automation/test-story" && method === "POST") {
          try {
            const data=await readJson(request);
            const publishDate=String(data?.publish_date||indiaDateKey()).trim();
            if(!/^\d{4}-\d{2}-\d{2}$/.test(publishDate)) return json({error:"Invalid story test date."},400,allowedOrigin);
            const story=await generateDailyStory(env,publishDate);
            return json({success:true,published:false,preview_only:true,ai_model:AI_MODEL,...story},200,allowedOrigin);
          } catch(error) {
            console.error("Story generation preview failed:",error);
            return json({error:error.message||"Story generation preview failed"},502,allowedOrigin);
          }
        }

        // ADMIN QUIZ: view the current quiz and its participant results.
        if (path === "/admin/quiz" && method === "GET") {
          await ensureQuizSchema(env);
          const quiz=await env.DB.prepare("SELECT id,week_start,status,created_at FROM weekly_quizzes ORDER BY week_start DESC LIMIT 1").first();
          if(!quiz)return json({quiz:null,attempts:[]},200,allowedOrigin);
          const attempts=await env.DB.prepare("SELECT participant_name,started_at,submitted_at,score FROM quiz_attempts WHERE quiz_id=? ORDER BY score DESC,submitted_at ASC").bind(quiz.id).all();
          return json({quiz,attempts:attempts.results||[]},200,allowedOrigin);
        }
        if (path === "/admin/quiz" && method === "POST") {
          await ensureQuizSchema(env);
          const data=await readJson(request), weekStart=String(data?.week_start||"").trim();
          let questions; try{questions=JSON.parse(String(data?.questions_json||""));}catch{return json({error:"Questions JSON is not valid."},400,allowedOrigin);}
          if(!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)||!validQuizQuestions(questions))return json({error:"Enter a Monday week-start date and exactly 25 bilingual questions, each with four bilingual options and an answer index from 0 to 3."},400,allowedOrigin);
          await env.DB.prepare("INSERT INTO weekly_quizzes (week_start,questions_json,status) VALUES (?,?,'published') ON CONFLICT(week_start) DO UPDATE SET questions_json=excluded.questions_json,status='published'").bind(weekStart,JSON.stringify(questions)).run();
          return json({success:true,week_start:weekStart},201,allowedOrigin);
        }
        // ADMIN POSTS: create, edit, and delete posts and their continuation chains.
        if (path === "/admin/posts" && method === "GET") {
          const result = await env.DB.prepare(
            "SELECT id, slug, title, body, category, status, parent_post_id, created_at, updated_at FROM posts ORDER BY created_at DESC"
          ).all();
          return json({ posts: result.results || [] }, 200, allowedOrigin);
        }

        if (path === "/admin/posts" && method === "POST") {
          const data = await readJson(request);
          const title = String(data?.title || "").trim();
          const body = String(data?.body || "").trim();
          const slug = slugify(data?.slug || title);
          const category = String(data?.category || "nifty");
          const status = data?.status === "draft" ? "draft" : "published";
          const parentId = data?.parent_post_id ? getId(data.parent_post_id) : null;
          if (!title || !body || !slug || !validCategory(category)) return json({ error: "Title, body, slug and valid category are required" }, 400, allowedOrigin);
          if (title.length > 200 || body.length > 50000) return json({ error: "Title or body is too long" }, 400, allowedOrigin);
          if (data?.parent_post_id && !parentId) return json({ error: "Invalid follow-up post selection" }, 400, allowedOrigin);
          if (parentId && !(await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(parentId).first())) return json({ error: "Parent post not found" }, 404, allowedOrigin);
          const result = await env.DB.prepare(
            "INSERT INTO posts (slug, title, body, category, status, parent_post_id) VALUES (?, ?, ?, ?, ?, ?)"
          ).bind(slug, title, body, category, status, parentId).run();
          return json({ success: true, id: result.meta.last_row_id, slug, category, status }, 201, allowedOrigin);
        }

        const postMatch = path.match(/^\/admin\/posts\/(\d+)$/);
        if (postMatch) {
          const id = Number(postMatch[1]);
          if (method === "PUT") {
            const data = await readJson(request);
            const title = String(data?.title || "").trim();
            const body = String(data?.body || "").trim();
            const slug = slugify(data?.slug || title);
            const category = String(data?.category || "nifty");
            const status = data?.status === "draft" ? "draft" : "published";
            const parentId = data?.parent_post_id ? getId(data.parent_post_id) : null;
            if (!title || !body || !slug || !validCategory(category)) return json({ error: "Title, body, slug and valid category are required" }, 400, allowedOrigin);
            if (parentId === id) return json({ error: "A post cannot be its own follow-up" }, 400, allowedOrigin);
            await env.DB.prepare(
              "UPDATE posts SET slug = ?, title = ?, body = ?, category = ?, status = ?, parent_post_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
            ).bind(slug, title, body, category, status, parentId, id).run();
            return json({ success: true, id, slug, category, status }, 200, allowedOrigin);
          }
          if (method === "DELETE") {
            const data = await readJson(request);
            const requested = Array.isArray(data?.delete_ids) ? [...new Set(data.delete_ids.map(getId).filter(Boolean))] : [id];
            if (!requested.includes(id)) return json({ error: "The main post must be included in the deletion selection." }, 400, allowedOrigin);
            const tree = await env.DB.prepare(
              "WITH RECURSIVE descendants(id, parent_post_id) AS (SELECT id, parent_post_id FROM posts WHERE parent_post_id = ? UNION SELECT p.id, p.parent_post_id FROM posts p JOIN descendants d ON p.parent_post_id = d.id) SELECT id, parent_post_id FROM descendants"
            ).bind(id).all();
            const descendantRows = tree.results || [];
            const allowed = new Set([id, ...descendantRows.map(row => Number(row.id))]);
            if (requested.some(postId => !allowed.has(postId))) return json({ error: "One or more selected posts are not continuations of this main post. Refresh and try again." }, 400, allowedOrigin);
            const selected = new Set(requested);
            const retainedChildren = descendantRows.filter(row => !selected.has(Number(row.id)) && selected.has(Number(row.parent_post_id)));
            for (const child of retainedChildren) {
              await env.DB.prepare("UPDATE posts SET parent_post_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(child.id).run();
            }
            const placeholders = requested.map(() => "?").join(",");
            const imageRows = await env.DB.prepare(
              "SELECT body FROM posts WHERE id IN (" + placeholders + ")"
            ).bind(...requested).all();
            const imageBodies = (imageRows.results || []).map(row => row.body || "");
            await env.DB.prepare("DELETE FROM comments WHERE post_id IN (" + placeholders + ")").bind(...requested).run();
            await env.DB.prepare("DELETE FROM posts WHERE id IN (" + placeholders + ")").bind(...requested).run();
            const imageCleanup = await deleteUnusedGithubImages(env, imageBodies, requested);
            return json({
              success: true,
              deleted_id: id,
              deleted_ids: requested,
              deleted_images: imageCleanup.deleted,
              retained_or_failed_images: imageCleanup.skipped
            }, 200, allowedOrigin);
          }
        }

        // ADMIN IMAGE UPLOAD: accepts compressed WebP and uploads it to the existing media branch.
        if (path === "/admin/images" && method === "POST") {
          if (!env.GITHUB_TOKEN) return json({ error: "Image storage is not configured yet. Add the GITHUB_TOKEN Worker secret first." }, 503, allowedOrigin);
          const data = await readJson(request);
          const match = String(data?.data_url || "").match(/^data:image\/webp;base64,([A-Za-z0-9+/]+=*)$/);
          if (!match) return json({ error: "Only compressed WebP images are accepted." }, 400, allowedOrigin);
          const encoded = match[1];
          if (encoded.length > 1400000) return json({ error: "Image is too large after compression. Please choose a smaller image." }, 413, allowedOrigin);
          const imageName = crypto.randomUUID() + ".webp";
          const date = new Date();
          const imagePath = "uploads/" + date.getUTCFullYear() + "/" + String(date.getUTCMonth() + 1).padStart(2, "0") + "/" + imageName;
          const githubResponse = await fetch("https://api.github.com/repos/mad7289/Neti-Bharatam/contents/" + imagePath, {
            method: "PUT",
            headers: {
              "Accept": "application/vnd.github+json",
              "Authorization": "Bearer " + env.GITHUB_TOKEN,
              "X-GitHub-Api-Version": "2022-11-28",
              "Content-Type": "application/json",
              "User-Agent": "NetiBharatam-Image-Upload"
            },
            body: JSON.stringify({ message: "Upload compressed Neti Bharatam image", content: encoded, branch: "media" })
          });
          const githubData = await githubResponse.json().catch(() => ({}));
          if (!githubResponse.ok) {
            console.error("GitHub image upload failed:", githubResponse.status, githubData?.message || "");
            return json({ error: githubResponse.status === 401 || githubResponse.status === 403
              ? "GitHub upload permission failed. Check GITHUB_TOKEN and Contents: Read and write permission."
              : "Image upload failed (" + githubResponse.status + "). Please try again." }, 502, allowedOrigin);
          }
          return json({ success: true, url: "https://raw.githubusercontent.com/mad7289/Neti-Bharatam/media/" + imagePath, path: imagePath }, 201, allowedOrigin);
        }

        // ADMIN DIRECT COMMENT: publish an admin-authored comment on a selected published post.
        if (path === "/admin/comments" && method === "POST") {
          await ensureAdminCommentAuthorSchema(env);
          const data = await readJson(request);
          const slug = String(data?.post_slug || "").trim();
          const name = String(data?.visitor_name || "Neti Bharatam").trim();
          const comment = String(data?.comment_text || "").trim();
          if (!slug || !name || !comment) return json({ error: "Post, display name and comment are required" }, 400, allowedOrigin);
          if (name.length > 60 || comment.length > 2000) return json({ error: "Display name or comment is too long" }, 400, allowedOrigin);
          const post = await env.DB.prepare("SELECT id FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
          if (!post) return json({ error: "Published post not found" }, 404, allowedOrigin);
          const result = await env.DB.prepare("INSERT INTO comments (post_id, visitor_name, comment_text, status, admin_authored) VALUES (?, ?, ?, 'approved', 1)").bind(post.id, name, comment).run();
          return json({ success: true, id: result.meta.last_row_id, status: "approved" }, 201, allowedOrigin);
        }
        // ADMIN COMMENTS: review visitor comments and add admin replies.
        if (path === "/admin/comments" && method === "GET") {
          await ensureAdminCommentAuthorSchema(env);
          const status = url.searchParams.get("status") || "pending";
          if (!["pending","approved","rejected"].includes(status)) return json({ error: "Invalid comment status" }, 400, allowedOrigin);
          const result = await env.DB.prepare(
            "SELECT c.id, c.visitor_name, c.comment_text, c.admin_reply, c.admin_authored, c.status, c.created_at, p.title AS post_title, p.slug AS post_slug FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.status = ? ORDER BY c.created_at ASC"
          ).bind(status).all();
          return json({ comments: result.results || [] }, 200, allowedOrigin);
        }
        const commentMatch = path.match(/^\/admin\/comments\/(\d+)$/);
        if (commentMatch && method === "PATCH") {
          await ensureAdminCommentAuthorSchema(env);
          const data = await readJson(request);
          const id = Number(commentMatch[1]);
          if (typeof data?.comment_text === "string") {
            const comment = data.comment_text.trim();
            if (!comment || comment.length > 2000) return json({ error: "Comment must contain 1 to 2000 characters" }, 400, allowedOrigin);
            const existing = await env.DB.prepare("SELECT admin_authored FROM comments WHERE id = ?").bind(id).first();
            if (!existing) return json({ error: "Comment not found" }, 404, allowedOrigin);
            if (Number(existing.admin_authored) !== 1) return json({ error: "Only comments created directly by the administrator can be edited here" }, 403, allowedOrigin);
            await env.DB.prepare("UPDATE comments SET comment_text = ? WHERE id = ?").bind(comment, id).run();
            return json({ success: true, id, comment_text: comment }, 200, allowedOrigin);
          }
          if (typeof data?.reply === "string") {
            const reply = data.reply.trim();
            if (!reply || reply.length > 2000) return json({ error: "Reply must contain 1 to 2000 characters" }, 400, allowedOrigin);
            const result = await env.DB.prepare("UPDATE comments SET admin_reply = ? WHERE id = ?").bind(reply, id).run();
            if (!result.meta.changes) return json({ error: "Comment not found" }, 404, allowedOrigin);
            return json({ success: true, id, reply }, 200, allowedOrigin);
          }
          const status = data?.status;
          if (!["approved","rejected"].includes(status)) return json({ error: "Status must be approved or rejected" }, 400, allowedOrigin);
          const result = await env.DB.prepare("UPDATE comments SET status = ? WHERE id = ?").bind(status, id).run();
          if (!result.meta.changes) return json({ error: "Comment not found" }, 404, allowedOrigin);
          return json({ success: true, id, status }, 200, allowedOrigin);
        }
        return json({ error: "Admin route not found" }, 404, allowedOrigin);
      }

      // Public endpoints

      // PUBLIC QUIZ: availability, name-based attempt start, and score submission.
      if (path === "/quiz/current" && method === "GET") {
        await ensureQuizSchema(env);
        const week_start=quizWeekStart();
        const quiz=await env.DB.prepare("SELECT id FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(week_start).first();
        return json({available:!!quiz,week_start,window_open:quizWindowOpen(),duration_minutes:25},200,allowedOrigin);
      }
      if (path === "/quiz/start" && method === "POST") {
        await ensureQuizSchema(env);
        if(!quizWindowOpen())return json({error:"The weekly quiz is open only on Sunday from 8:00 PM to 10:00 PM IST."},403,allowedOrigin);
        const week_start=quizWeekStart(), quiz=await env.DB.prepare("SELECT id,questions_json FROM weekly_quizzes WHERE week_start=? AND status='published'").bind(week_start).first();
        if(!quiz)return json({error:"This week's quiz is not published yet."},404,allowedOrigin);
        const data=await readJson(request), name=String(data?.name||"").trim().replace(/\s+/g," "), nameKey=name.toLocaleLowerCase("en");
        if(!name||name.length>60)return json({error:"Please enter your name (maximum 60 characters)."},400,allowedOrigin);
        const questions=JSON.parse(quiz.questions_json); if(!validQuizQuestions(questions))return json({error:"Quiz questions are not configured correctly."},500,allowedOrigin);
        const prior=await env.DB.prepare("SELECT id FROM quiz_attempts WHERE quiz_id=? AND name_key=?").bind(quiz.id,nameKey).first();
        if(prior)return json({error:"An attempt has already been registered with this name for this week's quiz."},409,allowedOrigin);
        const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const token=hex(bytes),tokenHash=await sha256(token),now=Date.now(),expires=now+1500000;
        const result=await env.DB.prepare("INSERT INTO quiz_attempts (quiz_id,participant_name,name_key,token_hash,started_at,expires_at) VALUES (?,?,?,?,?,?)").bind(quiz.id,name,nameKey,tokenHash,now,expires).run();
        return json({attempt_id:result.meta.last_row_id,token,expires_at:expires,questions:questions.map(({en,te,options})=>({en,te,options}))},201,allowedOrigin);
      }
      if (path === "/quiz/submit" && method === "POST") {
        await ensureQuizSchema(env);
        const data=await readJson(request), id=Number(data?.attempt_id), token=String(data?.token||"");
        if(!Number.isInteger(id)||id<1||!/^([a-f0-9]{64})$/i.test(token))return json({error:"Invalid quiz attempt."},400,allowedOrigin);
        const tokenHash=await sha256(token), attempt=await env.DB.prepare("SELECT a.*,q.questions_json FROM quiz_attempts a JOIN weekly_quizzes q ON q.id=a.quiz_id WHERE a.id=? AND a.token_hash=?").bind(id,tokenHash).first();
        if(!attempt)return json({error:"Quiz attempt not found."},404,allowedOrigin);
        if(attempt.submitted_at)return json({success:true,score:attempt.score,total:25,already_submitted:true},200,allowedOrigin);
        const questions=JSON.parse(attempt.questions_json), answers=Array.isArray(data?.answers)?data.answers.slice(0,25):[];
        if(Date.now()<Number(attempt.expires_at)&&answers.length!==25)return json({error:"Please answer all 25 questions before submitting."},400,allowedOrigin);
        const score=questions.reduce((n,q,i)=>n+(Number(answers[i])===q.answer?1:0),0);
        await env.DB.prepare("UPDATE quiz_attempts SET submitted_at=?,score=?,answers_json=? WHERE id=? AND submitted_at IS NULL").bind(Date.now(),score,JSON.stringify(answers),id).run();
        return json({success:true,score,total:25},200,allowedOrigin);
      }
      // PUBLIC POSTS: category-filtered published posts only.
      if (path === "/posts" && method === "GET") {
        const category = url.searchParams.get("category");
        // Never fall back to all posts when a category filter is supplied but invalid.
        // This prevents category-specific pages (including the homepage News feed)
        // from accidentally exposing unrelated posts such as Nifty updates.
        if (category && !validCategory(category)) {
          return json({ error: "Invalid post category" }, 400, allowedOrigin);
        }
        if (category === "news") await ensurePibNewsSchema(env);
        const query = category === "news"
          ? "SELECT p.id, p.slug, p.title, p.body, p.category, p.parent_post_id, p.created_at, p.updated_at, r.title_te, r.body_te FROM posts p LEFT JOIN pib_news_registry r ON r.post_id = p.id WHERE p.status = 'published' AND p.category = 'news' ORDER BY p.created_at DESC"
          : category
            ? "SELECT id, slug, title, body, category, parent_post_id, created_at, updated_at FROM posts WHERE status = 'published' AND category = ? ORDER BY created_at DESC"
            : "SELECT id, slug, title, body, category, parent_post_id, created_at, updated_at FROM posts WHERE status = 'published' ORDER BY created_at DESC";
        const result = category && category !== "news"
          ? await env.DB.prepare(query).bind(category).all()
          : await env.DB.prepare(query).all();
        return json({ posts: result.results || [] }, 200, allowedOrigin);
      }
      // PUBLIC ARTICLE: one post plus its published continuation posts.
      if (path.startsWith("/posts/") && method === "GET") {
        const slug = decodeURIComponent(path.slice(7));
        if (slug.startsWith("pib-")) await ensurePibNewsSchema(env);
        const post = slug.startsWith("pib-")
          ? await env.DB.prepare("SELECT p.id, p.slug, p.title, p.body, p.category, p.parent_post_id, p.created_at, p.updated_at, r.title_te, r.body_te FROM posts p LEFT JOIN pib_news_registry r ON r.post_id = p.id WHERE p.slug = ? AND p.status = 'published'").bind(slug).first()
          : await env.DB.prepare("SELECT id, slug, title, body, category, parent_post_id, created_at, updated_at FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
        if (!post) return json({ error: "Post not found" }, 404, allowedOrigin);
        const followups = await env.DB.prepare("SELECT id, slug, title, body, category, created_at, updated_at FROM posts WHERE parent_post_id = ? AND status = 'published' ORDER BY created_at ASC").bind(post.id).all();
        return json({ post, followups: followups.results || [] }, 200, allowedOrigin);
      }
      // ============================================================
      // PUBLIC FOLLOWERS AND NOTIFICATIONS
      // Visitor follows are anonymous: a random browser ID is stored locally by the site.
      if (path === "/follow" && method === "POST") {
        const data = await readJson(request);
        const browserId = String(data?.browser_id || "");
        const categories = Array.isArray(data?.categories)
          ? [...new Set(data.categories.filter(validCategory))].slice(0, 8)
          : [];
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        if (!categories.length) return json({ error: "Choose at least one category to follow" }, 400, allowedOrigin);
        await env.DB.prepare(
          "INSERT INTO site_followers (browser_id, categories) VALUES (?, ?) ON CONFLICT(browser_id) DO UPDATE SET categories = excluded.categories, updated_at = CURRENT_TIMESTAMP"
        ).bind(browserId, JSON.stringify(categories)).run();
        return json({ success: true, categories }, 201, allowedOrigin);
      }
      if (path === "/follow" && method === "GET") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        const follower = await env.DB.prepare(
          "SELECT categories FROM site_followers WHERE browser_id = ?"
        ).bind(browserId).first();
        let categories = [];
        try { categories = JSON.parse(follower?.categories || "[]"); } catch {}
        return json({ following: categories.length > 0, categories }, 200, allowedOrigin);
      }
      if (path === "/follow" && method === "DELETE") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        await env.DB.prepare("DELETE FROM site_followers WHERE browser_id = ?").bind(browserId).run();
        return json({ success: true }, 200, allowedOrigin);
      }
      if (path === "/notifications" && method === "GET") {
        const browserId = String(url.searchParams.get("browser_id") || "");
        if (!/^[a-f0-9-]{36}$/i.test(browserId)) return json({ error: "Invalid browser ID" }, 400, allowedOrigin);
        const follower = await env.DB.prepare(
          "SELECT categories FROM site_followers WHERE browser_id = ?"
        ).bind(browserId).first();
        let categories = [];
        try { categories = JSON.parse(follower?.categories || "[]").filter(validCategory); } catch {}
        if (!categories.length) return json({ notifications: [] }, 200, allowedOrigin);
        const since = String(url.searchParams.get("since") || "1970-01-01T00:00:00Z");
        if (since.length > 40 || Number.isNaN(Date.parse(since))) return json({ error: "Invalid notification cursor" }, 400, allowedOrigin);
        const placeholders = categories.map(() => "?").join(",");
        const result = await env.DB.prepare(
          "SELECT id, slug, title, category, created_at FROM posts WHERE status = 'published' AND category IN (" + placeholders + ") AND datetime(created_at) > datetime(?) ORDER BY created_at ASC LIMIT 20"
        ).bind(...categories, since).all();
        return json({ notifications: result.results || [] }, 200, allowedOrigin);
      }

      // PUBLIC COMMENTS: visitors can read approved comments and submit new ones for review.
      if (path === "/comments" && method === "GET") {
        const slug = url.searchParams.get("post");
        if (!slug) return json({ error: "Post slug is required" }, 400, allowedOrigin);
        const result = await env.DB.prepare(
          "SELECT c.id, c.visitor_name, c.comment_text, c.admin_reply, c.created_at FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.slug = ? AND p.status = 'published' AND c.status = 'approved' ORDER BY c.created_at ASC"
        ).bind(slug).all();
        return json({ comments: result.results || [] }, 200, allowedOrigin);
      }
      if (path === "/comments" && method === "POST") {
        const data = await readJson(request);
        const slug = String(data?.post_slug || "").trim();
        const name = String(data?.visitor_name || "").trim();
        const comment = String(data?.comment_text || "").trim();
        const honeypot = String(data?.website || "").trim();
        if (honeypot) return json({ success: true, message: "Comment submitted for review" }, 201, allowedOrigin);
        if (!slug || !name || !comment) return json({ error: "Post, name and comment are required" }, 400, allowedOrigin);
        if (name.length > 60 || comment.length > 2000) return json({ error: "Name or comment is too long" }, 400, allowedOrigin);
        const post = await env.DB.prepare("SELECT id FROM posts WHERE slug = ? AND status = 'published'").bind(slug).first();
        if (!post) return json({ error: "Post not found" }, 404, allowedOrigin);
        const recent = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM comments WHERE post_id = ? AND visitor_name = ? AND created_at >= datetime('now', '-10 minutes')"
        ).bind(post.id, name).first();
        if (Number(recent?.total || 0) >= 5) return json({ error: "Too many comments from this name on this post. Please wait before trying again." }, 429, allowedOrigin);
        const duplicate = await env.DB.prepare(
          "SELECT id FROM comments WHERE post_id = ? AND visitor_name = ? AND comment_text = ? AND created_at >= datetime('now', '-2 minutes') LIMIT 1"
        ).bind(post.id, name, comment).first();
        if (duplicate) return json({ error: "This comment was already submitted. Please wait for review." }, 429, allowedOrigin);
        const result = await env.DB.prepare("INSERT INTO comments (post_id, visitor_name, comment_text, status) VALUES (?, ?, ?, 'pending')").bind(post.id, name, comment).run();
        return json({ success: true, message: "Comment submitted for review", id: result.meta.last_row_id }, 201, allowedOrigin);
      }
      return json({ error: "Route not found" }, 404, allowedOrigin);
    } catch (error) {
      console.error("Worker error:", error);
      return json({ error: errorMessage(error) }, 500, allowedOrigin);
    }
  }
};