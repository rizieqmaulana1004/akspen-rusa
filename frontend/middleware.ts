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

// Pivot belajar AKSPEN (2026-12-25): katalog novel publik
// Novelovia dihapus — route warisannya 410 Gone (audit
// 2026-12-27), bukan redirect/soft-404. Pengecualian
// 2026-12-28: /novel hidup lagi sebagai katalog Novel Member
// (publish gratis sesama member dari Studio Sastra, tanpa
// koin); jelajahi/library tetap 410.
// Studio Sastra pribadi dibuka lagi (2026-12-25): /studio,
// /studio/writer, /studio/novels, /studio/write adalah ruang
// karya pribadi member (tidak bisa publish ke publik), bukan
// katalog. /studio/materi tetap ruang admin menulis materi.
// next.config.mjs memasang redirect katalog yang sama sebagai
// jaring pengaman.
//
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
// Real 404 for unknown public profiles, checked on the path
// after any legacy prefix is stripped: inside the page,
// notFound() lands after the loading shell has streamed and
// degrades to a soft-404 (200), so existence is checked here,
// before any shell flushes. The rewrite target (/404) renders
// the branded Indonesian not-found UI in the shell. Only a
// definitive API 404 rewrites; network failure/timeout/5xx
// passes through instead of inventing a 404.

const API_URL = (
  process.env.API_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://localhost:8080"
).replace(/\/$/, "");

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
  if (status === 404 || status === 410) url.search = "";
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

/** Route warisan fitur yang dihapus total: 410 Gone beneran
 * (bukan redirect ke Materi / soft-404 200 dari notFound() di
 * page setelah shell streaming), konsisten dengan backend
 * featureGone 410. UI-nya halaman 404 bermerek yang sama. */
function goneRewrite(request: NextRequest) {
  // Rewrite ke /404 dipaksa Next jadi 404, status 410 hilang.
  // Balas langsung HTML bermerek ringkas dengan 410 beneran.
  void request;
  return new NextResponse(
    '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Halaman sudah tidak ada — AKSPEN RUSA</title><meta name="robots" content="noindex"></head><body style="font-family:system-ui,sans-serif;text-align:center;padding:4rem 1rem;color:#0a1f44"><h1>Halaman sudah tidak ada</h1><p>Fitur ini sudah dihapus dari AKSPEN RUSA.</p><p><a href="/">Kembali ke Beranda</a></p></body></html>',
    { status: 410, headers: { "content-type": "text/html; charset=utf-8" } },
  );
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

  // www -> apex 308 di kode frontend juga (bukan hanya contoh
  // Caddy): satu host kanonis buat cookie/sesi/sitemap/SEO.
  // Path + query utuh, satu hop.
  if (hostname.startsWith("www.") && hostname.length > 4) {
    const apex = hostname.slice(4);
    if (apex !== "localhost" && !apex.endsWith(".localhost")) {
      return absoluteRedirect(
        redirectUrl(request, apex, pathname),
        308,
      );
    }
  }

  // Legacy language prefix (/id/..., /en/..., /ID/..., /en-US/...)
  // is stripped; everything below reasons about the bare path.
  const prefixed = parseLocalePrefix(pathname);
  const verdict = prefixed ? null : localeSegmentVerdict(pathname);
  const hasLegacyPrefix = prefixed !== null || verdict !== null;
  const rest = prefixed?.rest ?? verdict?.rest ?? pathname;

  // Route warisan fitur yang dihapus total di AKSPEN RUSA
  // (jelajahi/library, komunitas, acara, marketplace, koin,
  // pesan, kontrak, daftar baca, adaptasi, studio role lama):
  // 410 Gone konsisten, bukan redirect/soft-404. Dicek sebelum
  // exempt/studio supaya ejaan prefix bahasa lama ikut 410.
  // /novel TIDAK di sini: katalog Novel Member (2026-12-28).
  const deadLegacyRoute =
    /^\/(jelajahi|library|acara|komunitas|marketplace|coins|chat|contracts|lists|adaptasi)(\/|$)/.test(
      rest,
    ) ||
    /^\/studio\/(editor|translator|illustrator|voice)(\/|$)/.test(rest);
  if (deadLegacyRoute) {
    return goneRewrite(request);
  }

  // Konsol admin lama warisan Novelovia dimatikan (2026-12-26):
  // panel AKSPEN aktif hanya /admin + redirect bank-data/home.
  // Section lama (/admin/disputes, holds, hero, plagiarism,
  // users, moderation, chat, ...) = 404 beneran di sini, karena
  // notFound() di page jadi soft-404 200 setelah shell streaming
  // (lihat header). Bookmark /admin/operations mendarat di /admin.
  if (/^\/admin\/operations(\/|$)/.test(rest)) {
    const targetHost = isStudioHostname(hostname)
      ? rootHostname(hostname)
      : hostname;
    const url = redirectUrl(request, targetHost, "/admin");
    url.search = "";
    return absoluteRedirect(url, 307);
  }
  if (
    /^\/admin\/.+/.test(rest) &&
    !/^\/admin\/(bank-data|home)(\/|$)/.test(rest)
  ) {
    return notFoundRewrite(request);
  }

  // Exempt paths serve as-is; a legacy-prefixed spelling of one
  // (mis. /id/materi/<slug>/opengraph-image) redirects to the bare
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
      /* fail open: API sakit bukan 404 */
    }
    return serveRewrite(request, `/users/${encodeURIComponent(username)}`);
  }

  return serveRewrite(request, resolution.internal);
}

export const config = {
  // Everything except API/static/assets: legacy-prefix,
  // studio-host, route-novel-lama, and profile 404 checks run
  // inside. Sitemap/robots/manifest/icons carry a dot
  // and are excluded here as well as in isLocaleExemptPath.
  matcher: [
    "/((?!api/|_next/|uploads/|seed-covers/|pwa-icon/|favicon.ico|.*\\..*).*)",
  ],
};
