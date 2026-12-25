// AKSPEN RUSA service worker — app shell only.
//
// SECURITY POSTURE (do not weaken): chapter content, API responses,
// auth, and anything under /api/ are NEVER cached. Offline chapter
// reading would hand scrapers a persistent copy of paid text and
// break the server-side paywall, so the cache holds only the
// offline page and immutable static assets (/_next/static/, icons).
// Navigations are network-first; offline they fall back to /offline.

// Bump on shell changes: activate() deletes every older cache, so
// a tab from a previous deploy cannot keep serving stale assets.
const CACHE = "novelovia-shell-v2";
const SHELL = ["/offline", "/icon.svg", "/pwa-icon/192", "/pwa-icon/512"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // API and uploads: network only, never cached, never intercepted
  // beyond passing through (returning early = default fetch).
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) {
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE);
        const offline = await cache.match("/offline");
        return offline || Response.error();
      }),
    );
    return;
  }

  // Immutable build assets + icons: cache-first.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname.startsWith("/pwa-icon/")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});
