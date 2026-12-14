// Neti Bharatam service worker: lets visitors open pages they have already
// seen when the network is down, and lets the site be installed as an app.
//
// Safety rules (keep these when editing):
// - Only same-origin GET requests are handled. Calls to the API Worker
//   (workers.dev) are never intercepted, cached or repeated, so Worker
//   requests and D1 reads are exactly the same as without this file.
// - Everything is network-first: while online, visitors always get the
//   latest deploy. A saved copy is used only when the network fails, so a
//   stale or broken page is never served to an online visitor.
// - /admin is never handled.
// - Change VERSION to throw away every saved copy on the next visit.
// Emergency off switch: replace this file's contents with
//   self.addEventListener("install",()=>self.skipWaiting());
//   self.addEventListener("activate",e=>e.waitUntil(self.registration.unregister()));
const VERSION = "nb-2026-12-14";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll([OFFLINE_URL, "/styles.css", "/reader.css", "/assets/netibharatam-logo.webp"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/admin")) return;
  event.respondWith(
    fetch(request).then(response => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        event.waitUntil(caches.open(VERSION).then(cache => cache.put(request, copy)).catch(() => {}));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request, { ignoreSearch: request.mode === "navigate" });
      if (cached) return cached;
      if (request.mode === "navigate") return (await caches.match(OFFLINE_URL)) || Response.error();
      return Response.error();
    })
  );
});
