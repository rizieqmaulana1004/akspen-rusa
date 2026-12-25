// Mobile bottom navigation visibility (mobile-first audit,
// 2026-12-17). Phones/tablets below lg get an app-like bottom bar
// with the four reader destinations (Beranda, Komunitas, Event,
// Perpustakaan — Rizieq, 2026-12-19); desktop keeps the inline top
// nav, so the bar must never render there (the component also
// carries lg:hidden — this helper decides route/account fit).
//
// The bar stays out of surfaces that already own the bottom edge:
//   - staff accounts: console-only, AdminShell has its own phone
//     bottom bar; the ordinary nav must never appear for them.
//   - /admin: same bar, and hiding by path also covers the brief
//     session-loading window before the staff role is known.
//   - reader chapters: the reader's sticky control bar (chapter
//     list / comfort / next chapter) owns the thumb zone there.
//   - /chat: the chat card is viewport-height with its composer
//     at the bottom; a nav bar would cover it.
//   - auth pages: focused screens, no app chrome competing with
//     the form (and the keyboard).
// The writing editor never reaches this helper: AppShell renders
// it outside the shell entirely.
import { stripLocalePrefix } from "./locale.ts";

/** Reader chapter route: /novel/<slug>/chapter/<number>. */
export function isReaderChapterPath(pathname: string): boolean {
  return /^\/novel\/[^/]+\/chapter\/[^/]+\/?$/.test(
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
  isStaff: boolean,
): boolean {
  if (!pathname || isStaff) return false;
  pathname = stripLocalePrefix(pathname);
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return false;
  if (isReaderChapterPath(pathname)) return false;
  if (pathname === "/chat" || pathname.startsWith("/chat/")) return false;
  // Seluruh area Studio tanpa bottom nav pembaca (audit
  // 2026-12-24): Studio peran punya floating pill sendiri
  // (Beranda · Karya/Pekerjaan · + · Statistik · Penawaran),
  // dan gerbang /studio + /studio/novels* dulu tetap menampilkan
  // pill pembaca tanpa tab aktif — nav yang tidak menunjuk ke
  // mana pun di halaman itu.
  if (pathname === "/studio" || pathname.startsWith("/studio/"))
    return false;
  if (AUTH_PATHS.has(pathname)) return false;
  return true;
}
