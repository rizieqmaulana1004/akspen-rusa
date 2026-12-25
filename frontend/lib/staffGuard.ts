// Route guard for guests (audit HP Melfisa, head 69572c8, P1-4):
// guests on protected routes get a real redirect to
// /login?next=… instead of an inline gate card under a
// half-rendered shell. Public routes (catalogue, novel detail,
// marketplace list, public profiles, the reader's own login card)
// are NOT redirected. All of Studio — the gateway included — is
// protected (audit 2026-12-24): a guest used to see the gateway
// explanation at /studio but a login redirect from /studio/*, two
// different answers for one area.
//
// Staff (admin/super_admin) are members like everyone else in
// AKSPEN RUSA (Rizieq, 2026-12-25): they read, write in Studio
// Penulis, and use the whole ordinary surface. The Novelovia
// console-only staff redirect is revoked — /admin stays guarded
// by AdminGuard + the API, and that is the only staff-only door.
import { stripLocalePrefix } from "./locale.ts";

/** Routes that require a signed-in account. */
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

export type RouteGuardAction = { kind: "guest-redirect"; to: string } | null;

/**
 * Decide the guard for a resolved session. `role` is the signed-in
 * user's role, or null/undefined for a guest. `search` is the
 * current query string (with or without "?") so a guest returns to
 * exactly where they were headed after login. Signed-in accounts
 * — staff included — are never redirected by this guard.
 */
export function routeGuardAction(
  role: string | null | undefined,
  pathname: string,
  search = "",
  // Public URL to return to after login (locale-prefixed, studio
  // short spelling); defaults to the decision pathname.
  returnPath: string = pathname,
): RouteGuardAction {
  if (!role && isGuestProtectedPath(pathname)) {
    const qs = search && !search.startsWith("?") ? `?${search}` : search;
    return {
      kind: "guest-redirect",
      to: `/login?next=${encodeURIComponent(returnPath + qs)}`,
    };
  }
  return null;
}
