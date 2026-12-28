// Mobile bottom navigation visibility (mobile-first audit,
// 2026-12-17). Phones/tablets below lg get an app-like bottom bar
// with the four reader destinations (Beranda, Komunitas, Event,
// Perpustakaan — Rizieq, 2026-12-19); desktop keeps the inline top
// nav, so the bar must never render there (the component also
// carries lg:hidden — this helper decides route/account fit).
//
// Staff get the same bar as members (AKSPEN, 2026-12-25), with
// the Admin entry added by AppShell. The bar stays out of
// surfaces that already own the bottom edge:
//   - /admin/* sub-pages: AdminShell has its own phone bottom
//     bar there. The main /admin panel keeps the ordinary pill
//     (Beranda/Materi/Novel/Event/Admin) so staff are never
//     locked out of the normal platform on phones (Rizieq,
//     2026-12-25: "admin belum bisa akses pf normal").
//   - reader chapters: the reader's sticky control bar (chapter
//     list / comfort / next chapter) owns the thumb zone there.
//   - /chat: the chat card is viewport-height with its composer
//     at the bottom; a nav bar would cover it.
//   - auth pages: focused screens, no app chrome competing with
//     the form (and the keyboard).
//   - Studio Sastra (/studio/writer*): satu halaman, nav
//     memakai bawaan home (Rizieq, 2026-12-26) — pill global
//     tampil di sana seperti Beranda.
// The writing editor never reaches this helper: AppShell renders
// it outside the shell entirely.
import { stripLocalePrefix } from "./locale.ts";

/** Reader chapter route: /novel/<slug>/chapter/<number>. */
export function isReaderChapterPath(pathname: string): boolean {
  return /^\/novel\/[^/]+\/chapter\/[^/]+\/?$/.test(
    stripLocalePrefix(pathname),
  );
}

/**
 * Reader materi route: /materi/<slug>/baca (satu artikel utuh).
 * Route lama /bagian/<number> redirect ke sana, tetap dihitung
 * reader supaya bottom nav tidak dobel selama redirect.
 */
export function isMateriReaderPath(pathname: string): boolean {
  return /^\/materi\/[^/]+\/(?:baca|bagian\/[^/]+)\/?$/.test(
    stripLocalePrefix(pathname),
  );
}

const AUTH_PATHS = new Set([
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
]);

export function shouldShowMobileBottomNav(
  pathname: string | null | undefined,
): boolean {
  if (!pathname) return false;
  pathname = stripLocalePrefix(pathname);
  if (pathname.startsWith("/admin/")) return false;
  if (isReaderChapterPath(pathname)) return false;
  // Reader materi: bar pill Aa/Selesai
  // memegang zona jempol, sama seperti reader bab novel.
  if (isMateriReaderPath(pathname)) return false;
  // Area Studio: pill global tampil di gerbang /studio, Studio
  // Sastra satu halaman /studio/writer*, daftar karya
  // /studio/novels*, dan /studio/materi* (nav bawaan home,
  // Rizieq 2026-12-26). Editor nulis (/studio/write*)
  // full-screen dan rute studio lama lain tetap tanpa pill.
  if (pathname === "/studio" || pathname.startsWith("/studio/")) {
    return (
      pathname === "/studio" ||
      pathname === "/studio/writer" ||
      pathname.startsWith("/studio/writer/") ||
      pathname === "/studio/novels" ||
      pathname.startsWith("/studio/novels/") ||
      pathname === "/studio/materi" ||
      pathname.startsWith("/studio/materi/")
    );
  }
  // Tanya AI full layar kayak WhatsApp: composer chat memegang
  // zona jempol, bottom nav tidak tampil (Rizieq, 2026-12-26).
  if (pathname === "/tools/tanya-ai") return false;
  // Tentang Kami punya navbar sendiri (logo + Home/Visi &
  // Misi/Admin/Explore), bottom nav utama jangan dobel.
  if (pathname === "/tentang" || pathname.startsWith("/tentang/")) return false;
  if (AUTH_PATHS.has(pathname)) return false;
  return true;
}
