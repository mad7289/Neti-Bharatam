// Opens every public page in headless Chromium with a mocked API and fails on
// any JavaScript error. Run: npm i --no-save playwright && npx playwright install chromium && node tests/smoke.mjs
import { chromium } from "playwright";
import http from "node:http";
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };
const server = http.createServer((req, res) => {
  let path = decodeURIComponent(req.url.split("?")[0]);
  if (path === "/") path = "/index.html";
  const file = join(root, path);
  if (!existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404, { "content-type": types[".html"] }); res.end(readFileSync(join(root, "404.html"))); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }); res.end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

const now = new Date().toISOString().replace("T", " ").slice(0, 19);
const posts = Array.from({ length: 8 }, (_, i) => ({ id: 100 - i, slug: "pib-test-" + i, title: "Test headline " + i, body: "First line.\n**Bold** line.", category: "news", created_at: now, updated_at: now }));
async function mockApi(route) {
  const url = new URL(route.request().url());
  if (!url.hostname.endsWith("workers.dev")) return route.fulfill({ status: 200, body: "" });
  if (url.pathname === "/posts") return route.fulfill({ json: { posts: posts.map(p => ({ ...p, category: url.searchParams.get("category") || "news" })) } });
  if (url.pathname.startsWith("/posts/")) return route.fulfill({ json: { post: posts[0], followups: [] } });
  if (url.pathname === "/live-feed") return route.fulfill({ json: { enabled: true, prices: { uae_24k_aed_g: 500, uae_22k_aed_g: 458, bitcoin_usd: 90000, gold_usd_oz: 4000 }, data_state: { status: "fresh" } } });
  if (url.pathname === "/crude-oil-prices") return route.fulfill({ json: { international_usd: 77.89, mcx_inr: 7188, mcx_expiry: "18DEC2026" } });
  if (url.pathname === "/comments") return route.fulfill({ json: { comments: [] } });
  if (url.pathname === "/translate") return route.fulfill({ json: { translations: [] } });
  return route.fulfill({ json: {} });
}

const pages = readdirSync(root).filter(f => f.endsWith(".html") && f !== "admin.html").map(f => f === "news-article.html" ? f + "?slug=pib-test-1" : f);
const browser = await chromium.launch();
let failed = 0;
for (const viewport of [{ width: 1366, height: 900 }, { width: 375, height: 812 }]) {
  const context = await browser.newContext({ viewport });
  await context.route(/^https?:\/\/(?!localhost)/, mockApi);
  for (const pageName of pages) {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base + pageName, { waitUntil: "networkidle" });
    const footerHidden = await page.evaluate(() => document.querySelector(".site-footer")?.hidden === true);
    if (footerHidden) errors.push("footer is hidden");
    if (pageName === "index.html") {
      const internationalPrice = await page.locator("#liveInternationalCrudePrice").textContent();
      const mcxPrice = await page.locator("#liveMcxCrudePrice").textContent();
      if (!internationalPrice || !internationalPrice.includes("77.89")) errors.push("Moneycontrol international crude quote did not render");
      if (!mcxPrice || !mcxPrice.includes("7,188")) errors.push("Moneycontrol MCX crude quote did not render");
    }
    if (errors.length) { failed++; console.error(`✗ ${pageName} @${viewport.width}px:`, errors.join(" | ")); }
    else console.log(`✓ ${pageName} @${viewport.width}px`);
    await page.close();
  }
  await context.close();
}
await browser.close();
server.close();
if (failed) process.exit(1);
