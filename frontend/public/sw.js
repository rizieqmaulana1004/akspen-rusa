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
const CACHE = "akspen-shell-v5";
const SHELL = ["/offline", "/icon.svg", "/pwa-icon/192", "/pwa-icon/512"];

self.addEventListener("install", (event) => {
  // Per-item caching, NOT cache.addAll: addAll is all-or-nothing,
  // so one flaky request (CDN hiccup, captive portal, slow phone
  // network) failed the whole SW install, the worker went
  // redundant, and Chrome Android reported the app as not
  // installable ("aplikasi tidak dapat diinstal", 2026-12-27).
  // A missing shell item only degrades that one asset; the
  // fetch handler re-caches icons on demand and navigations
  // fall back to an inline offline page if /offline is absent.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.allSettled(SHELL.map((url) => cache.add(url))),
      )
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
        if (offline) return offline;
        // /offline itself failed to cache during install: still
        // answer the navigation with a real 200 page instead of
        // a network error (also keeps Chrome's offline check
        // for installability satisfied).
        return new Response(
          "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<title>AKSPEN RUSA — Offline</title></head>" +
            "<body style=\"font-family:system-ui,sans-serif;background:#0a2350;color:#fff;" +
            "display:grid;place-items:center;min-height:100dvh;margin:0;text-align:center\">" +
            "<main><h1>AKSPEN RUSA</h1><p>Kamu sedang offline. " +
            "Sambungkan internet lalu coba lagi.</p></main></body></html>",
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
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
