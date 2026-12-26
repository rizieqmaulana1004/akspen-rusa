// Design-system lint (audit konsistensi 2026-12-16, PRIMITIF+P2).
// Run: node --test lib/designSystem.test.ts
//
// Scope note: this locks the shared primitives + the surfaces this
// batch owned (panduan/legal/pengaturan/profil + safe shared
// components). Studio/Nav/Konsol/Pasar files were being edited by
// parallel tracks and are NOT asserted here yet — extend SAFE_FILES
// as those tracks land instead of weakening the rules.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const SAFE_FILES = [
  "components/UiPrimitives.tsx",
  "components/GuideLayout.tsx",
  "components/ReaderGuideClient.tsx",
  "components/DocsClient.tsx",
  "components/LegalPage.tsx",
  "components/PengaturanClient.tsx",
  "components/PublicProfileClient.tsx",
  "components/GiftButton.tsx",
  "components/AdultContentGate.tsx",
  "components/AdultBadge.tsx",
  "components/Logo.tsx",
  "components/LogoLoader.tsx",
  "components/ModalShell.tsx",
  "components/ConfirmDialog.tsx",
  "components/MarketplaceUi.tsx",
  "components/AuthForm.tsx",
  "components/AuthRecovery.tsx",
  "components/CommentsInbox.tsx",
  "components/CoverUpload.tsx",
  "components/DailyCheckIn.tsx",
  "components/FanficUi.tsx",
  "components/FilterBar.tsx",
  "components/LibraryToggleButton.tsx",
  "components/LikeButton.tsx",
  "components/NotificationBell.tsx",
  "components/ReportButton.tsx",
  "components/SandboxCheckoutClient.tsx",
  "components/VerifyEmailClient.tsx",
  "components/AudiobookPlayer.tsx",
  "app/error.tsx",
  "app/not-found.tsx",
  "app/panduan/page.tsx",
  "app/panduan/studio/page.tsx",
  "app/legal/page.tsx",
];

test("z-scale resmi: named layers in tailwind + globals, no one-off z in safe files", () => {
  const tw = read("tailwind.config.ts");
  for (const layer of [
    "raised", "sticky", "header", "popover", "drawer",
    "sheet", "modal", "toast", "confirm",
  ]) {
    assert.match(tw, new RegExp(`${layer}:`), `tailwind zIndex.${layer}`);
  }
  const globals = read("app/globals.css");
  assert.match(globals, /--z-modal: 80/);
  assert.match(globals, /--z-confirm: 100/);
  for (const f of SAFE_FILES) {
    assert.doesNotMatch(read(f), /z-\[\d+\]/, `${f} one-off z-index`);
  }
  assert.match(read("components/ModalShell.tsx"), /z-modal/);
  assert.match(read("components/ConfirmDialog.tsx"), /layer="confirm"/);
});

test("semantic tokens: success/warning exist, dead tokens gone", () => {
  const tw = read("tailwind.config.ts");
  assert.match(tw, /success: \{/);
  assert.match(tw, /warning: \{/);
  for (const dead of ["headline:", "paper:", "mist:", "fade-up", '"4xl": "2rem"']) {
    assert.ok(!tw.includes(dead), `dead token still present: ${dead}`);
  }
  // radius: xl-4xl alias onto the 8px step; two shadow levels
  assert.match(tw, /xl: "8px"/);
  assert.match(tw, /"2xl": "8px"/);
});

test("no raw palette / hex in safe files", () => {
  const palette =
    /\b(text|bg|border|ring|accent|fill|stroke|divide)-(red|rose|emerald|green|amber|yellow|orange|slate|gray|zinc|sky|blue)-\d+/;
  for (const f of SAFE_FILES) {
    const src = read(f);
    assert.doesNotMatch(src, palette, `${f} raw palette class`);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{6}\b/, `${f} raw hex`);
  }
});

test("primitives: Modal/Drawer/Popover/StateBlock/Alert/PageHeader exist and are used", () => {
  const prim = read("components/UiPrimitives.tsx");
  for (const name of [
    "export function Modal",
    "export function Drawer",
    "export function Popover",
    "export function StateBlock",
    "export function Alert",
    "export function PageHeader",
    "export function EmptyState",
    "export function LoadingState",
    "export function Badge",
  ]) {
    assert.ok(prim.includes(name), `missing primitive ${name}`);
  }
  assert.match(prim, /z-drawer/);
  assert.match(prim, /z-popover/);
  // one empty/login/error language on owned surfaces
  assert.match(read("components/StudioEmptyState.tsx"), /StateBlock/);
  assert.match(read("components/MarketplaceUi.tsx"), /StateBlock/);
  assert.match(read("components/PengaturanClient.tsx"), /StateBlock/);
  assert.match(read("components/AdultContentGate.tsx"), /StateBlock/);
  // dead MarketplaceUi aliases removed
  const mp = read("components/MarketplaceUi.tsx");
  for (const dead of [
    "dangerButtonClass", "pillClass", "pillActiveClass",
    "smallButtonClass", "iconButtonClass", "cardPadClass",
  ]) {
    assert.ok(!mp.includes(`export const ${dead}`), `dead alias ${dead}`);
  }
});

test("globals: alert/state/page-header/dialog-title + 44px touch floor", () => {
  const globals = read("app/globals.css");
  for (const cls of [
    ".aks-alert-success", ".aks-alert-warning", ".aks-alert-danger",
    ".aks-state", ".aks-page-header", ".aks-dialog-title",
    ".aks-btn-danger-solid", ".aks-btn-lg", ".aks-card-pad-compact",
    ".aks-panel", ".aks-backdrop", ".aks-badge-success",
  ]) {
    assert.ok(globals.includes(cls), `missing ${cls}`);
  }
  assert.match(globals, /@media \(pointer: coarse\)/);
  assert.match(globals, /min-height: 44px !important/);
  assert.match(globals, /min-width: 44px !important/);
  // no sub-40 min-height utilities in safe files
  for (const f of SAFE_FILES) {
    assert.doesNotMatch(
      read(f),
      /min-h-\[(2\d|3\d)px\]/,
      `${f} sub-44px target`,
    );
  }
});

test("panduan pembaca + studio + indeks legal routes exist", () => {
  assert.ok(existsSync(join(root, "app/panduan/page.tsx")));
  assert.ok(existsSync(join(root, "app/panduan/studio/page.tsx")));
  assert.ok(existsSync(join(root, "app/legal/page.tsx")));
  assert.match(read("app/panduan/page.tsx"), /ReaderGuideClient/);
  assert.match(read("app/panduan/studio/page.tsx"), /DocsClient/);
  assert.match(read("app/legal/page.tsx"), /LegalIndex/);
  const sitemap = read("app/sitemap.ts");
  assert.match(sitemap, /\/panduan\/studio/);
  assert.match(sitemap, /"\/legal"/);
});

test("istilah Indonesia konsisten di permukaan aman", () => {
  // Gift/koin dihapus total: tombol hadiah stub kosong.
  const gift = read("components/GiftButton.tsx");
  assert.ok(gift.includes("export {};"), "GiftButton stub");
  assert.doesNotMatch(gift, /Beri Hadiah|Beri Gift/);
  const docs = read("components/DocsClient.tsx");
  assert.doesNotMatch(docs, /Di Marketplace|lewat Marketplace/);
  // AKSPEN has no Pekerjaan/marketplace creator surface.
  assert.doesNotMatch(docs, /Pekerjaan/);
  const reader = read("components/ReaderGuideClient.tsx");
  // AKSPEN tanpa koin/gift/check-in: panduan pembaca tidak lagi
  // mengajarkan Absen Harian/Hari Beruntun/Beri Hadiah; isinya
  // membaca, perpustakaan, komentar & laporan.
  assert.doesNotMatch(reader, /Absen Harian/);
  assert.doesNotMatch(reader, /Hari Beruntun/);
  assert.doesNotMatch(reader, /Beri Hadiah/);
  assert.match(reader, /Mulai belajar/);
  assert.match(reader, /Tes Pemahaman & Ujian Praktik/);
  const dict = read("lib/dictionaries.ts");
  assert.doesNotMatch(dict, /memberi gift/);
  assert.doesNotMatch(dict, /Buka Ruang Editor/);
});
