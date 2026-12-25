// Route guards for the two account shapes (audit HP Melfisa,
// head 69572c8, P1-4):
//
// 1. Staff (admin/super_admin) accounts are console-only. The API
//    already answers 403 staff_console_only on the ordinary
//    surface, but the UI used to render that surface anyway —
//    broken shells, raw error codes, and Beli/Absen buttons that
//    only failed after the click. The shell now redirects staff
//    from ordinary routes to /admin (with an explanation banner
//    there) instead of rendering the doomed page at all.
//    The reader chapter route is deliberately EXEMPT: it already
//    shows an honest staff card (sign out & use a reader
//    account) and Maulana/Melfisa judged that correct — keep it.
//    Account/help routes staff legitimately use stay reachable:
//    /admin, /pengaturan (profile security), /panduan, /legal,
//    /docs, and the auth pages.
//
// 2. Guests on protected routes get a real redirect to
//    /login?next=… instead of an inline gate card under a
//    half-rendered shell. Public routes (catalogue, novel
//    detail, marketplace list, public profiles, the reader's
//    own login card) are NOT redirected. All of Studio — the
//    gateway included — is protected (audit 2026-12-24): a guest
//    used to see the gateway explanation at /studio but a login
//    redirect from /studio/*, two different answers for one area.

/** Ordinary reader/creator surface closed to staff accounts. */
import { stripLocalePrefix } from "./locale.ts";

export function isStaffOrdinaryPath(rawPathname: string): boolean {
  const pathname = stripLocalePrefix(rawPathname);
  if (pathname === "/") return true;
  // Reader chapter: honest staff card already — do not redirect.
  if (/^\/novel\/[^/]+\/chapter\/[^/]+$/.test(pathname)) return false;
  return (
    pathname.startsWith("/novel/") ||
    pathname === "/library" ||
    pathname.startsWith("/library/") ||
    pathname === "/coins" ||
    pathname.startsWith("/coins/") ||
    pathname === "/acara" ||
    pathname.startsWith("/acara/") ||
    pathname === "/komunitas" ||
    pathname.startsWith("/komunitas/") ||
    // /chat + /jelajahi were missing (audit 2026-12-24): staff
    // landed in the ordinary shell there and every API call 403'd
    // staff_console_only under a broken page.
    pathname === "/chat" ||
    pathname.startsWith("/chat/") ||
    pathname === "/jelajahi" ||
    pathname.startsWith("/jelajahi/") ||
    pathname === "/studio" ||
    pathname.startsWith("/studio/") ||
    pathname === "/marketplace" ||
    pathname.startsWith("/marketplace/") ||
    pathname === "/contracts" ||
    pathname.startsWith("/contracts/") ||
    // /lists/* (reading-list detail) and the plagiarism-claim
    // page were missing (audit 2026-12-24): staff rendered the
    // ordinary surface there and every API call 403'd. Public
    // list sharing stays guest-readable; staff are console-only.
    pathname === "/lists" ||
    pathname.startsWith("/lists/") ||
    pathname === "/pengaturan/klaim-plagiarisme" ||
    pathname.startsWith("/pengaturan/klaim-plagiarisme/") ||
    pathname.startsWith("/users/") ||
    pathname.startsWith("/@")
  );
}

/** Routes that require a signed-in ordinary account. */
export function isGuestProtectedPath(rawPathname: string): boolean {
  const pathname = stripLocalePrefix(rawPathname);
  return (
    pathname === "/library" ||
    pathname.startsWith("/library/") ||
    pathname === "/coins" ||
    pathname.startsWith("/coins/") ||
    pathname.startsWith("/acara/") ||
    pathname === "/contracts" ||
    pathname.startsWith("/contracts/") ||
    pathname === "/studio" ||
    pathname.startsWith("/studio/") ||
    pathname === "/pengaturan" ||
    pathname.startsWith("/pengaturan/") ||
    pathname === "/marketplace/new" ||
    pathname.startsWith("/marketplace/jobs/")
  );
}

export type RouteGuardAction =
  | { kind: "staff-redirect"; to: string }
  | { kind: "guest-redirect"; to: string }
  | null;

/**
 * Decide the guard for a resolved session. `role` is the signed-in
 * user's role, or null/undefined for a guest. `search` is the
 * current query string (with or without "?") so a guest returns to
 * exactly where they were headed after login.
 */
export function routeGuardAction(
  role: string | null | undefined,
  pathname: string,
  search = "",
  // Public URL to return to after login (locale-prefixed, studio
  // short spelling); defaults to the decision pathname.
  returnPath: string = pathname,
): RouteGuardAction {
  if (role === "admin" || role === "super_admin") {
    if (isStaffOrdinaryPath(pathname)) {
      // The banner flag lets the console explain WHY the staff
      // member landed there instead of silently teleporting them.
      return { kind: "staff-redirect", to: "/admin?staff_redirect=1" };
    }
    return null;
  }
  if (!role && isGuestProtectedPath(pathname)) {
    const qs = search && !search.startsWith("?") ? `?${search}` : search;
    return {
      kind: "guest-redirect",
      to: `/login?next=${encodeURIComponent(returnPath + qs)}`,
    };
  }
  return null;
}
