// Studio subdomain (Rizieq, 2026-12-19): studio.<domain> is the
// creator gateway with the short writer URL —
// studio.domain.com/writer. Entering Studio is wajib lewat
// subdomain itu: entry links on the root domain point straight
// at studio.<domain>, and the long /studio/* paths (plus the
// short /writer spelling) on the root domain redirect to the
// equivalent short studio URL instead of serving creator pages
// there. AKSPEN RUSA has no other creator roles (2026-12-25):
// /editor, /translator, /illustrator, /voice, /jobs and the
// long /studio/<role>, /marketplace, /contracts spellings are
// not creator paths anymore — they fall through to the branded
// 404 (the inherited route files call notFound()).
// Middleware rewrites the short paths onto the existing app
// routes; nothing is duplicated. The SSO cookie session is
// domain-wide, so crossing root <-> studio never asks for a
// second login.
//
// Reader surfaces opened on the studio host redirect to the same
// path on the root domain (least confusing: reading lives there).
// Auth/chat/coins/settings/guide stay on the studio host so a
// member never has to hop domains mid-work.
//
// Locale prefix (2026-12-24, lib/locale.ts): the public URL is
// /{locale}/... on every host — studio.domain.com/id/writer,
// root /en/novel/<id>, single-origin preview /id/studio/writer.
// The helpers below reason about the path AFTER the prefix
// ("/writer", "/studio/writer"); creatorHref adds the prefix
// back, and middleware strips it before routing.
import {
  DEFAULT_LOCALE,
  localizeHref,
  parseLocalePrefix,
  stripLocalePrefix,
  withLocale,
  type Locale,
} from "./locale.ts";

/**
 * Single-origin preview (Instabox VPS, 2026-12-23): the preview
 * host cannot publish a studio.<host> subdomain, so creator
 * surfaces stay on the same origin under their long /studio/*
 * paths. Opt-in via build env only; production
 * leaves it unset and the studio-subdomain rule is unchanged.
 */
export const STUDIO_SINGLE_ORIGIN =
  process.env.NEXT_PUBLIC_STUDIO_SINGLE_ORIGIN === "1";

export const STUDIO_ROLE_SEGMENTS = ["writer"] as const;

/** Removed Novelovia creator-role segments (AKSPEN, 2026-12-25):
 *  their long /studio/<role> routes answer 404 in place instead
 *  of redirecting anywhere. */
const REMOVED_ROLE_SEGMENTS = new Set([
  "editor",
  "translator",
  "illustrator",
  "voice",
]);

function isRemovedRolePath(pathname: string): boolean {
  if (!pathname.startsWith("/studio/")) return false;
  return REMOVED_ROLE_SEGMENTS.has(
    pathname.slice("/studio/".length).split("/")[0],
  );
}

/** Hostname (no port) is the studio subdomain. */
export function isStudioHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return host.startsWith("studio.") && host.length > "studio.".length;
}

/** Root hostname for a studio hostname (studio.x -> x). */
export function rootHostname(hostname: string): string {
  return isStudioHostname(hostname)
    ? hostname.toLowerCase().slice("studio.".length)
    : hostname.toLowerCase();
}

function firstSegment(pathname: string): string {
  return pathname.split("/").filter(Boolean)[0] ?? "";
}

/**
 * Short studio-host path -> internal app route, or null when the
 * path is not a short creator path.
 *   /            -> /studio          (creator gateway)
 *   /writer...   -> /studio/writer...
 *   /write/...   -> /studio/write/... (writing editor)
 *   /novels...   -> /studio/novels...
 * Removed role/job spellings (/editor, /jobs, ...) map nowhere:
 * they 404 on every host.
 */
export function internalPathForStudioHost(pathname: string): string | null {
  if (pathname === "/" || pathname === "") return "/studio";
  const seg = firstSegment(pathname);
  if (
    (STUDIO_ROLE_SEGMENTS as readonly string[]).includes(seg) ||
    seg === "write" ||
    seg === "novels"
  ) {
    return `/studio${pathname}`;
  }
  return null;
}

/**
 * Internal app route -> short studio-host path. Non-creator paths
 * pass through unchanged.
 *   /studio            -> /
 *   /studio/writer...  -> /writer...
 */
export function shortPathForInternal(pathname: string): string {
  if (pathname === "/studio" || pathname === "/studio/") return "/";
  if (pathname.startsWith("/studio/")) return pathname.slice("/studio".length);
  return pathname;
}

/** Reader surfaces: on the studio host these belong to the root. */
const READER_SEGMENTS = new Set([
  "jelajahi",
  "komunitas",
  "acara",
  "library",
  "novel",
  "users",
  "lists",
]);

export type StudioHostAction =
  | { kind: "next" }
  | { kind: "rewrite"; to: string }
  | { kind: "redirect-short"; to: string }
  | { kind: "redirect-root"; to: string };

/** What middleware should do with a request on the studio host. */
export function studioHostAction(pathname: string): StudioHostAction {
  // Removed role routes 404 in place (their page calls
  // notFound()); never canonicalize them to a short spelling.
  if (isRemovedRolePath(pathname)) return { kind: "next" };
  // Long creator URLs on the studio host canonicalize to short.
  if (pathname === "/studio" || pathname.startsWith("/studio/")) {
    return { kind: "redirect-short", to: shortPathForInternal(pathname) };
  }
  const internal = internalPathForStudioHost(pathname);
  if (internal) return { kind: "rewrite", to: internal };
  if (READER_SEGMENTS.has(firstSegment(pathname))) {
    return { kind: "redirect-root", to: pathname };
  }
  // Auth, chat, coins, settings, guide, legal, admin, removed
  // creator spellings, and unknown paths (branded 404) stay on
  // this host.
  return { kind: "next" };
}

/** Creator-surface path (long internal spelling)? Removed
 *  /marketplace + /contracts are not creator surfaces anymore. */
export function isCreatorPath(pathname: string): boolean {
  return pathname === "/studio" || pathname.startsWith("/studio/");
}

/** Short creator spelling (/writer, /write/..., /novels/...)? */
export function isShortCreatorPath(pathname: string): boolean {
  const seg = firstSegment(pathname);
  return (
    (STUDIO_ROLE_SEGMENTS as readonly string[]).includes(seg) ||
    seg === "write" ||
    seg === "novels"
  );
}

/**
 * Studio hostname for a root hostname, or null when no studio
 * subdomain can exist for it (IP literal, bare intranet label).
 * localhost -> studio.localhost (same port is the caller's job).
 */
export function studioHostname(
  hostname: string,
  singleOrigin: boolean = STUDIO_SINGLE_ORIGIN,
): string | null {
  // Single-origin preview has no studio subdomain to point at.
  if (singleOrigin) return null;
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (isStudioHostname(host)) return host;
  const root = host.replace(/^www\./, "");
  if (root === "localhost") return "studio.localhost";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(root) || root.includes(":")) {
    return null;
  }
  if (!root.includes(".")) return null;
  return `studio.${root}`;
}

/**
 * Root-host redirect target path for a creator URL, or null when
 * the path is not a creator surface. Long and short spellings
 * both land on the short studio path:
 *   /studio -> /            /studio/writer -> /writer
 *   /studio/write/x/1 -> /write/x/1
 *   /writer -> /writer  (host swap)
 * Removed role/marketplace/contracts spellings return null:
 * the root host serves their 404 directly.
 */
export function rootCreatorRedirectPath(pathname: string): string | null {
  if (isRemovedRolePath(pathname)) return null;
  if (isCreatorPath(pathname)) return shortPathForInternal(pathname);
  if (isShortCreatorPath(pathname)) return pathname;
  return null;
}

/**
 * Internal route a browser pathname maps to, locale prefix and
 * studio short spelling removed: studio host /id/writer ->
 * /studio/writer, root /en/novel/x -> /novel/x, single-origin
 * /id/studio/writer -> /studio/writer. Guards, nav-active and
 * title logic reason about this, never the raw prefixed path.
 */
export function internalPathnameForHost(
  pathname: string,
  onStudioHost: boolean,
): string {
  const rest = stripLocalePrefix(pathname);
  if (onStudioHost) return internalPathForStudioHost(rest) ?? rest;
  return rest;
}

/**
 * Href for an internal route given the current hostname (and
 * origin, for scheme+port) and the active locale: creator routes
 * become the short prefixed path on the studio host
 * (/id/writer), an absolute studio.<domain> URL on the root
 * domain (entry points go straight there, no redirect bounce),
 * the long prefixed path on the single-origin preview
 * (/id/studio/writer) and during SSR / on hosts without a studio
 * subdomain (middleware redirects those). Non-creator paths just
 * gain the locale prefix, so backend hrefs without one
 * (notifications) land right through this wrapper too. An input
 * that already carries a locale keeps that explicit locale.
 * Query/hash in the input are preserved.
 */
export function creatorHref(
  path: string,
  hostname: string,
  origin?: string,
  singleOrigin: boolean = STUDIO_SINGLE_ORIGIN,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const match = path.match(/^([^?#]*)(.*)$/);
  if (!match) return path;
  const prefixed = parseLocalePrefix(match[1]);
  const pathname = prefixed?.rest ?? match[1];
  const suffix = match[2];
  const effectiveLocale = prefixed?.locale ?? locale;
  if (!isCreatorPath(pathname) && !isShortCreatorPath(pathname)) {
    return localizeHref(path, effectiveLocale);
  }
  if (singleOrigin) {
    // Same origin, long internal spelling: /studio/writer stays,
    // short /writer maps onto its app route.
    const internal = isCreatorPath(pathname)
      ? pathname
      : internalPathForStudioHost(pathname);
    return internal
      ? `${withLocale(internal, effectiveLocale)}${suffix}`
      : path;
  }
  const short = isCreatorPath(pathname)
    ? shortPathForInternal(pathname)
    : pathname;
  const publicPath = `${withLocale(short, effectiveLocale)}${suffix}`;
  if (isStudioHostname(hostname)) return publicPath;
  const studio = hostname ? studioHostname(hostname) : null;
  if (!studio || !origin) {
    // SSR / no studio subdomain: prefixed long path on this host;
    // middleware redirects it to the studio host when one exists.
    const internal = isCreatorPath(pathname)
      ? pathname
      : internalPathForStudioHost(pathname);
    return internal
      ? `${withLocale(internal, effectiveLocale)}${suffix}`
      : publicPath;
  }
  try {
    const url = new URL(origin);
    url.hostname = studio;
    return `${url.origin}${publicPath}`;
  } catch {
    return publicPath;
  }
}
