// Ranking design (Rizieq 2026-12-20): variant A framed rows on
// Beranda, variant B podium 2-1-3 for contest/event ranking.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("row A: framed, medal numerals, honest readers metric", () => {
  const list = read("components/RankingList.tsx");
  assert.ok(list.includes("rounded-2xl border border-ink/10"));
  assert.ok(list.includes("dark:border-white/10"));
  assert.ok(list.includes("#d99a00"), "gold 1");
  assert.ok(list.includes("#8b98a5"), "silver 2");
  assert.ok(list.includes("#b06a35"), "bronze 3");
  assert.ok(list.includes("novel.readsCount"), "real metric");
  assert.ok(list.includes("t.readersLabel"), "honest label");
  assert.ok(list.includes("aspect-[2/3] w-11"), "small whole cover");
});

test("podium B: 2-1-3 order, rows 4-10, click to detail", () => {
  const list = read("components/RankingList.tsx");
  assert.ok(list.includes("[top[1], top[0], top[2]]"));
  assert.ok(list.includes("top.slice(3)"));
  assert.ok(list.includes("rank={i + 4}"));
  assert.ok(list.includes("href={`/novel/${novel.id}`}"));
});

test("installed: Beranda rows + Jelajahi ranking podium", () => {
  const home = read("components/HomeClient.tsx");
  assert.ok(home.includes('from "@/components/RankingList"'));
  assert.ok(home.includes("<RankingRow"));
  const browse = read("components/BrowseClient.tsx");
  assert.ok(browse.includes("<RankingPodium novels={browse.slice(0, 10)}"));
  assert.ok(browse.includes("rank={i + 11}"), "rest stays ranked");
});

test("admin Beranda: urutan + tampil/sembunyi section; reader ranking tetap", () => {
  // Halaman lama /admin/home digabung ke panel Beranda /admin.
  assert.ok(read("app/admin/home/page.tsx").includes("/admin#beranda"));
  const admin = read("components/AdminNovelsSections.tsx");
  assert.ok(admin.includes("adminMoveHomeSection"), "admin reorders");
  assert.ok(admin.includes("isVisible: e.target.checked"), "admin hides");
  const home = read("components/HomeClient.tsx");
  assert.ok(home.includes('displayStyle === "podium"'), "reader podium");
  assert.ok(home.includes('displayStyle === "rows"'), "reader rows");
  assert.ok(home.includes("section.showRankBadge"), "reader badge toggle");
  assert.ok(home.includes("sortByRankMetric"), "reader metric order");
});

test("home section titles: short rounded ice-blue accent line (variant C)", () => {
  const home = read("components/HomeClient.tsx");
  const lines = home.match(/h-0\.5 w-14 rounded-full bg-ice/g) ?? [];
  // Satu definisi di SectionHeading untuk semua section Beranda.
  // Section CTA marketplace dicabut di AKSPEN (return null),
  // jadi tidak ada judul CTA kedua dengan garis aksen sendiri.
  assert.equal(lines.length, 1);
  assert.ok(home.includes("function SectionHeading"));
  assert.ok(home.includes('if (section.kind === "cta") return null;'));
  // Beranda tanpa welcome/Materi Terbaru sebagai section bawaan:
  // extras AKSPEN dirender terpisah, bukan section judul lama.
  assert.ok(!home.includes("Materi Terbaru"));
});
