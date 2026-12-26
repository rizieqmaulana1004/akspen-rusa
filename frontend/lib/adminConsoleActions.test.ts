// Console actions end-to-end guards (Maulana, 2026-12-16: "semua
// fungsi konsol belum bisa"). Source-level assertions for the
// failure classes that made clicks look dead:
// 1. Coin-event payload must use backend field names
//    (event_type/is_active, no empty ends_at) — the old shape
//    400'd every create/edit/toggle.
// 2. Long admin operations (abuse/plagiarism scan, SMTP/WhatsApp
//    test) use the long timeout, not the 10s mutation deadline.
// 3. Anti-abuse: full status filter, per-flag reason, reviewed
//    via the canonical action endpoint.
// 4. Row actions are icon-only with tooltip + aria-label and a
//    44px target (.aks-icon-btn is h-11 w-11).
// 5. Active nav is a lit tint, never a blue side bar.
// 6. NovelActionBar wraps on phones (library full row).
// Run: node --test lib/adminConsoleActions.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

const consoleApi = read("lib/adminConsoleApi.ts");
const platformApi = read("lib/platformApi.ts");
const dynamic = read("components/AdminDynamicSections.tsx");
const dashboard = read("components/AdminDashboardClient.tsx");
const adminUi = read("components/AdminUi.tsx");
const globals = read("app/globals.css");

test("koin/event mati: coinsApi stub, rute koin 404, acara redirect", () => {
  assert.ok(read("lib/coinsApi.ts").includes("export {};"), "coinsApi stub");
  assert.ok(read("app/coins/page.tsx").includes("notFound()"), "/coins 404");
  assert.ok(read("app/acara/page.tsx").includes('redirect("/materi")'), "/acara redirect");
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('href: "/coins"'), "no Koin nav");
  assert.ok(!shell.includes('href: "/acara"'), "no Event nav");
});

test("long admin operations use the long timeout", () => {
  const retry = read("lib/apiRetry.ts");
  assert.match(retry, /LONG_OPERATION_TIMEOUT_MS = 180_000/);
  for (const src of [consoleApi, platformApi]) {
    assert.match(src, /LONG_OPERATION_TIMEOUT_MS/);
  }
  assert.match(consoleApi, /\/api\/v1\/admin\/abuse\/scan/);
  assert.match(platformApi, /\/api\/v1\/admin\/plagiarism\/scan/);
  assert.match(consoleApi, /integrations\/smtp\/test/);
});

test("anti-abuse filter, per-flag reason, reviewed action", () => {
  for (const status of ["open", "reviewed", "dismissed", "confirmed", "all"]) {
    assert.match(dynamic, new RegExp(`<option value="${status}">`));
  }
  assert.match(dynamic, /abuse-reason-\$\{flag\.id\}/);
  assert.match(dynamic, /reason\.trim\(\)\.length < 3/);
  assert.match(dynamic, /adminAbuseFlagAction\(flag\.id, "reviewed", ""\)/);
  assert.match(consoleApi, /\| "reviewed"/);
  // Result notice names action + new status.
  assert.match(dynamic, /admx\.abuseActionDoneStatus/);
});

test("moderation validates reason and reports changed honestly", () => {
  assert.match(dynamic, /admx\.modActionNoChange/);
  assert.match(consoleApi, /changed: data\.changed !== false/);
  assert.match(dynamic, /isDeleted/);
});

test("icon-only row actions: tooltip, aria-label, 44px target", () => {
  assert.match(adminUi, /export function AdminIconButton/);
  assert.match(adminUi, /title=\{label\}/);
  assert.match(adminUi, /aria-label=\{label\}/);
  assert.match(adminUi, /aks-icon-btn/);
  assert.match(globals, /\.aks-icon-btn \{\s*\n\s*@apply inline-flex h-11 w-11/);
  // Taxonomy facet + tag actions are icons with "action: name".
  assert.match(dynamic, /icon="tag"/);
  assert.match(dynamic, /label=\{`\$\{t\.adminEdit\}: \$\{facetLabel\(facet\)\}`\}/);
  assert.match(dynamic, /label=\{`\$\{t\["admx\.delete"\]\}: \$\{tagLabel\(tag\)\}`\}/);
  assert.match(dashboard, /AdminIconButton/);
});

test("active nav is lit tint with no side bar", () => {
  const appShell = read("components/AppShell.tsx");
  assert.doesNotMatch(appShell, /before:w-\[3px\]/);
  assert.doesNotMatch(appShell, /before:bg-ice/);
  assert.match(
    appShell,
    /bg-ice-soft font-semibold text-ice-deep dark:bg-ice\/15 dark:text-ice-bright/,
  );
  assert.match(
    adminUi,
    /bg-ice-soft font-semibold text-ice-deep dark:bg-ice\/15 dark:text-ice-bright/,
  );
});

test("NovelActionBar wraps on phones without overlap", () => {
  const bar = read("components/NovelActionBar.tsx");
  assert.match(bar, /order-4 w-full basis-full/);
  assert.match(bar, /sm:order-none sm:w-auto sm:basis-auto/);
  assert.doesNotMatch(bar, /basis-\[calc\(50%-5px\)\]/);
});

test("moderation chapter reader renders like the reader, never raw markers", () => {
  // Maulana 2026-12-16: baca bab di moderasi menampilkan marker
  // mentah "::align-left::". The inspect page must render the
  // stored body through the reader's FormattedParagraph (which
  // strips alignment/heading/quote/text-box markers), not print
  // raw paragraphs.
  const inspect = read("components/AdminModerationInspect.tsx");
  assert.match(inspect, /FormattedParagraph/);
  assert.match(inspect, /from "@\/lib\/formatChapter"/);
  assert.doesNotMatch(inspect, /\{para\.trim\(\)\}/);
});

test("moderation inspect is a page, not a modal/sheet", () => {
  // Maulana 2026-12-16: "periksa nya juga di bikinin halaman aja
  // jangan modal gini". Periksa links to /admin/moderation/[slug],
  // reading a chapter goes to .../chapter/[chapterId], and the
  // old inspect sheet state is gone from the list section.
  const inspect = read("components/AdminModerationInspect.tsx");
  assert.match(dynamic, /moderationInspectHref\(/);
  assert.doesNotMatch(dynamic, /inspectSlug|openInspect/);
  assert.doesNotMatch(inspect, /AdminSheet/);
  assert.match(inspect, /active="moderation"/);
  assert.match(inspect, /moderationChapterHref\(/);
  for (const route of [
    "app/admin/moderation/page.tsx",
    "app/admin/moderation/[slug]/page.tsx",
    "app/admin/moderation/[slug]/chapter/[chapterId]/page.tsx",
  ]) {
    assert.ok(read(route).length > 0, route);
  }
});

test("sheet form errors render inside the sheet", () => {
  assert.match(dynamic, /formError && <ErrorBox message=\{formError\} \/>/);
  assert.match(dashboard, /formError && <ErrorBox message=\{formError\} \/>/);
  // Panel aktif: error form tampil di dalam AdminSheet-nya,
  // bukan di belakang sheet. Halaman users lama sudah 404.
  const bank = read("components/AdminBankData.tsx");
  const sheetAt = bank.indexOf("<AdminSheet open={form !== null}");
  const errorAt = bank.indexOf("{formError ?");
  assert.ok(sheetAt >= 0 && errorAt > sheetAt, "formError di dalam sheet");
  assert.ok(read("app/admin/users/page.tsx").includes("notFound()"));
  const ops = read("components/AdminOperationsClient.tsx");
  assert.match(ops, /manualError && \(/);
});
