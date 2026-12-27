// Satu bahasa saja: Indonesia, URL tanpa prefix bahasa
// (Rizieq, 2026-12-25). URL lama /id/... dan /en/... dibuang
// prefix-nya (middleware redirect 308, query utuh); shim
// lib/locale.ts memastikan tidak ada link yang menghasilkan
// prefix lagi, termasuk creatorHref jalur studio.
// Run: node --test lib/locale.test.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { dictionaries } from "./dictionaries.ts";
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

test("registry: Indonesia saja, dictionary Inggris tidak ada", () => {
  assert.deepEqual([...LOCALES], ["id"]);
  assert.equal(DEFAULT_LOCALE, "id");
  assert.deepEqual(Object.keys(dictionaries), ["id"]);
  assert.equal(isLocale("id"), true);
  assert.equal(isLocale("en"), false);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(""), false);
  assert.equal(isLocale(null), false);
  assert.equal(isLocale(undefined), false);
});

test("preferred locale selalu id, cookie/header lama diabaikan", () => {
  assert.equal(preferredLocale("en", "en-US"), "id");
  assert.equal(preferredLocale("id", "en-US"), "id");
  assert.equal(preferredLocale(null, "en-US,en;q=0.9"), "id");
  assert.equal(preferredLocale(null, "fr-FR"), "id");
  assert.equal(preferredLocale(null, null), "id");
  assert.equal(preferredLocale(), "id");
});

test("parse/strip: prefix lama /id dan /en dibuang", () => {
  assert.deepEqual(parseLocalePrefix("/id"), { locale: "id", rest: "/" });
  assert.deepEqual(parseLocalePrefix("/en/novel/abc"), {
    locale: "id",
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
  assert.equal(localeOfPath("/en/chat"), "id");
  assert.equal(localeOfPath("/chat"), null);
});

test("withLocale/swapLocale tidak pernah menambah prefix", () => {
  assert.equal(withLocale("/", "id"), "/");
  assert.equal(withLocale("/novel/abc", "en"), "/novel/abc");
  assert.equal(withLocale("/id/novel/abc", "en"), "/novel/abc");
  assert.equal(withLocale("/en/novel/abc", "id"), "/novel/abc");
  assert.equal(swapLocale("/id/novel/abc", "en"), "/novel/abc");
  assert.equal(swapLocale("/en", "id"), "/");
  assert.equal(swapLocale("/jelajahi", "en"), "/jelajahi");
});

test("ejaan prefix lama dikenali untuk di-redirect, segment lain biasa", () => {
  assert.deepEqual(localeSegmentVerdict("/ID/jelajahi"), {
    kind: "canonicalize",
    locale: "id",
    rest: "/jelajahi",
  });
  assert.deepEqual(localeSegmentVerdict("/en-US/novel/abc"), {
    kind: "canonicalize",
    locale: "id",
    rest: "/novel/abc",
  });
  assert.deepEqual(localeSegmentVerdict("/id-ID"), {
    kind: "canonicalize",
    locale: "id",
    rest: "/",
  });
  // Bukan slot bahasa lagi: path biasa (404 normal bila tak ada route).
  assert.equal(localeSegmentVerdict("/xx/jelajahi"), null);
  assert.equal(localeSegmentVerdict("/fr"), null);
  assert.equal(localeSegmentVerdict("/pt-BR/novel/abc"), null);
  // Ejaan persis /id /en urusan parseLocalePrefix.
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

test("localizeHref membuang prefix lama, query+hash utuh", () => {
  assert.equal(localizeHref("/novel/abc", "en"), "/novel/abc");
  assert.equal(localizeHref("/", "id"), "/");
  assert.equal(
    localizeHref("/en/studio/writer?tab=works#top", "id"),
    "/studio/writer?tab=works#top",
  );
  assert.equal(localizeHref("/id/@rizieq", "id"), "/@rizieq");
  assert.equal(localizeHref("/jelajahi?genre=fantasy", "en"), "/jelajahi?genre=fantasy");
  // External / protocol-relative / anchors pass through.
  assert.equal(localizeHref("https://example.com/x", "id"), "https://example.com/x");
  assert.equal(localizeHref("//example.com/x", "id"), "//example.com/x");
  assert.equal(localizeHref("#bagian", "id"), "#bagian");
  assert.equal(localizeHref("mailto:a@b.c", "id"), "mailto:a@b.c");
  assert.equal(localizeHref("/api/v1/novels", "id"), "/api/v1/novels");
  assert.equal(localizeHref("/uploads/x.png", "id"), "/uploads/x.png");
});

test("hreflang alternates kosong: tidak ada versi bahasa lain", () => {
  assert.deepEqual(localeAlternates("/novel/abc"), {});
  assert.deepEqual(localeAlternates("/"), {});
});

test("creatorHref: tanpa prefix di root, studio host, single-origin", () => {
  // Studio host: short, tanpa prefix.
  assert.equal(creatorHref("/studio", "studio.novelovia.com", undefined, false, "id"), "/studio");
  assert.equal(
    creatorHref("/studio/writer?tab=works", "studio.novelovia.com", undefined, false, "en"),
    "/studio/writer?tab=works",
  );
  assert.doesNotMatch(creatorHref("/marketplace/jobs/xyz", "studio.novelovia.com", undefined, false, "id"), /^\/(id|en)(\/|$)/);
  // Root: absolute studio URL tanpa prefix, no redirect bounce.
  assert.equal(
    creatorHref("/studio/writer", "novelovia.com", "https://novelovia.com", false, "en"),
    "/studio/writer",
  );
  assert.equal(
    creatorHref("/studio", "dunianaskah.my.id", "https://dunianaskah.my.id", false, "id"),
    "/studio",
  );
  // SSR / no origin: long path tanpa prefix, middleware redirects.
  assert.equal(creatorHref("/studio/writer", "novelovia.com", undefined, false, "en"), "/studio/writer");
  // Single-origin preview: long spelling, same host, tanpa prefix.
  assert.equal(creatorHref("/studio/writer", "preview.example", "https://preview.example", true, "id"), "/studio/writer");
  assert.equal(creatorHref("/writer", "preview.example", "https://preview.example", true, "en"), "/studio/writer");
  assert.doesNotMatch(creatorHref("/jobs", "preview.example", "https://preview.example", true, "id"), /^\/(id|en)(\/|$)/);
  assert.doesNotMatch(creatorHref("/jobs/xyz", "preview.example", "https://preview.example", true, "id"), /^\/(id|en)(\/|$)/);
  // Non-creator paths apa adanya (notification hrefs).
  assert.equal(creatorHref("/novel/abc/chapter/2", "novelovia.com", "https://novelovia.com", false, "en"), "/novel/abc/chapter/2");
  assert.equal(creatorHref("/contracts", "studio.novelovia.com", undefined, false, "id"), "/contracts");
  assert.equal(creatorHref("/", "novelovia.com", "https://novelovia.com", false, "en"), "/");
  // Prefix lama di input dibuang.
  assert.equal(creatorHref("/en/studio/writer", "studio.novelovia.com", undefined, false, "id"), "/studio/writer");
  assert.equal(creatorHref("/en/novel/abc", "novelovia.com", undefined, false, "id"), "/novel/abc");
  // External passes through.
  assert.equal(creatorHref("https://example.com", "novelovia.com", undefined, false, "id"), "https://example.com");
});

test("internalPathnameForHost: path polos dan prefix lama sama", () => {
  assert.equal(internalPathnameForHost("/writer", true), "/studio/writer");
  assert.equal(internalPathnameForHost("/id/writer", true), "/studio/writer");
  assert.equal(internalPathnameForHost("/", true), "/studio");
  assert.equal(internalPathnameForHost("/en", true), "/studio");
  assert.equal(internalPathnameForHost("/id/jobs/xyz", true), internalPathnameForHost("/jobs/xyz", true));
  assert.equal(internalPathnameForHost("/id/contracts", true), "/contracts");
  assert.equal(internalPathnameForHost("/novel/abc", false), "/novel/abc");
  assert.equal(internalPathnameForHost("/en/novel/abc", false), "/novel/abc");
  assert.equal(internalPathnameForHost("/studio/writer", false), "/studio/writer");
  assert.equal(internalPathnameForHost("/id", false), "/");
});

test("guards/gates/nav accept bare and legacy-prefixed pathnames", () => {
  // Staff pass like members; guest protection sees through the prefix.
  assert.equal(routeGuardAction("admin", "/library"), null);
  assert.equal(routeGuardAction("admin", "/en/library"), null);
  assert.equal(routeGuardAction("admin", "/admin"), null);
  const guest = routeGuardAction(null, "/studio/writer", "?tab=works", "/writer");
  assert.deepEqual(guest, {
    kind: "guest-redirect",
    to: "/login?next=%2Fwriter%3Ftab%3Dworks",
  });
  assert.equal(studioRouteRequirement("/studio/writer"), null);
  assert.equal(studioRouteRequirement("/id/studio/writer"), null);
  assert.equal(studioRouteRequirement("/studio"), "hub");
  assert.equal(studioRouteRequirement("/id/studio"), "hub");
  // Ruang editor tamu: editor kontrak masuk lewat path write yang
  // sama dengan penulis, gate tidak boleh membuangnya ke gerbang.
  assert.equal(studioRouteRequirement("/studio/write/abc/1"), null);
  assert.deepEqual(studioGateDecision(["author"], "/studio/write/abc/1"), { kind: "allow" });
  assert.deepEqual(studioGateDecision(["author"], "/id/studio/write/abc/1"), { kind: "allow" });
  assert.equal(studioGateDecision(["reader"], "/studio/write/abc/1").kind, "allow");
  assert.equal(studioGateDecision(["reader"], "/id/studio/write/abc/1").kind, "allow");
  assert.equal(shouldShowMobileBottomNav("/komunitas"), true);
  assert.equal(shouldShowMobileBottomNav("/studio/writer"), true);
  assert.equal(shouldShowMobileBottomNav("/novel/abc/chapter/1"), false);
  assert.equal(shouldRunDeterrent("/studio/writer"), false);
  assert.equal(shouldRunDeterrent("/novel/abc"), true);
  assert.equal(isWritingEditorPath("/studio/write/abc/1"), true);
  assert.equal(isWritingEditorPath("/write/abc/1"), true);
  assert.equal(isWritingEditorPath("/studio/writer"), false);
  assert.equal(legacyAdminRedirect("/admin/operations", ""), "/admin");
  assert.equal(legacyAdminRedirect("/en/admin/operations", ""), "/admin");
});

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("middleware: prefix lama redirect 308 tanpa prefix, query utuh", () => {
  const mw = read("middleware.ts");
  // Tidak ada lagi redirect preferensi cookie/Accept-Language.
  assert.ok(!mw.includes("preferredLocale("));
  assert.ok(!mw.includes("mirrorLocaleCookie"));
  assert.ok(!mw.includes('"Vary", "Cookie, Accept-Language"'));
  // Prefix lama dibuang lalu redirect; redirectUrl meng-clone
  // nextUrl sehingga query string ikut utuh.
  assert.ok(mw.includes("hasLegacyPrefix"));
  assert.ok(mw.includes("redirectUrl(request, hostname, rest), 308"));
  // Rewrite re-entry guard tetap ada (loop studio host).
  assert.ok(mw.includes("request.headers.get(LOCALE_HEADER)"));
  // API/static/uploads/sitemap/robots/manifest exempt.
  assert.ok(mw.includes("api/|_next/|uploads/|seed-covers/|pwa-icon/"));
  assert.ok(mw.includes("isLocaleExemptPath(pathname)"));
  // Novel/profile existence checks run on the stripped path.
  assert.ok(mw.includes("rest.match(/^\\/@([^/]+)\\/?$/)"));
  // Route warisan fitur yang dihapus total = 410 Gone
  // (deadLegacyRoute), bukan redirect ke Materi; Studio
  // Sastra pribadi tidak ikut mati.
  assert.ok(mw.includes("deadLegacyRoute"));
  assert.ok(mw.includes("goneRewrite(request)"));
  assert.ok(mw.includes("status: 410"));
  assert.ok(mw.includes("jelajahi|library|acara|komunitas|marketplace"));
  // /novel hidup lagi: katalog Novel Member (2026-12-28),
  // bukan route warisan 410.
  assert.ok(!mw.includes("library|novel|acara"));
  assert.ok(mw.includes("studio\\/(editor|translator|illustrator|voice)"));
  assert.ok(!mw.includes("/^\\/studio\\/(writer|novels|write)"));
});

test("tidak ada pemilih bahasa di UI", () => {
  const i18n = read("lib/i18n.tsx");
  assert.ok(i18n.includes('lang: "id"'));
  assert.ok(!i18n.includes("uiLanguages"));
  assert.ok(!i18n.includes("swapLocale"));
  const pengaturan = read("components/PengaturanClient.tsx");
  assert.ok(!pengaturan.includes("uiLanguages"));
  assert.ok(!pengaturan.includes("setLang"));
  const authForm = read("components/AuthForm.tsx");
  assert.ok(!authForm.includes("LanguageSelect"));
  const layout = read("app/layout.tsx");
  assert.ok(layout.includes('lang="id"'));
  assert.ok(!layout.includes("alternateLocale"));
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
