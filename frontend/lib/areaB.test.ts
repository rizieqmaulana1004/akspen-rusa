// Area B (2026-12-26): copy Novelovia terlihat user +
// notifikasi AKSPEN, Reset kamus dihapus, modal bertumpuk
// Esc/fokus, sheet admin + menu Studio Materi, keyboard menu
// profil/notifikasi. Run: node --test lib/areaB.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("Reset tidak ada di permukaan kamus", () => {
  for (const f of [
    "components/CategoryFilter.tsx",
    "components/DictionaryList.tsx",
    "components/DictionaryPopup.tsx",
    "components/KbbiTools.tsx",
    "components/GlossaryTools.tsx",
    "components/ToolsExtra.tsx",
  ]) {
    const src = read(f);
    assert.ok(!/>\s*Reset\s*</.test(src), f);
    assert.ok(!src.includes("Hapus Filter"), f);
  }
});

test("modal bertumpuk: hanya lapisan teratas, kunci scroll refcount", () => {
  const shell = read("components/ModalShell.tsx");
  assert.match(shell, /modalStack/);
  assert.match(shell, /if \(!isTop\(\)\) return;/);
  assert.match(shell, /stopImmediatePropagation/);
  assert.match(shell, /lockBodyScroll\(\)/);
  assert.match(shell, /unlockBodyScroll\(\)/);
  assert.ok(!shell.includes("novelovia"), "marker internal AKSPEN");
  // Sheet admin numpang ModalShell yang sama.
  assert.match(read("components/AdminUi.tsx"), /<ModalShell label=\{title\}/);
});

test("keyboard menu profil + notifikasi + Studio Materi", () => {
  for (const f of [
    "components/AppShell.tsx",
    "components/NotificationBell.tsx",
    "components/StudioMateriClient.tsx",
  ]) {
    const src = read(f);
    assert.match(src, /handleMenuKeyDown/, f);
    assert.match(src, /data-menu-item/, f);
    assert.match(src, /ArrowDown/, f);
  }
  const helper = read("components/menuKeyboard.ts");
  assert.match(helper, /"Escape"/);
  assert.match(helper, /"Tab"/);
  assert.match(helper, /nextMenuIndex/);
});

test("notifikasi AKSPEN: kategori + copy bersih", () => {
  const bell = read("components/NotificationBell.tsx");
  assert.match(bell, /\["materi", "praktik", "system"\]/);
  for (const dead of ["koin", "Kontrak", "Fanfic", "Bab {chapter}"]) {
    assert.ok(!bell.includes(dead), dead);
  }
  const href = read("lib/notificationHref.ts");
  assert.ok(!href.includes('"/komunitas"'));
  assert.ok(!href.includes("/novel/"));
});
