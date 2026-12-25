import type { MetadataRoute } from "next";

// PWA manifest: AKSPEN RUSA installable to the home screen. The
// service worker (public/sw.js) caches ONLY the app shell and
// static assets — never API responses or chapter content, so the
// paywall and anti-scraping posture are unchanged offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AKSPEN RUSA",
    short_name: "AKSPEN RUSA",
    description:
      "Komunitas Aksara Pena Seluruh Indonesia.",
    // "/" redirects to the preferred locale (middleware).
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0a2350",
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
      { name: "Materi", url: "/id/materi" },
      { name: "Novel Member", url: "/id/jelajahi" },
    ],
  };
}
