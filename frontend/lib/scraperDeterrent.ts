// frontend/lib/scraperDeterrent.ts — peringatan anti-copas AKSPEN RUSA.
//
// Tiga lapis, semuanya hanya peringatan (perlindungan sungguhan
// tetap di sisi server: login untuk membaca, pembatasan laju,
// peninjauan penyalahgunaan):
//   1. Komentar HTML di awal setiap dokumen, bahasa Indonesia.
//   2. Peringatan besar dan jelas di console, dicetak sekali saat
//      halaman publik dibuka (DevTools terpisah/emulasi perangkat
//      tidak mengubah selisih ukuran jendela, jadi tidak menunggu
//      deteksi).
//   3. Deteksi ringan DevTools terbuka (selisih ukuran jendela);
//      saat terdeteksi, sinyalnya ikut jalur header anti-abuse
//      yang sudah ada (tanda + bukti untuk peninjauan admin,
//      bukan larangan otomatis).
//
// Deteksi ini tidak pernah memblokir membaca dan dilewati di
// Studio Sastra serta halaman admin, supaya penulis dan pengelola
// yang bekerja wajar tidak ikut terkena.

import { stripLocalePrefix } from "./locale.ts";

export const SCRAPER_NOTICE_HTML = `<!--
  PERINGATAN AKSPEN RUSA

  Materi dan novel di AKSPEN RUSA adalah karya para penulis dan
  pengelolanya. Dilarang menyalin, mengambil, atau menerbitkan
  ulang materi, bab novel, sinopsis, sampul, dan konten lain
  tanpa izin tertulis dari penulis dan pengelola AKSPEN RUSA.
  Akses otomatis (scraping, crawling massal, bot) tanpa izin
  dilarang, dan aktivitasnya dicatat untuk peninjauan admin.
  Menemukan pelanggaran? Laporkan kepada admin AKSPEN RUSA.
-->`;

export const CONSOLE_WARNING_TITLE = "PERINGATAN AKSPEN RUSA";

export const CONSOLE_WARNING_BODY = [
  "Dilarang menyalin materi atau novel AKSPEN RUSA tanpa izin. Menyalin tanpa izin adalah pelanggaran hak cipta penulis dan pengelola.",
  "Akses otomatis tanpa izin, termasuk scraping dan crawling massal, dilarang dan aktivitasnya dicatat untuk peninjauan admin.",
  "Silakan baca langsung di AKSPEN RUSA ya.",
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
