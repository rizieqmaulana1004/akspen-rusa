import type { MetadataRoute } from "next";

// PWA manifest: AKSPEN RUSA installable to the home screen. The
// service worker (public/sw.js) caches ONLY the app shell and
// static assets — never API responses or chapter content, so the
// paywall and anti-scraping posture are unchanged offline.
//
// Installability notes (Chrome Android "aplikasi tidak dapat
// diinstal", 2026-12-27): explicit `id` so the installed app
// identity is stable even if start_url ever changes, white
// background_color matching theme_color for the native splash
// (no navy block; the in-page splash is 70% glass + blur
// following the theme, see components/PwaSplash.tsx), and
// maskable icons at BOTH 192 and 512 (some Android launchers
// only accept the 192 maskable for the adaptive icon).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "AKSPEN RUSA",
    short_name: "AKSPEN RUSA",
    description:
      "AKSPEN RUSA, Komunitas Aksara Pena Seluruh Indonesia: belajar menulis dan bahasa lewat materi, tools belajar, praktik, dan Studio Sastra.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    lang: "id",
    icons: [
      {
        src: "/pwa-icon/192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-icon/192",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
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
      {
        name: "Materi",
        url: "/materi",
        icons: [{ src: "/pwa-icon/192", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Tools Belajar",
        url: "/tools",
        icons: [{ src: "/pwa-icon/192", sizes: "192x192", type: "image/png" }],
      },
    ],
  };
}
