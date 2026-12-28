// Notifikasi A + Search B (Rizieq 2026-12-20): panel blur membulat,
// ikon kategori + belum-dibaca ice, footer pengaturan; search hasil
// berkelompok NOVEL/PENULIS, input pill + tutup, chip riwayat.
// Run: node --test lib/searchNotifPanel.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("notifikasi A: panel blur, ikon kategori, unread ice, footer pengaturan", () => {
  const bell = read("components/NotificationBell.tsx");
  assert.match(bell, /<AnchoredPanel/);
  assert.match(bell, /rounded-\[18px\]/);
  const panel = read("components/AnchoredPanel.tsx");
  assert.match(panel, /createPortal/);
  assert.match(panel, /bg-white\/90[^"]*backdrop-blur-xl/);
  assert.match(bell, /notifIcon\(n\.kind\)/);
  assert.match(bell, /bg-ice-soft\/50[^"]*font-semibold/);
  assert.match(bell, /rounded-full bg-ice-calm/);
  assert.match(bell, /notifMarkAllRead/);
  // Preferensi hanya di footer, bukan header lagi.
  assert.equal(bell.split("notifPreferences").length - 1, 1);
  assert.match(bell, /border-t[^"]*text-center/);
});

test("search AKSPEN: panel materi saja, tanpa grup novel/penulis", () => {
  const search = read("components/SearchCard.tsx");
  assert.match(search, /<ModalShell label=\{t\.searchLabel\}/);
  assert.match(search, /searchGroupNovels/);
  assert.match(search, /\/materi\//);
  assert.ok(!search.includes("searchGroupAuthors"));
  assert.ok(!search.includes("searchAuthors"));
  const dict = read("lib/dictionaries.ts");
  assert.match(dict, /searchLabel: "Cari materi"/);
  assert.match(dict, /notifPreferences: "Pengaturan notifikasi"/);
});
