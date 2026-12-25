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
  assert.match(bell, /rounded-\[18px\][^"]*backdrop-blur-xl/);
  assert.match(bell, /notifIcon\(n\.kind\)/);
  assert.match(bell, /bg-ice-soft\/50[^"]*font-semibold/);
  assert.match(bell, /rounded-full bg-ice-calm/);
  assert.match(bell, /notifMarkAllRead/);
  // Preferensi hanya di footer, bukan header lagi.
  assert.equal(bell.split("notifPreferences").length - 1, 1);
  assert.match(bell, /border-t[^"]*text-center/);
});

test("search B: panel blur, input pill + tutup, grup novel/penulis, chip riwayat", () => {
  const search = read("components/SearchCard.tsx");
  assert.match(search, /rounded-\[18px\][^"]*backdrop-blur-xl/);
  assert.match(search, /rounded-full border[^"]*px-4/);
  assert.match(search, /aria-label=\{t\.searchClose\}/);
  assert.match(search, /searchGroupNovels/);
  assert.match(search, /searchGroupAuthors/);
  assert.match(search, /profileHref\(author\.username, author\.id\)/);
  assert.match(search, /searchAuthors\(q\)/);
  assert.match(search, /aspect-\[2\/3\] w-10/);
  assert.match(search, /rounded-full border border-ink\/15 py-1 pl-3/);
  const dict = read("lib/dictionaries.ts");
  assert.match(dict, /searchHistory: "Pencarian Terakhir"/);
  assert.match(dict, /notifPreferences: "Pengaturan notifikasi"/);
});
