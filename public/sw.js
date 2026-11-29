const CACHE = "microstore-dev";
const CORE = [];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith("microstore-") && key !== CACHE);
    // Keep the last release's hashed chunks for tabs opened before this deployment.
    await Promise.all(old.slice(0, -1).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || !CORE.length) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await (await caches.open(CACHE)).match("/offline-shell.html")) || Response.error()));
  } else if (CORE.includes(url.pathname) || url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => (await (await caches.open(CACHE)).match(request)) || (url.pathname.startsWith("/assets/") && await caches.match(request)) || fetch(request))());
  }
});
