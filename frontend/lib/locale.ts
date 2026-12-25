// Locale-prefixed URLs (Rizieq, 2026-12-24): every page URL
// carries its UI language as the first segment — /id/... and
// /en/... — on the root domain, on studio.<domain>
// (studio.domain.com/id/writer), and on the single-origin
// preview (/id/studio/writer). Adding a language later means:
// add its code here, add a full dictionary in
// lib/dictionaries.ts (+ one uiLanguages entry for the pickers),
// and every route/link/redirect below picks it up — the app
// routes themselves stay unprefixed internally; middleware
// rewrites /{locale}/rest onto the existing route and passes
// the locale to the server layout via LOCALE_HEADER.
//
// Rules that keep this from getting ribet:
// - The URL prefix is the source of truth for the UI language.
//   The domain-wide cookie mirrors the last explicit prefix so
//   legacy unprefixed links and the root <-> studio hop land in
//   the same language; it never overrides a prefix in the URL.
// - Unprefixed page URLs redirect (307, preference-dependent so
//   never permanently cached) to cookie > Accept-Language >
//   default "id". Query is preserved; the browser keeps the hash
//   across a redirect without one.
// - A two-letter first segment is the locale slot, reserved:
//   /xx/... with an unknown code is a real 404, never a page
//   slug or username (profiles live under /@username, novels
//   under /novel/<uuid>, so nothing collides). Known codes in a
//   non-canonical spelling (/ID/..., /en-US/...) redirect to the
//   canonical /id/... or /en/... .
// - API, uploads, static assets, icons, manifest, sitemap and
//   robots are never prefixed (isLocaleExemptPath).

import { detectLanguageFromHeader } from "./deviceLanguage.ts";

/** Supported UI locales, in picker order. The one registry. */
export const LOCALES = ["id", "en"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "id";

/** Domain-wide cookie mirroring the last explicit URL locale. */
export const LANG_COOKIE = "novelovia_ui_language";

/** Middleware -> server layout: the locale from the URL prefix. */
export const LOCALE_HEADER = "x-novelovia-locale";

export function isLocale(value: string | null | undefined): value is Locale {
  return (LOCALES as readonly string[]).includes(value ?? "");
}

const LOCALE_PREFIX_RE = new RegExp(`^/(${LOCALES.join("|")})(/.*)?$`);

/**
 * Preferred locale for an unprefixed URL: the saved manual choice
 * (cookie) wins, then the device/browser language
 * (Accept-Language, lib/deviceLanguage rules: ms -> id, explicit
 * unsupported -> en, no signal -> id).
 */
export function preferredLocale(
  cookieValue: string | null | undefined,
  acceptLanguage: string | null | undefined,
): Locale {
  if (isLocale(cookieValue)) return cookieValue;
  return detectLanguageFromHeader(acceptLanguage);
}

export interface LocalePrefix {
  locale: Locale;
  /** Path after the prefix, always starting with "/". */
  rest: string;
}

/** Split "/en/novel/<id>" into { locale: "en", rest: "/novel/<id>" }. */
export function parseLocalePrefix(pathname: string): LocalePrefix | null {
  const match = pathname.match(LOCALE_PREFIX_RE);
  if (!match) return null;
  return { locale: match[1] as Locale, rest: match[2] || "/" };
}

/** Path without its locale prefix ("/en" -> "/", unprefixed as-is). */
export function stripLocalePrefix(pathname: string): string {
  return parseLocalePrefix(pathname)?.rest ?? pathname;
}

/** Locale named by the prefix, or null when unprefixed/unknown. */
export function localeOfPath(pathname: string): Locale | null {
  return parseLocalePrefix(pathname)?.locale ?? null;
}

/**
 * What a first segment that is NOT a canonical locale means:
 * - "canonicalize": a known language in another spelling
 *   (/ID/..., /en-US/...) — redirect to the canonical prefix.
 * - "unknown": a two-letter (optionally region-tagged) segment
 *   that is not a supported language (/xx/...) — the locale
 *   slot, so a real 404 instead of guessing a page.
 * - null: an ordinary page segment (/jelajahi, /@username, ...).
 */
export function localeSegmentVerdict(
  pathname: string,
): { kind: "canonicalize"; locale: Locale; rest: string } | { kind: "unknown" } | null {
  const match = pathname.match(/^\/([A-Za-z]{2})(?:-([A-Za-z]{2}))?(\/.*)?$/);
  if (!match) return null;
  const primary = match[1].toLowerCase();
  if (isLocale(primary)) {
    // Exact canonical spelling is parseLocalePrefix's job.
    if (pathname === `/${primary}` || pathname.startsWith(`/${primary}/`)) {
      return null;
    }
    return { kind: "canonicalize", locale: primary, rest: match[3] || "/" };
  }
  return { kind: "unknown" };
}

/** Paths that must never carry a locale prefix. */
export function isLocaleExemptPath(pathname: string): boolean {
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname === "/uploads" ||
    pathname.startsWith("/uploads/") ||
    pathname.startsWith("/seed-covers/") ||
    pathname.startsWith("/pwa-icon/") ||
    pathname === "/404" ||
    // Service-worker offline shell: cached under this exact URL,
    // a redirect here would break cache.addAll.
    pathname === "/offline" ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname === "/opengraph-image" ||
    pathname === "/apple-icon" ||
    pathname.endsWith("/opengraph-image")
  ) {
    return true;
  }
  // Any file-like last segment (icon.svg, cover.png, ...).
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return last.includes(".");
}

/** "/novel/<id>" + "en" -> "/en/novel/<id>"; "/" -> "/en". */
export function withLocale(pathname: string, locale: Locale): string {
  const rest = stripLocalePrefix(pathname);
  return rest === "/" ? `/${locale}` : `/${locale}${rest}`;
}

/** Same page in another language: "/id/novel/x" -> "/en/novel/x". */
export function swapLocale(pathname: string, locale: Locale): string {
  return withLocale(pathname, locale);
}

/**
 * Prefix an internal href with the active locale. External URLs,
 * protocol-relative URLs, mailto:/tel:, bare "#hash" / "?query",
 * exempt paths, and hrefs that already carry a (possibly
 * different, explicit) locale pass through unchanged. Query and
 * hash are preserved. This is the wrapper for hrefs that come
 * from the backend (notifications, referrals) without a prefix.
 */
export function localizeHref(href: string, locale: Locale): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const match = href.match(/^([^?#]*)(.*)$/);
  if (!match) return href;
  const pathname = match[1];
  const suffix = match[2];
  if (isLocaleExemptPath(pathname)) return href;
  if (parseLocalePrefix(pathname)) return href;
  return `${withLocale(pathname, locale)}${suffix}`;
}

/** hreflang alternates for a page path, for metadata/sitemap. */
export function localeAlternates(pathname: string): Record<string, string> {
  const alternates: Record<string, string> = {};
  for (const locale of LOCALES) {
    alternates[locale] = withLocale(pathname, locale);
  }
  alternates["x-default"] = withLocale(pathname, DEFAULT_LOCALE);
  return alternates;
}
