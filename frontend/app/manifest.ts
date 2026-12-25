import type { MetadataRoute } from "next";

// PWA manifest: Novelovia installable to the home screen. The
// service worker (public/sw.js) caches ONLY the app shell and
// static assets — never API responses or chapter content, so the
// paywall and anti-scraping posture are unchanged offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Novelovia",
    short_name: "Novelovia",
    description:
      "Tulis ceritamu dan temukan duniamu.",
    // "/" redirects to the preferred locale (middleware).
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#111113",
    lang: "id",
    icons: [
      {
        src: "/pwa-icon/192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-icon/512",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-icon/512",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Perpustakaan", url: "/id/library" },
      { name: "Jelajahi", url: "/id/jelajahi" },
    ],
  };
}
