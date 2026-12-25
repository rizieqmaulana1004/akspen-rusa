import { NextResponse, type NextRequest } from "next/server";
import {
  isLocaleExemptPath,
  LOCALE_HEADER,
  localeSegmentVerdict,
  parseLocalePrefix,
} from "./lib/locale";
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

// Satu bahasa saja: Indonesia, URL tanpa prefix bahasa
// (Rizieq, 2026-12-25 "gausah pake bahasa, cuma bahasa indo
// aja", lib/locale.ts). URL lama /id/... dan /en/... (termasuk
// ejaan /ID/..., /en-US/...) di-redirect 308 ke path yang sama
// tanpa prefix, query utuh (browser mempertahankan hash), satu
// hop walau host/path-nya juga kanonikalisasi studio (root
// /id/studio/writer -> studio.domain.com/writer). API/uploads/
// static/icons/manifest/sitemap/robots tidak pernah ber-prefix.
//
// Studio subdomain (Rizieq, 2026-12-19): studio.<domain> serves
// the creator gateway at / and short role URLs (/writer,
// /jobs) rewritten onto the existing /studio/* + /marketplace
// routes. Long creator URLs canonicalize to short there; reader
// surfaces redirect to the same path on the root domain. On the
// root domain, creator URLs redirect to the equivalent short
// URL on studio.<domain> — creator pages are not served on
// root. The SSO cookie session is domain-wide, so the hop never
// asks for a second login. Locally localhost redirects to
// studio.localhost on the same port; IP hosts have no studio
// subdomain and keep serving as-is. The single-origin preview
// (NEXT_PUBLIC_STUDIO_SINGLE_ORIGIN=1) keeps creator surfaces on
// this host under their long spelling (/studio/writer); short
// spellings canonicalize to that.
//
// Real 404s for novel/profile URLs, checked on the path after
// any legacy prefix is stripped: inside the page, notFound()
// lands after the loading shell has streamed and degrades to a
// soft-404 (200), so existence is checked here, before any
// shell flushes. The rewrite target (/404) renders the branded
// Indonesian not-found UI in the shell.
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

/**
 * Rewrite onto an internal route. LOCALE_HEADER marks the
 * internal request as already resolved so middleware re-entry
 * on the rewrite target passes through instead of looping
 * (studio host /writer -> rewrite /studio/writer -> would
 * redirect-short back to /writer).
 */
function serveRewrite(
  request: NextRequest,
  internalPath: string,
  status?: number,
) {
  const url = request.nextUrl.clone();
  url.pathname = internalPath;
  if (status === 404) url.search = "";
  const headers = new Headers(request.headers);
  headers.set(LOCALE_HEADER, "id");
  return NextResponse.rewrite(url, {
    ...(status ? { status } : {}),
    request: { headers },
  });
}

function notFoundRewrite(request: NextRequest) {
  return serveRewrite(request, "/404", 404);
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
 * Where a path belongs on this host: serve an internal route
 * here, or redirect to another host / canonical spelling.
 * Studio routing unchanged by the locale removal.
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
  // rewrite target; serveRewrite marks that request with
  // LOCALE_HEADER, meaning "already resolved", so pass through
  // (otherwise studio host /writer -> rewrite /studio/writer
  // would redirect-short back to /writer and loop). A client
  // spoofing the header only skips canonical redirects for
  // itself — auth and data stay server-side in the API.
  if (request.headers.get(LOCALE_HEADER)) {
    return NextResponse.next();
  }
  const hostname = hostnameOf(request);

  // Legacy language prefix (/id/..., /en/..., /ID/..., /en-US/...)
  // is stripped; everything below reasons about the bare path.
  const prefixed = parseLocalePrefix(pathname);
  const verdict = prefixed ? null : localeSegmentVerdict(pathname);
  const hasLegacyPrefix = prefixed !== null || verdict !== null;
  const rest = prefixed?.rest ?? verdict?.rest ?? pathname;

  // Exempt paths serve as-is; a legacy-prefixed spelling of one
  // (mis. /id/novel/<id>/opengraph-image) redirects to the bare
  // canonical path, query preserved.
  if (isLocaleExemptPath(pathname)) {
    if (hasLegacyPrefix) {
      return absoluteRedirect(redirectUrl(request, hostname, rest), 308);
    }
    return NextResponse.next();
  }

  const resolution = resolvePath(hostname, rest);
  if (resolution.kind === "redirect") {
    // One hop to the final bare URL, even when the incoming URL
    // also carried a legacy prefix.
    return absoluteRedirect(
      redirectUrl(request, resolution.hostname, resolution.rest),
      resolution.status,
    );
  }

  if (hasLegacyPrefix) {
    // /id/... dan /en/... -> path yang sama tanpa prefix.
    return absoluteRedirect(redirectUrl(request, hostname, rest), 308);
  }

  // Bare URL serving on this host. Public profile:
  // /@username rewrites onto /users/[id]; the profile
  // API resolves a username as well as an id. Unknown = real 404.
  const profileMatch = rest.match(/^\/@([^/]+)\/?$/);
  if (profileMatch) {
    let username = profileMatch[1];
    try {
      username = decodeURIComponent(username);
    } catch {
      return notFoundRewrite(request);
    }
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(username)) {
      return notFoundRewrite(request);
    }
    try {
      const res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(username)}/profile`,
        { headers: { Accept: "application/json" } },
      );
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 404) return notFoundRewrite(request);
    } catch {
      /* fail open like the novel check */
    }
    return serveRewrite(request, `/users/${encodeURIComponent(username)}`);
  }

  const chapterMatch = rest.match(/^\/novel\/([^/]+)\/chapter\/([^/]+)\/?$/);
  const detailMatch = chapterMatch
    ? null
    : rest.match(/^\/novel\/([^/]+)(?:\/opengraph-image)?\/?$/);
  const match = chapterMatch ?? detailMatch;
  if (match) {
    if (chapterMatch && !/^[1-9]\d*$/.test(chapterMatch[2])) {
      return notFoundRewrite(request);
    }
    let slug = match[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      return notFoundRewrite(request);
    }
    // ID-only public URLs: slugs (and anything non-UUID) are 404.
    if (!NOVEL_ID_RE.test(slug)) {
      return notFoundRewrite(request);
    }
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      // Author/staff private-chapter preview (see header comment).
      !(chapterMatch && request.cookies.get("novelovia_has_session")) &&
      !(await novelExists(slug))
    ) {
      return notFoundRewrite(request);
    }
  }
  return serveRewrite(request, resolution.internal);
}

export const config = {
  // Everything except API/static/assets: legacy-prefix +
  // studio-host rules need the gateway and short paths;
  // novel/profile 404
  // checks run inside. Sitemap/robots/manifest/icons carry a dot
  // and are excluded here as well as in isLocaleExemptPath.
  matcher: [
    "/((?!api/|_next/|uploads/|seed-covers/|pwa-icon/|favicon.ico|.*\\..*).*)",
  ],
};
