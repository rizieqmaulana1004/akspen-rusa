import { NextResponse, type NextRequest } from "next/server";
import {
  isLocaleExemptPath,
  LANG_COOKIE,
  LOCALE_HEADER,
  localeSegmentVerdict,
  parseLocalePrefix,
  preferredLocale,
  withLocale,
  type Locale,
} from "./lib/locale";
import { prefCookieDomain } from "./lib/prefCookie";
import {
  internalPathForStudioHost,
  isShortCreatorPath,
  isStudioHostname,
  rootCreatorRedirectPath,
  rootHostname,
  STUDIO_SINGLE_ORIGIN,
  studioHostAction,
  studioHostname,
} from "./lib/studioHost";

// Locale-prefixed URLs (Rizieq, 2026-12-24, lib/locale.ts):
// every page URL is /{locale}/... — /id/novel/<uuid>,
// /en/@username, studio.domain.com/id/writer, single-origin
// preview /id/studio/writer. The app routes stay unprefixed;
// this middleware strips the prefix and rewrites onto them,
// passing the locale to the server layout via LOCALE_HEADER so
// first paint (html lang, tab title, dictionary) already matches
// the URL. The domain-wide language cookie mirrors the last
// explicit prefix; legacy unprefixed URLs redirect (307 — the
// target depends on cookie/Accept-Language, so it must never be
// permanently cached) to cookie > Accept-Language > "id", in
// one hop even when the host/path also canonicalizes (root
// /studio/writer -> studio.domain.com/{locale}/writer). Query is
// preserved on every redirect; the browser keeps the hash.
// Unknown two-letter first segments (/xx/...) are the locale
// slot: a real 404, never a guessed page. API/uploads/static/
// icons/manifest/sitemap/robots are exempt and never prefixed.
//
// Studio subdomain (Rizieq, 2026-12-19): studio.<domain> serves
// the creator gateway at /{locale} and short role URLs
// (/{locale}/writer, /{locale}/jobs) rewritten onto the
// existing /studio/* + /marketplace routes. Long creator URLs
// canonicalize to short there; reader surfaces redirect to the
// same prefixed path on the root domain. On the root domain,
// creator URLs redirect to the equivalent short prefixed URL on
// studio.<domain> — creator pages are not served on root. The
// SSO cookie session is domain-wide, so the hop never asks for a
// second login. Locally localhost redirects to studio.localhost
// on the same port; IP hosts have no studio subdomain and keep
// serving as-is. The single-origin preview
// (NEXT_PUBLIC_STUDIO_SINGLE_ORIGIN=1) keeps creator surfaces on
// this host under their long spelling (/{locale}/studio/writer);
// short spellings canonicalize to that.
//
// Real 404s for novel/profile URLs, checked on the path after
// the prefix: inside the page, notFound() lands after the
// loading shell has streamed and degrades to a soft-404 (200),
// so existence is checked here, before any shell flushes. The
// rewrite target (/404) renders the branded bilingual not-found
// UI in the shell, in the URL's locale.
// - Invalid chapter numbers (/chapter/abc, /0, /-1): pure regex.
// - Novel URLs carry the opaque ID (UUID) only (2026-12-19): a
//   non-UUID segment — the old title slug included — is a real
//   404, no redirect.
// - Unknown ID/username: one API GET; ONLY a definitive API 404
//   rewrites to a real 404. Network failure/timeout/5xx passes
//   through, so a sick API still gets the skeleton + fallback
//   instead of a false 404. Novel results cached briefly
//   (positive 60s, negative 5s).
// - Chapter URLs skip the existence check with the session hint
//   cookie: middleware cannot tell the author/staff (who may
//   read a private chapter) from a stranger, and an anonymous
//   check would 404 their preview. The detail route is checked
//   for everyone: its server fetch is anonymous too.

const API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8080"
).replace(/\/$/, "");

const CHECK_TIMEOUT_MS = 2500;
const POSITIVE_TTL_MS = 60_000;
const NEGATIVE_TTL_MS = 5_000;

const existenceCache = new Map<string, { exists: boolean; expires: number }>();

const NOVEL_ID_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

async function novelExists(slug: string): Promise<boolean> {
  const cached = existenceCache.get(slug);
  if (cached && cached.expires > Date.now()) return cached.exists;

  let exists = true; // fail open: only a definitive 404 blocks
  let definitive = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(
      `${API_URL}/api/v1/novels/${encodeURIComponent(slug)}`,
      { signal: controller.signal, headers: { Accept: "application/json" } },
    );
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 404) {
      exists = false;
      definitive = true;
    } else if (res.ok) {
      definitive = true;
    }
  } catch {
    // API unreachable / timed out: pass through (skeleton + mock
    // fallback decide), never invent a 404.
  } finally {
    clearTimeout(timeout);
  }

  if (definitive) {
    if (existenceCache.size > 500) existenceCache.clear();
    existenceCache.set(slug, {
      exists,
      expires: Date.now() + (exists ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS),
    });
  }
  return exists;
}

function hostnameOf(request: NextRequest): string {
  const hostHeader = request.headers.get("host") ?? "";
  return hostHeader.split(":")[0] || request.nextUrl.hostname;
}

/** Rewrite onto an internal (unprefixed) route, locale attached. */
function serveRewrite(
  request: NextRequest,
  internalPath: string,
  locale: Locale,
  status?: number,
) {
  const url = request.nextUrl.clone();
  url.pathname = internalPath;
  if (status === 404) url.search = "";
  const headers = new Headers(request.headers);
  headers.set(LOCALE_HEADER, locale);
  const response = NextResponse.rewrite(url, {
    ...(status ? { status } : {}),
    request: { headers },
  });
  mirrorLocaleCookie(request, response, locale);
  return response;
}

function notFoundRewrite(request: NextRequest, locale: Locale) {
  return serveRewrite(request, "/404", locale, 404);
}

/**
 * The URL prefix is the source of truth; the domain-wide cookie
 * mirrors it so legacy unprefixed links and the root <-> studio
 * hop follow the last explicit language. Only written when it
 * actually changes, and never for a locale merely detected from
 * Accept-Language on an unprefixed URL.
 */
function mirrorLocaleCookie(
  request: NextRequest,
  response: NextResponse,
  locale: Locale,
) {
  if (request.cookies.get(LANG_COOKIE)?.value === locale) return;
  const hostname = hostnameOf(request);
  const domain = prefCookieDomain(hostname);
  const proto = (request.headers.get("x-forwarded-proto") ?? "")
    .split(",")
    .pop()
    ?.trim();
  response.cookies.set(LANG_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: proto === "https" || request.nextUrl.protocol === "https:",
    ...(domain ? { domain } : {}),
  });
}

// Redirects must land on the host the user actually used, without
// the dev-server port: behind the Cloudflare tunnel nextUrl still
// carries :3000, so cloning it produced
// https://studio.dunianaskah.my.id:3000/... (Rizieq 2026-12-20
// "kadang suka mental ke :3000"). Pin scheme+host from the Host /
// X-Forwarded-Proto headers and drop the port unless the host is
// genuinely local dev.
function redirectUrl(request: NextRequest, hostname: string, pathname: string) {
  const url = request.nextUrl.clone();
  const proto = (request.headers.get("x-forwarded-proto") ?? "")
    .split(",").pop()?.trim();
  if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
  url.hostname = hostname;
  const local = hostname === "localhost" || hostname.endsWith(".localhost");
  if (!local) url.port = "";
  url.pathname = pathname;
  return url;
}

/**
 * Redirect with an absolute Location. Next dev relativizes a
 * redirect to plain "localhost" into a path-only Location, which
 * would keep the browser on studio.localhost and loop reader
 * surfaces there; pinning the header keeps the host swap.
 */
function absoluteRedirect(url: URL, status: number) {
  const response = NextResponse.redirect(url, status);
  response.headers.set("location", url.toString());
  return response;
}

type Resolution =
  | { kind: "serve"; internal: string }
  | { kind: "redirect"; hostname: string; rest: string; status: number };

/**
 * Where an unprefixed path belongs on this host: serve an
 * internal route here, or redirect to another host / canonical
 * spelling (rest is still unprefixed; the caller adds the
 * locale). This is the pre-locale studio routing, unchanged.
 */
function resolvePath(hostname: string, rest: string): Resolution {
  if (isStudioHostname(hostname)) {
    // Public profiles are reader surfaces: root domain.
    if (rest.startsWith("/@")) {
      return {
        kind: "redirect",
        hostname: rootHostname(hostname),
        rest,
        status: 307,
      };
    }
    const action = studioHostAction(rest);
    if (action.kind === "rewrite") return { kind: "serve", internal: action.to };
    if (action.kind === "redirect-short") {
      return { kind: "redirect", hostname, rest: action.to, status: 307 };
    }
    if (action.kind === "redirect-root") {
      return {
        kind: "redirect",
        hostname: rootHostname(hostname),
        rest: action.to,
        status: 307,
      };
    }
    return { kind: "serve", internal: rest };
  }
  if (STUDIO_SINGLE_ORIGIN) {
    // Preview canonical spelling is the long one; short creator
    // paths (/writer, /jobs) canonicalize onto it.
    if (isShortCreatorPath(rest)) {
      const internal = internalPathForStudioHost(rest);
      if (internal) {
        return { kind: "redirect", hostname, rest: internal, status: 308 };
      }
    }
    return { kind: "serve", internal: rest };
  }
  const targetPath = rootCreatorRedirectPath(rest);
  if (targetPath) {
    const studio = studioHostname(hostname);
    if (studio) {
      return { kind: "redirect", hostname: studio, rest: targetPath, status: 308 };
    }
  }
  return { kind: "serve", internal: rest };
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Rewrite re-entry: Next runs middleware again on the internal
  // (unprefixed) rewrite target, which would redirect straight
  // back to the prefixed URL and loop (/id -> rewrite / ->
  // 307 /id, seen on the preview 2026-12-24). serveRewrite marks
  // its internal request with LOCALE_HEADER; that mark means
  // "already resolved", so pass through. A client spoofing the
  // header only skips the canonical-prefix redirect for itself —
  // auth and data stay server-side in the API.
  if (request.headers.get(LOCALE_HEADER)) {
    return NextResponse.next();
  }
  const hostname = hostnameOf(request);
  const cookieLocale = request.cookies.get(LANG_COOKIE)?.value;
  const preferred = preferredLocale(
    cookieLocale,
    request.headers.get("accept-language"),
  );

  // Exempt paths are never prefixed. The one prefixed spelling
  // that must still serve is a novel's OG image under its
  // canonical page URL (/{locale}/novel/<id>/opengraph-image).
  if (isLocaleExemptPath(pathname)) {
    const prefixed = parseLocalePrefix(pathname);
    if (prefixed && pathname.endsWith("/opengraph-image")) {
      return serveRewrite(request, prefixed.rest, prefixed.locale);
    }
    return NextResponse.next();
  }

  const prefixed = parseLocalePrefix(pathname);
  const verdict = prefixed ? null : localeSegmentVerdict(pathname);
  if (verdict?.kind === "unknown") {
    // /xx/... — the locale slot with an unsupported language.
    return notFoundRewrite(request, preferred);
  }
  const explicitLocale =
    prefixed?.locale ??
    (verdict?.kind === "canonicalize" ? verdict.locale : null);
  const locale = explicitLocale ?? preferred;
  const rest =
    prefixed?.rest ??
    (verdict?.kind === "canonicalize" ? verdict.rest : pathname);
  // Non-canonical spellings (/ID/..., /en-US/..., /id/) redirect
  // to the canonical prefix instead of serving a duplicate.
  const needsCanonicalSpelling =
    verdict?.kind === "canonicalize" ||
    (prefixed !== null && pathname !== withLocale(rest, locale) && rest === "/");

  const resolution = resolvePath(hostname, rest);
  if (resolution.kind === "redirect") {
    // One hop to the final prefixed URL. Preference-derived
    // targets (legacy unprefixed) are 307 + Vary, never cached
    // permanently against a later language switch.
    const status = explicitLocale ? resolution.status : 307;
    const response = absoluteRedirect(
      redirectUrl(request, resolution.hostname, withLocale(resolution.rest, locale)),
      status,
    );
    if (!explicitLocale) {
      response.headers.set("Vary", "Cookie, Accept-Language");
    } else {
      mirrorLocaleCookie(request, response, locale);
    }
    return response;
  }

  if (!explicitLocale || needsCanonicalSpelling) {
    const response = absoluteRedirect(
      redirectUrl(request, hostname, withLocale(rest, locale)),
      explicitLocale ? 308 : 307,
    );
    if (!explicitLocale) {
      response.headers.set("Vary", "Cookie, Accept-Language");
    } else {
      mirrorLocaleCookie(request, response, locale);
    }
    return response;
  }

  // Canonical prefixed URL serving on this host. Public profile:
  // /{locale}/@username rewrites onto /users/[id]; the profile
  // API resolves a username as well as an id. Unknown = real 404.
  const profileMatch = rest.match(/^\/@([^/]+)\/?$/);
  if (profileMatch) {
    let username = profileMatch[1];
    try {
      username = decodeURIComponent(username);
    } catch {
      return notFoundRewrite(request, locale);
    }
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(username)) {
      return notFoundRewrite(request, locale);
    }
    try {
      const res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(username)}/profile`,
        { headers: { Accept: "application/json" } },
      );
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 404) return notFoundRewrite(request, locale);
    } catch {
      /* fail open like the novel check */
    }
    return serveRewrite(
      request,
      `/users/${encodeURIComponent(username)}`,
      locale,
    );
  }

  const chapterMatch = rest.match(/^\/novel\/([^/]+)\/chapter\/([^/]+)\/?$/);
  const detailMatch = chapterMatch
    ? null
    : rest.match(/^\/novel\/([^/]+)(?:\/opengraph-image)?\/?$/);
  const match = chapterMatch ?? detailMatch;
  if (match) {
    if (chapterMatch && !/^[1-9]\d*$/.test(chapterMatch[2])) {
      return notFoundRewrite(request, locale);
    }
    let slug = match[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      return notFoundRewrite(request, locale);
    }
    // ID-only public URLs: slugs (and anything non-UUID) are 404.
    if (!NOVEL_ID_RE.test(slug)) {
      return notFoundRewrite(request, locale);
    }
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      // Author/staff private-chapter preview (see header comment).
      !(chapterMatch && request.cookies.get("novelovia_has_session")) &&
      !(await novelExists(slug))
    ) {
      return notFoundRewrite(request, locale);
    }
  }
  return serveRewrite(request, resolution.internal, locale);
}

export const config = {
  // Everything except API/static/assets: locale + studio-host
  // rules need the gateway and short paths; novel/profile 404
  // checks run inside. Sitemap/robots/manifest/icons carry a dot
  // and are excluded here as well as in isLocaleExemptPath.
  matcher: [
    "/((?!api/|_next/|uploads/|seed-covers/|pwa-icon/|favicon.ico|.*\\..*).*)",
  ],
};
