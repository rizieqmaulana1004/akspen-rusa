// Audit klik user (Melfisa): guest chapter gate must not claim a
// session ended and must offer Daftar; quick view needs a real
// tap target; register shows one chooser, not a dialog over it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("guest gate copy is honest and offers register", () => {
  const dict = read("lib/dictionaries.ts");
  assert.doesNotMatch(dict, /Sesi mungkin sudah berakhir/);
  assert.doesNotMatch(dict, /Your session may have ended/);
  assert.match(read("components/ReaderClient.tsx"), /\/register\?next=/);
});

test("quick view is gone; card click goes to detail (Rizieq 2026-12-18)", () => {
  const card = read("components/NovelCard.tsx");
  assert.doesNotMatch(card, /useQuickView|QuickView/);
  // Public URL carries the opaque ID, not the slug (2026-12-19).
  assert.match(card, /href=\{`\/novel\/\$\{novel\.id\}`\}/);
  assert.doesNotMatch(read("app/layout.tsx"), /QuickViewProvider/);
});

test("rating badge reserve keeps author name clear", () => {
  assert.match(read("components/NovelCover.tsx"), /pr-14/);
});

test("register AKSPEN langsung form daftar, tanpa pilihan tipe akun dan tanpa kode akses", () => {
  const auth = read("components/AuthForm.tsx");
  assert.doesNotMatch(auth, /chooserOpen|AccountTypeCards|setAccountType/);
  assert.doesNotMatch(auth, /access-code|accessCode|access_code|kode akses/i);
  assert.doesNotMatch(auth, /searchParams\.get\("(?:kode|code)"\)/);
  assert.match(auth, /t\.registerTitle/);
});

test("studio/event gates explain before login, no silent redirect", () => {
  assert.match(read("components/EventsClient.tsx"), /gateEventTitle/);
  // Gerbang Studio copy singkat langsung di komponen (bukan
  // gateStudioTitle dictionary): judul + penjelasan pribadi
  // sebelum login, tanpa redirect diam-diam.
  const hub = read("components/StudioHubClient.tsx");
  assert.match(hub, /title="Masuk untuk membuka Studio Sastra"/);
  assert.match(hub, /Ruang menulis Anda\. Masuk atau daftar dulu/);
  assert.doesNotMatch(read("components/EventsClient.tsx"), /LoginPrompt redirect/);
  assert.doesNotMatch(read("components/StudioHubClient.tsx"), /LoginPrompt redirect/);
});

test("filter sections start closed and compact on phones", () => {
  const bar = read("components/FilterBar.tsx");
  assert.match(bar, /useState<string \| null>\(null\)/);
  assert.match(bar, /min-h-\[44px\]/);
});

test("bible token keeps brackets in character names", () => {
  assert.match(read("lib/formatChapter.tsx"), /\\]\\(?!\\]\\]\\)/);
  assert.doesNotMatch(read("lib/microHelpers.ts"), /replace\(\/\[\\|\\\]\]\/g/);
});

test("no earnings chart axis on gate; private novel has no public link", () => {
  // Grafik penghasilan dicabut (AKSPEN tanpa koin): tidak ada
  // visiblePoints/range chart di gerbang Studio.
  assert.doesNotMatch(read("components/StudioHubClient.tsx"), /visiblePoints/);
  assert.doesNotMatch(read("components/StudioHubClient.tsx"), /hubEarningsRange/);
  // Studio Sastra = tulisan pribadi: tidak ada tautan publik
  // /novel/... sama sekali, bukan sekadar disembunyikan flag.
  const manager = read("components/StudioNovelManagerClient.tsx");
  assert.doesNotMatch(manager, /href=\{`\/novel\//);
  assert.doesNotMatch(manager, /isPublic/);
});

test("guest Event nav lands on gate explanation; all Studio redirects to login", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('"/login?next=%2Facara"'), "nav Event must not skip gate");
  const guard = read("lib/staffGuard.ts");
  // Staff pass everywhere like members (no staff redirect).
  // Guests: Event root opens the gate explanation; Studio root +
  // sub-routes redirect to login consistently (audit 2026-12-24).
  assert.ok(!guard.includes("staff-redirect"));
  assert.ok(!guard.includes("isStaffOrdinaryPath"));
  const guestFn = guard.slice(guard.indexOf("isGuestProtectedPath"), guard.indexOf("RouteGuardAction"));
  assert.ok(!guestFn.includes('pathname === "/acara"'));
  assert.ok(guestFn.includes('pathname === "/studio"'));
  assert.ok(guard.includes('pathname.startsWith("/studio/")'));
});

test("chapter count label consistent and mention chips heal from bible entries", () => {
  const dict = read("lib/dictionaries.ts");
  assert.ok(dict.includes('wr2ColChapters: "Bab terbit (+draf)"'));
  const studio = read("components/WriterStudio.tsx");
  // Definisi + dua permukaan tampil (kartu karya + lanjutkan
  // menulis) memakai label yang sama; permukaan lain Novelovia
  // (statistik/penawaran) sudah dihapus dari Studio Sastra.
  assert.ok((studio.match(/chapterCountLabel\(/g) ?? []).length >= 3);
  assert.ok(!studio.includes("formatCount(novel.totalChapters"));
  const editor = read("components/WriteEditorClient.tsx");
  assert.ok(editor.includes("Heal mention chips"));
  assert.ok(editor.includes('querySelectorAll<HTMLElement>(".nv-bible-token[data-bible-id]")'));
});

test("novel card: blue rating badge, 18+ badge, likes/readers meta row", () => {
  const card = read("components/NovelCard.tsx");
  assert.ok(card.includes("formatCount(novel.readsCount, lang)"));
  assert.ok(card.includes("formatCount(novel.likesCount, lang)"));
  assert.ok(card.includes("HeartIcon"));
  // Rating top-right on a blue ice background (Rizieq 2026-12-18).
  assert.ok(card.includes("right-2 top-2"), "rating corner top-right");
  assert.ok(card.includes("bg-ice-calm"), "rating badge blue background");
  // 18+ badge top-left, adult only; nothing there otherwise.
  assert.ok(card.includes("{adult && ("), "18+ badge only when adult");
  assert.ok(card.includes("left-2 top-2 rounded-full bg-danger"), "18+ badge top-left");
  // Likes/readers in the meta row under the title inside the
  // frame: likes left, readers right. Cover bottom corners carry
  // rank (left, ranked only) and status (right) pills instead.
  assert.ok(card.includes("bottom-2 left-2"), "rank pill bottom-left");
  assert.ok(card.includes("bottom-2 right-2"), "status pill bottom-right");
  assert.ok(card.includes("justify-between"), "meta row likes left, readers right");
  assert.ok(card.includes("line-clamp-2 min-h-"), "title fixed 2-line zone");
});

test("novel detail: oleh+pen name left, report right, rating badge on cover, labeled stats, Baca Nanti", () => {
  const detail = read("components/NovelDetailClient.tsx");
  assert.ok(detail.includes("{t.by}"), "oleh + pen name");
  assert.ok(detail.includes("withIcon"), "report red ! icon right corner");
  assert.ok(detail.includes("bg-ice-calm"), "rating badge blue on cover");
  assert.ok(detail.includes("t.readersLabel") && detail.includes("t.likesLabel"), "labeled stats block");
  assert.ok(detail.includes("readLater"), "Baca Nanti beside read button");
  assert.ok(detail.includes("t.startReading"), "big Mulai Baca button");
});
