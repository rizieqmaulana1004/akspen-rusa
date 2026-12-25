// frontend/lib/scraperDeterrent.ts — polite scraper deterrent.
//
// Three layers, all deterrents only (the real protection stays
// server-side: login-to-read, paywall, throttling, abuse review):
//   1. An HTML comment at the top of every document (ID + EN).
//   2. A big, professional console warning when DevTools opens.
//   3. A lightweight DevTools-open heuristic (window size delta);
//      on detection the console warning shows and a signal rides
//      the existing anti-abuse header path (flag + evidence for
//      admin review, never an automatic ban).
//
// The heuristic never blocks reading and is skipped in Studio and
// the admin console, so legitimate writers/staff are not punished.

import { stripLocalePrefix } from "./locale.ts";

export const SCRAPER_NOTICE_HTML = `<!--
  Novelovia — Pemberitahuan untuk scraper / Notice to scrapers

  Konten di Novelovia adalah karya para penulisnya. Dilarang
  mengambil, menyalin, atau menerbitkan ulang bab, sinopsis,
  sampul, dan konten lain tanpa izin tertulis dari penulis dan
  Novelovia. Akses otomatis (scraping, crawling massal, bot)
  tanpa izin dilarang dan aktivitasnya dicatat untuk peninjauan
  anti-abuse. Temukan pelanggaran? Laporkan lewat tombol
  Laporkan di halaman novel.

  Content on Novelovia belongs to its writers. Do not scrape,
  copy, or republish chapters, synopses, covers, or other
  content without written permission from the writer and
  Novelovia. Unauthorized automated access (scraping, bulk
  crawling, bots) is prohibited and is logged for anti-abuse
  review. Found a violation? Report it with the Report button
  on the novel page.
-->`;

export const CONSOLE_WARNING_TITLE = "NOVELOVIA — PERINGATAN / WARNING";

export const CONSOLE_WARNING_BODY = [
  "Menyalin bab atau konten Novelovia tanpa izin penulis adalah pelanggaran hak cipta.",
  "Copying Novelovia chapters or content without the writer's permission is a copyright violation.",
  "Aktivitas akses otomatis dicatat untuk peninjauan anti-abuse. / Automated access is logged for anti-abuse review.",
].join("\n");

/**
 * DevTools docked to the window shrinks the inner viewport while
 * the outer size stays. A large delta on either axis is the
 * classic signal. Threshold is generous so browser chrome,
 * sidebars, and zoom do not false-positive on ordinary readers.
 */
export const DEVTOOLS_DELTA_THRESHOLD = 170;

export function isDevToolsLikelyOpen(dimensions: {
  outerWidth: number;
  innerWidth: number;
  outerHeight: number;
  innerHeight: number;
}): boolean {
  const widthDelta = dimensions.outerWidth - dimensions.innerWidth;
  const heightDelta = dimensions.outerHeight - dimensions.innerHeight;
  return (
    widthDelta > DEVTOOLS_DELTA_THRESHOLD ||
    heightDelta > DEVTOOLS_DELTA_THRESHOLD
  );
}

/**
 * Where the detector runs: public reading surfaces only. Studio
 * (writers editing their own work) and the admin console are
 * exempt so legitimate creators/staff are never flagged for
 * having DevTools open while they work.
 */
export function shouldRunDeterrent(rawPathname: string): boolean {
  const pathname = stripLocalePrefix(rawPathname);
  return !(
    pathname === "/studio" ||
    pathname.startsWith("/studio/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}
