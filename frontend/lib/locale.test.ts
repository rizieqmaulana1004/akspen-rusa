// Locale-prefixed routing (Rizieq, 2026-12-24): /id/... and
// /en/... on root, studio host, and single-origin preview.
// Run: node --test lib/locale.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { uiLanguages } from "./dictionaries.ts";
import {
  DEFAULT_LOCALE,
  isLocale,
  isLocaleExemptPath,
  localeAlternates,
  localeOfPath,
  localeSegmentVerdict,
  LOCALES,
  localizeHref,
  parseLocalePrefix,
  preferredLocale,
  stripLocalePrefix,
  swapLocale,
  withLocale,
} from "./locale.ts";
import { creatorHref, internalPathnameForHost } from "./studioHost.ts";
import { legacyAdminRedirect } from "./adminRoutes.ts";
import { shouldShowMobileBottomNav } from "./mobileNav.ts";
import { shouldRunDeterrent } from "./scraperDeterrent.ts";
import { routeGuardAction } from "./staffGuard.ts";
import { studioGateDecision, studioRouteRequirement } from "./studioGate.ts";
import { isWritingEditorPath } from "./studioShell.ts";

test("registry matches the dictionary languages exactly", () => {
  assert.deepEqual([...LOCALES], ["id", "en"]);
  assert.equal(DEFAULT_LOCALE, "id");
  assert.deepEqual(
    uiLanguages.map((option) => option.code),
    [...LOCALES],
  );
  assert.equal(isLocale("id"), true);
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(""), false);
  assert.equal(isLocale(null), false);
  assert.equal(isLocale(undefined), false);
});

test("preferred locale: cookie > Accept-Language > id", () => {
  assert.equal(preferredLocale("en", "id-ID"), "en");
  assert.equal(preferredLocale("id", "en-US"), "id");
  assert.equal(preferredLocale(null, "en-US,en;q=0.9"), "en");
  assert.equal(preferredLocale(null, "ms-MY"), "id");
  assert.equal(preferredLocale("xx", "en"), "en");
  assert.equal(preferredLocale(null, null), "id");
  assert.equal(preferredLocale(null, ""), "id");
  // Explicit unsupported device language falls back to English
  // (existing deviceLanguage rule), no signal defaults to id.
  assert.equal(preferredLocale(null, "fr-FR"), "en");
});

test("parse/strip/with/swap prefix", () => {
  assert.deepEqual(parseLocalePrefix("/id"), { locale: "id", rest: "/" });
  assert.deepEqual(parseLocalePrefix("/en/novel/abc"), {
    locale: "en",
    rest: "/novel/abc",
  });
  assert.deepEqual(parseLocalePrefix("/id/@rizieq"), {
    locale: "id",
    rest: "/@rizieq",
  });
  assert.equal(parseLocalePrefix("/jelajahi"), null);
  assert.equal(parseLocalePrefix("/identity"), null);
  assert.equal(parseLocalePrefix("/english"), null);
  assert.equal(stripLocalePrefix("/en/studio/writer"), "/studio/writer");
  assert.equal(stripLocalePrefix("/en"), "/");
  assert.equal(stripLocalePrefix("/jelajahi"), "/jelajahi");
  assert.equal(localeOfPath("/en/chat"), "en");
  assert.equal(localeOfPath("/chat"), null);
  assert.equal(withLocale("/", "id"), "/id");
  assert.equal(withLocale("/novel/abc", "en"), "/en/novel/abc");
  assert.equal(withLocale("/id/novel/abc", "en"), "/en/novel/abc");
  assert.equal(swapLocale("/id/novel/abc", "en"), "/en/novel/abc");
  assert.equal(swapLocale("/en", "id"), "/id");
  assert.equal(swapLocale("/jelajahi", "en"), "/en/jelajahi");
});

test("unknown two-letter segment is the locale slot, never a page", () => {
  assert.deepEqual(localeSegmentVerdict("/xx/jelajahi"), { kind: "unknown" });
  assert.deepEqual(localeSegmentVerdict("/fr"), { kind: "unknown" });
  assert.deepEqual(localeSegmentVerdict("/pt-BR/novel/abc"), {
    kind: "unknown",
  });
  // Known language, non-canonical spelling: redirect to canonical.
  assert.deepEqual(localeSegmentVerdict("/ID/jelajahi"), {
    kind: "canonicalize",
    locale: "id",
    rest: "/jelajahi",
  });
  assert.deepEqual(localeSegmentVerdict("/en-US/novel/abc"), {
    kind: "canonicalize",
    locale: "en",
    rest: "/novel/abc",
  });
  assert.deepEqual(localeSegmentVerdict("/id-ID"), {
    kind: "canonicalize",
    locale: "id",
    rest: "/",
  });
  // Canonical and ordinary segments are not verdicts.
  assert.equal(localeSegmentVerdict("/id/jelajahi"), null);
  assert.equal(localeSegmentVerdict("/en"), null);
  assert.equal(localeSegmentVerdict("/jelajahi"), null);
  assert.equal(localeSegmentVerdict("/@rizieq"), null);
  assert.equal(localeSegmentVerdict("/novel/abc"), null);
  assert.equal(localeSegmentVerdict("/"), null);
});

test("exempt paths are never prefixed", () => {
  for (const path of [
    "/api/v1/novels",
    "/api",
    "/_next/static/chunk.js",
    "/uploads/cover.png",
    "/uploads/abc",
    "/favicon.ico",
    "/manifest.webmanifest",
    "/sitemap.xml",
    "/robots.txt",
    "/icon.svg",
    "/seed-covers/abc",
    "/pwa-icon/192",
    "/offline",
    "/404",
    "/novel/abc/opengraph-image",
    "/opengraph-image",
    "/apple-icon",
  ]) {
    assert.equal(isLocaleExemptPath(path), true, path);
  }
  for (const path of ["/", "/jelajahi", "/novel/abc", "/@rizieq", "/studio"]) {
    assert.equal(isLocaleExemptPath(path), false, path);
  }
});

test("localizeHref wraps backend/legacy hrefs, preserves query+hash", () => {
  assert.equal(localizeHref("/novel/abc", "en"), "/en/novel/abc");
  assert.equal(localizeHref("/", "id"), "/id");
  assert.equal(
    localizeHref("/studio/writer?tab=works#top", "en"),
    "/en/studio/writer?tab=works#top",
  );
  assert.equal(localizeHref("/@rizieq", "id"), "/id/@rizieq");
  // Already prefixed (explicit locale) stays, even if different.
  assert.equal(localizeHref("/en/novel/abc", "id"), "/en/novel/abc");
  // External / protocol-relative / anchors / exempt pass through.
  assert.equal(localizeHref("https://example.com/x", "id"), "https://example.com/x");
  assert.equal(localizeHref("//example.com/x", "id"), "//example.com/x");
  assert.equal(localizeHref("#bagian", "id"), "#bagian");
  assert.equal(localizeHref("mailto:a@b.c", "id"), "mailto:a@b.c");
  assert.equal(localizeHref("/api/v1/novels", "id"), "/api/v1/novels");
  assert.equal(localizeHref("/uploads/x.png", "id"), "/uploads/x.png");
});

test("hreflang alternates cover every locale + x-default", () => {
  assert.deepEqual(localeAlternates("/novel/abc"), {
    id: "/id/novel/abc",
    en: "/en/novel/abc",
    "x-default": "/id/novel/abc",
  });
  assert.deepEqual(localeAlternates("/"), {
    id: "/id",
    en: "/en",
    "x-default": "/id",
  });
});

test("creatorHref: prefixed on root, studio host, single-origin", () => {
  // Studio host: short + prefix.
  assert.equal(creatorHref("/studio", "studio.novelovia.com", undefined, false, "id"), "/id");
  assert.equal(
    creatorHref("/studio/writer?tab=works", "studio.novelovia.com", undefined, false, "en"),
    "/en/writer?tab=works",
  );
  assert.equal(creatorHref("/marketplace/jobs/xyz", "studio.novelovia.com", undefined, false, "id"), "/id/jobs/xyz");
  // Root: absolute studio URL with prefix, no redirect bounce.
  assert.equal(
    creatorHref("/studio/writer", "novelovia.com", "https://novelovia.com", false, "en"),
    "https://studio.novelovia.com/en/writer",
  );
  assert.equal(
    creatorHref("/studio", "dunianaskah.my.id", "https://dunianaskah.my.id", false, "id"),
    "https://studio.dunianaskah.my.id/id",
  );
  // SSR / no origin: prefixed long path, middleware redirects.
  assert.equal(creatorHref("/studio/writer", "novelovia.com", undefined, false, "en"), "/en/studio/writer");
  // Single-origin preview: long spelling + prefix, same host.
  assert.equal(creatorHref("/studio/writer", "preview.example", "https://preview.example", true, "id"), "/id/studio/writer");
  assert.equal(creatorHref("/writer", "preview.example", "https://preview.example", true, "en"), "/en/studio/writer");
  assert.equal(creatorHref("/jobs", "preview.example", "https://preview.example", true, "id"), "/id/marketplace");
  assert.equal(creatorHref("/jobs/xyz", "preview.example", "https://preview.example", true, "id"), "/id/marketplace/jobs/xyz");
  // Non-creator paths just gain the prefix (notification hrefs).
  assert.equal(creatorHref("/novel/abc/chapter/2", "novelovia.com", "https://novelovia.com", false, "en"), "/en/novel/abc/chapter/2");
  assert.equal(creatorHref("/contracts", "studio.novelovia.com", undefined, false, "id"), "/id/contracts");
  assert.equal(creatorHref("/", "novelovia.com", "https://novelovia.com", false, "en"), "/en");
  // Explicit prefix in the input wins over the active locale.
  assert.equal(creatorHref("/en/studio/writer", "studio.novelovia.com", undefined, false, "id"), "/en/writer");
  assert.equal(creatorHref("/en/novel/abc", "novelovia.com", undefined, false, "id"), "/en/novel/abc");
  // External passes through.
  assert.equal(creatorHref("https://example.com", "novelovia.com", undefined, false, "id"), "https://example.com");
});

test("internalPathnameForHost strips prefix + studio short spelling", () => {
  assert.equal(internalPathnameForHost("/id/writer", true), "/studio/writer");
  assert.equal(internalPathnameForHost("/en", true), "/studio");
  assert.equal(internalPathnameForHost("/id/jobs/xyz", true), "/marketplace/jobs/xyz");
  assert.equal(internalPathnameForHost("/id/contracts", true), "/contracts");
  assert.equal(internalPathnameForHost("/en/novel/abc", false), "/novel/abc");
  assert.equal(internalPathnameForHost("/id/studio/writer", false), "/studio/writer");
  assert.equal(internalPathnameForHost("/id", false), "/");
});

test("guards/gates/nav accept prefixed pathnames", () => {
  // Staff console-only + guest protection see through the prefix.
  assert.equal(routeGuardAction("admin", "/en/library")?.kind, "staff-redirect");
  assert.equal(routeGuardAction("admin", "/id/admin"), null);
  const guest = routeGuardAction(null, "/en/studio/writer", "?tab=works", "/en/writer");
  assert.deepEqual(guest, {
    kind: "guest-redirect",
    to: "/login?next=%2Fen%2Fwriter%3Ftab%3Dworks",
  });
  assert.equal(studioRouteRequirement("/id/studio/editor"), "editor");
  assert.equal(studioRouteRequirement("/en/studio"), "hub");
  // Ruang editor tamu: editor kontrak masuk lewat path write yang
  // sama dengan penulis, gate tidak boleh membuangnya ke gerbang.
  assert.equal(studioRouteRequirement("/id/studio/write/abc/1"), "write");
  assert.deepEqual(studioGateDecision(["editor"], "/id/studio/write/abc/1"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["author"], "/id/studio/write/abc/1"), { kind: "allow" });
  assert.equal(studioGateDecision(["reader"], "/id/studio/write/abc/1").kind, "redirect-gateway");
  assert.equal(studioGateDecision(["translator"], "/id/studio/write/abc/1").kind, "redirect-gateway");
  assert.equal(shouldShowMobileBottomNav("/id/komunitas", false), true);
  assert.equal(shouldShowMobileBottomNav("/en/studio/writer", false), false);
  assert.equal(shouldShowMobileBottomNav("/id/novel/abc/chapter/1", false), false);
  assert.equal(shouldRunDeterrent("/id/studio/writer"), false);
  assert.equal(shouldRunDeterrent("/en/novel/abc"), true);
  assert.equal(isWritingEditorPath("/id/studio/write/abc/1"), true);
  assert.equal(isWritingEditorPath("/id/write/abc/1"), true);
  assert.equal(isWritingEditorPath("/id/studio/writer"), false);
  assert.equal(legacyAdminRedirect("/en/admin/operations", ""), "/admin");
});

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("middleware wires prefix, preference redirect, unknown-locale 404", () => {
  const mw = read("middleware.ts");
  // Legacy unprefixed -> cookie > Accept-Language, 307 + Vary.
  assert.ok(mw.includes("preferredLocale("));
  assert.ok(mw.includes('response.headers.set("Vary", "Cookie, Accept-Language")'));
  // Unknown locale slot is a real 404; explicit prefix mirrors cookie.
  assert.ok(mw.includes('verdict?.kind === "unknown"'));
  assert.ok(mw.includes("mirrorLocaleCookie"));
  assert.ok(mw.includes("LOCALE_HEADER"));
  // Rewrite re-entry guard: without it /id loops (rewrite to /
  // re-runs middleware, which redirects back to /id).
  assert.ok(mw.includes("request.headers.get(LOCALE_HEADER)"));
  // API/static/uploads/sitemap/robots/manifest never prefixed.
  assert.ok(mw.includes("api/|_next/|uploads/|seed-covers/|pwa-icon/"));
  assert.ok(mw.includes("isLocaleExemptPath(pathname)"));
  // Novel/profile existence checks run on the stripped path.
  assert.ok(mw.includes("rest.match(/^\\/@([^/]+)\\/?$/)"));
  assert.ok(mw.includes("rest.match(/^\\/novel\\/([^/]+)\\/chapter\\/([^/]+)\\/?$/)"));
});

test("language switch moves the URL prefix, not just the cookie", () => {
  const i18n = read("lib/i18n.tsx");
  assert.ok(i18n.includes("swapLocale(current, next)"));
  assert.ok(i18n.includes("localeOfPath(pathname)"));
  assert.ok(i18n.includes("writePrefCookie(STORAGE_KEY, next)"));
});

test("no internal link bypasses the locale-aware Link", () => {
  const offenders: string[] = [];
  for (const dir of ["app", "components"]) {
    for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), {
      recursive: true,
    })) {
      const name = String(entry);
      if (!name.endsWith(".tsx")) continue;
      const source = read(`${dir}/${name}`);
      if (
        source.includes('import Link from "next/link"') &&
        name !== "LocaleLink.tsx"
      ) {
        offenders.push(`${dir}/${name}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
