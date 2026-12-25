// frontend/lib/adminRoutes.ts — canonical admin console routes
// (audit UI konsistensi 2026-12-16): every console section is a
// real route /admin/<section>; the inbox lives at /admin itself.
// The three legacy URL schemes (/admin?section=…,
// /admin/operations?section=…, /admin/operations) redirect here
// so old bookmarks and audit links keep working. "overview" is
// merged into the inbox (its counters render there), so it
// redirects to /admin instead of being a fifth stacked page.
// Pure module: node --test covers the mapping.

import { stripLocalePrefix } from "./locale.ts";

export const ADMIN_SECTIONS = [
  "dashboard",
  "chat",
  "monitoring",
  "reports",
  "disputes",
  "holds",
  "moderation",
  "post-reports",
  "anti-abuse",
  "plagiarism",
  "taxonomy",
  "hero",
  "home",
  "events",
  "integrations",
  "admins",
  "users",
  "audit",
] as const;

export type AdminSectionKey = (typeof ADMIN_SECTIONS)[number];

/** Sections served by the operations client (reports/disputes/…). */
export const ADMIN_OPERATIONS_SECTIONS: AdminSectionKey[] = [
  "reports",
  "disputes",
  "holds",
  "audit",
];

export function isAdminSection(value: string): value is AdminSectionKey {
  return (ADMIN_SECTIONS as readonly string[]).includes(value);
}

/** Canonical href for a section; the inbox is /admin itself. */
export function adminSectionHref(section: AdminSectionKey): string {
  return section === "dashboard" ? "/admin" : `/admin/${section}`;
}

/**
 * Legacy URL -> canonical route, or null when the URL is already
 * canonical (or not an admin section URL at all). Extra query
 * params survive the redirect; `section` itself is consumed.
 */
export function legacyAdminRedirect(
  rawPathname: string,
  search: string,
): string | null {
  const pathname = stripLocalePrefix(rawPathname);
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  const section = params.get("section");
  if (pathname !== "/admin" && pathname !== "/admin/operations") {
    return null;
  }
  if (!section) {
    // Bare /admin/operations was the overview page; the inbox
    // absorbed it.
    return pathname === "/admin/operations" ? "/admin" : null;
  }
  params.delete("section");
  const rest = params.toString();
  const suffix = rest ? `?${rest}` : "";
  if (section === "overview" || section === "dashboard") {
    return `/admin${suffix}`;
  }
  if (section === "coin-events" || section === "events") {
    // Event dihapus total (Rizieq, 2026-12-26).
    return `/admin${suffix}`;
  }
  if (isAdminSection(section)) {
    return `${adminSectionHref(section)}${suffix}`;
  }
  // Unknown legacy section: land on the inbox, never a dead page.
  return `/admin${suffix}`;
}
