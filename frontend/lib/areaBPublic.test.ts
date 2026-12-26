// Area B publik (2026-12-27): popup/Beranda/Materi/Tools/
// Tanya AI tamu/auth/navbar/SEO. Run: node --test lib/areaBPublic.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  materiBodyWordCount,
  materiDurationLabel,
  materiDurationMinutes,
} from "./akspenMateri.ts";
import { TOOL_OPTIONS, toolOption } from "./toolsList.ts";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("durasi materi dari kata, bukan teks admin tidak masuk akal", () => {
  assert.equal(materiDurationMinutes(1800, "1 menit"), 10);
  assert.equal(materiDurationLabel(5400, ""), "±30 menit");
  assert.equal(materiDurationLabel(0, "8 menit"), "±8 menit");
  assert.equal(materiDurationLabel(0, "999 menit"), "");
  assert.equal(materiBodyWordCount("satu dua ![gambar](/x.png) tiga"), 3);
});

test("tools: urutan kanonis, ikon beda, nama analisis jelas", () => {
  const icons = TOOL_OPTIONS.map((t) => t.icon);
  assert.equal(new Set(icons).size, icons.length);
  assert.equal(toolOption("analisis-dialog")?.name, "Analisis Dialog");
  assert.equal(toolOption("analisis-narasi")?.name, "Analisis Narasi");
  assert.equal(toolOption("tidak-ada"), undefined);
  const registry = read("components/ToolsRegistry.tsx");
  assert.match(registry, /TOOL_OPTIONS\.map/);
  const page = read("app/tools/[slug]/page.tsx");
  assert.match(page, /generateMetadata/);
  assert.match(page, /notFound\(\)/);
});

test("h1 tiap tool, bukan h2", () => {
  for (const f of [
    "components/ToolsExtra.tsx",
    "components/KbbiTools.tsx",
    "components/GlossaryTools.tsx",
    "components/AiAnalysisTools.tsx",
    "components/ToolsBelajarClient.tsx",
  ]) {
    assert.match(read(f), /<h1[ >]/, f);
  }
});

test("popup reserve aspect + label centang 44", () => {
  const popup = read("components/PengumumanPopup.tsx");
  assert.match(popup, /aspect-\[4\/5\]/);
  assert.match(popup, /min-h-\[44px\][^"]*text-\[13px\]/);
});

test("hero satu aksi utama + Beranda tools ikon dan Tanya AI", () => {
  const home = read("components/BerandaBelajar.tsx");
  const hero = home.slice(home.indexOf("function HeroBelajar"), home.indexOf("function MateriTerbaru"));
  assert.equal((hero.match(/aks-btn-primary/g) ?? []).length, 1);
  assert.match(home, /"tanya-ai", "kbbi"/);
  assert.match(home, /tool\.icon/);
});

test("kamus bahasa satu search + label bahasa terlihat", () => {
  const extra = read("components/ToolsExtra.tsx");
  assert.ok(!extra.includes("listQuery"));
  assert.ok(!extra.includes("langQuery"));
  assert.match(extra, /Bahasa kata/);
  assert.match(extra, /Contoh: cinta, rumah, cerita/);
});

test("auth: redirect login, konfirmasi, timeout, fokus, dev guard", () => {
  const auth = read("components/AuthForm.tsx");
  assert.match(auth, /decidedRef/);
  assert.match(auth, /confirm-password/);
  assert.match(auth, /setTimeout\(\(\) => reject\(new Error\("timeout"\)\), 5000\)/);
  assert.match(auth, /getElementById\(firstId\)/);
  assert.match(auth, /NODE_ENV !== "production"/);
  const recovery = read("components/AuthRecovery.tsx");
  assert.match(recovery, /Minta Tautan Baru/);
  const verify = read("components/VerifyEmailClient.tsx");
  assert.match(verify, /safeNextPath\(searchParams\.get\("next"\)\)/);
  assert.match(verify, /NODE_ENV !== "production"/);
});

test("site URL produksi bukan localhost + sitemap tools", () => {
  const site = read("lib/site.ts");
  assert.match(site, /https:\/\/akspenrusa\.my\.id/);
  assert.match(site, /NODE_ENV === "production"/);
  assert.match(read("app/sitemap.ts"), /TOOL_OPTIONS\.map/);
  assert.ok(!read("app/manifest.ts").includes("Novel Member"));
});

test("chrome opacity 70 + toggle tema tamu + search tutup/label", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes("bg-white/95"));
  assert.match(shell, /<ThemeToggle compact \/>/);
  assert.match(shell, /bg-white\/70[^"]*backdrop-blur-xl/);
  const search = read("components/SearchCard.tsx");
  assert.match(search, /Tutup pencarian/);
  assert.match(search, /Kata kunci materi/);
});

test("hitung kata empty ringkas + prompt satu utama + tanya ai daftar", () => {
  const client = read("components/ToolsBelajarClient.tsx");
  // Empty ringkas: satu baris status + tombol hasil nonaktif,
  // statistik lengkap baru di popup sesudah ada teks.
  assert.match(client, /Tulis atau tempel teks, hitungannya langsung jalan\./);
  assert.match(client, /disabled=\{!hasText\}/);
  assert.match(client, /\/register\?next=\/tools\/tanya-ai/);
  const ai = read("components/AiAnalysisTools.tsx");
  assert.match(ai, /generated && !popupOpen/);
});
