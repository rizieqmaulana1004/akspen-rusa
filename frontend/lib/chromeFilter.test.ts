// Wilayah A chrome + filter (audit 2026-12-27): permukaan
// menu/popup 100% solid terbaca, portal keluar header,
// klik-luar auto-hide, bottom nav label semua tab, index Tools
// satu tombol Filter popup radio, sort masuk popup tanpa Reset.
// Run: node --test lib/chromeFilter.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("permukaan popup 100% solid, promosi Beranda pengecualian, teks sekunder dinaikkan", () => {
  const css = read("app/globals.css");
  // Popup 100% solid (Rizieq 2026-12-28); chrome melayang tetap 70%,
  // popup promosi Beranda tetap 90% + blur seperti awal.
  assert.match(css, /\.aks-dropdown, \.aks-popover[\s\S]*?background-color: rgb\(255 255 255\) !important/);
  assert.match(css, /background-color: rgb\(24 28 36\) !important/);
  assert.match(css, /\.aks-modal-panel\.aks-promo-panel \{\s*background-color: rgb\(255 255 255 \/ 0\.9\) !important/);
  assert.match(css, /\.aks-scroll-visible \{/);
  assert.match(css, /\.aks-glass-chrome \{\s*background-color: rgb\(255 255 255 \/ 0\.7\) !important/);
  assert.match(css, /blur\(64px\) saturate\(1\.6\) brightness\(1\.12\) !important/);
  assert.match(css, /blur\(64px\) saturate\(1\.3\) brightness\(0\.58\) !important/);
  assert.match(css, /\.aks-glass-chrome/);
  assert.match(css, /blur\(40px\) saturate\(1\.55\) brightness\(1\.09\) !important/);
  // Teks redup di panel/menu/popup naik ke ink/80, white/82.
  assert.match(css, /\[role="menu"\] \.text-ink\\\/50/);
  assert.match(css, /color: rgb\(27 39 64 \/ 0\.8\) !important/);
  assert.match(css, /color: rgb\(255 255 255 \/ 0\.82\) !important/);
  assert.match(css, /\.aks-modal-panel:not\(\.aks-modal-bare\) \.aks-meta/);
});

test("menu profil + notifikasi portal keluar header, klik luar tutup", () => {
  const panel = read("components/AnchoredPanel.tsx");
  assert.match(panel, /createPortal\(/);
  assert.match(panel, /document\.body/);
  assert.match(panel, /getBoundingClientRect/);
  for (const f of ["components/AppShell.tsx", "components/NotificationBell.tsx"]) {
    const src = read(f);
    assert.match(src, /<AnchoredPanel/, f);
    assert.match(src, /addEventListener\("pointerdown"/, f);
    // Klik di panel portal bukan klik luar.
    assert.match(src, /PanelRef\.current\?\.contains\(target\)|panelRef\.current\?\.contains\(target\)/, f);
    assert.ok(!src.includes('addEventListener("mousedown"'), f);
  }
});

test("backdrop popup lebih gelap + blur, panel 100% solid", () => {
  const shell = read("components/ModalShell.tsx");
  assert.match(shell, /bg-ink\/50 backdrop-blur-lg dark:bg-black\/65/);
  assert.match(shell, /bg-white backdrop-blur-2xl/);
});

test("bottom nav label semua tab, target 52px", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes("{item.active && ("));
  assert.match(shell, /min-h-\[52px\] min-w-0 flex-1 basis-0 flex-col/);
  assert.match(shell, /\{item\.shortLabel\}/);
});

test("index Tools: satu Filter popup radio, tanpa chip kategori", () => {
  const registry = read("components/ToolsRegistry.tsx");
  const index = registry.slice(
    registry.indexOf("export function ToolsIndex"),
    registry.indexOf("export function ToolPage"),
  );
  assert.match(index, /<ToolFilterBar/);
  assert.match(index, /title="Filter Tools"/);
  assert.match(index, /allLabel: "Semua Kategori"/);
  assert.match(index, /label: "Nama A–Z"/);
  assert.ok(!index.includes('role="group" aria-label="Filter kategori tools"'));
  assert.ok(!index.includes('["Semua", ...TOOL_CATEGORIES]'));
});

test("filter bersama: sort di popup, tanpa Reset, pill aktif x", () => {
  const toolFilter = read("components/ToolFilter.tsx");
  assert.match(toolFilter, /title="Urutkan"/);
  assert.match(toolFilter, /Hapus urutan/);
  assert.ok(!/>\s*Reset\s*</.test(toolFilter));
  assert.ok(!toolFilter.includes("<select"));
  const category = read("components/CategoryFilter.tsx");
  assert.match(category, /<ToolFilterBar/);
  assert.ok(!category.includes("<select"));
  assert.ok(!/>\s*Reset\s*</.test(category));
});

test("aksesibilitas: kontras teks sekunder bersama >= ink/70", () => {
  const css = read("app/globals.css");
  // ink/60 = 4.13:1, ink/70 = 5.61:1 di putih (teks kecil butuh 4.5).
  assert.match(css, /\.aks-kicker \{[^}]*text-ink\/70/);
  assert.match(css, /\.aks-meta \{[^}]*text-ink\/70/);
  assert.match(css, /\.aks-stat-label \{[^}]*text-ink\/70/);
  assert.match(css, /\.aks-caption \{[^}]*text-ink\/70/);
  assert.match(css, /placeholder:text-ink\/65/);
  assert.ok(!css.includes("placeholder:text-ink/35"));
  // Fokus gelap ice-bright, bukan ice redup.
  assert.match(css, /\.dark :focus-visible \{\s*outline-color: var\(--aks-ice-bright\);/);
  for (const f of [
    "components/AppShell.tsx",
    "components/NotificationBell.tsx",
    "components/SearchCard.tsx",
  ]) {
    const src = read(f);
    assert.ok(!/text-ink\/(50|55|60)\b/.test(src), f);
  }
});

test("aksesibilitas: aria menu/dialog + label-in-name bottom nav", () => {
  const shell = read("components/AppShell.tsx");
  assert.match(shell, /aria-label=\{t\.navLabel === "Navigasi utama" \? "Navigasi bawah"/);
  assert.match(shell, /`\$\{item\.shortLabel\} \(\$ \{item\.label\}\)`|`\$\{item\.shortLabel\} \(\$\{item\.label\}\)`/);
  assert.match(shell, /<div role="group" className="mt-1\.5/);
  assert.ok(!shell.includes("<dl className=\"relative mt-3.5"));
  const bell = read("components/NotificationBell.tsx");
  assert.match(bell, /role="dialog"/);
  assert.match(bell, /aria-haspopup="dialog"/);
  assert.ok(!bell.includes('role="menuitem"'));
  const panel = read("components/AnchoredPanel.tsx");
  assert.match(panel, /role\?: "menu" \| "dialog"/);
});

test("aksesibilitas: target radio/checkbox 24px, label 44px", () => {
  for (const f of [
    "components/FilterBar.tsx",
    "components/ToolFilter.tsx",
    "components/NotificationBell.tsx",
  ]) {
    const src = read(f);
    assert.match(src, /h-6 w-6 shrink-0 (cursor-pointer )?accent-ice-deep/, f);
    assert.ok(!src.includes('h-[18px] w-[18px] shrink-0 cursor-pointer accent-ice-deep'), f);
  }
});
