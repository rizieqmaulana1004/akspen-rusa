// Algoritma variasi Beranda (Rizieq 2026-12-20): section
// rekomendasi/grid tidak menampilkan urutan basi yang sama
// persis tiap refresh. Skor = interaksi (log pembaca + suka)
// berbobot kesegaran update, dikali jitter ber-seed per refresh
// (±25%). Novel baru/baru update naik, yang ramai tetap di
// atas secara umum, urutan bergeser tiap muat ulang. Section
// berperingkat resmi (Peringkat 10 Teratas, rows/podium admin,
// kontes, manual) TIDAK lewat sini — tetap deterministik
// sesuai metrik. Seed sama = urutan sama (stabil satu sesi).

import type { Novel } from "./mock";

/** Deterministic 0..1 hash of seed+id (FNV-1a). */
export function seededUnit(seed: string, id: string): number {
  let hash = 0x811c9dc5;
  const text = `${seed}:${id}`;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0xffffffff;
}

export function novelFeedScore(
  novel: Novel,
  seed: string,
  now: number = Date.now(),
): number {
  const interaction =
    Math.log1p(Math.max(0, novel.readsCount)) +
    1.5 * Math.log1p(Math.max(0, novel.likesCount));
  const updated = Date.parse(novel.updatedAt || novel.createdAt);
  const ageHours = Number.isFinite(updated)
    ? Math.max(0, (now - updated) / 3_600_000)
    : 24 * 30;
  // Kesegaran: bonus besar untuk update < 3 hari, meluruh halus.
  const freshness = 10 * Math.exp(-ageHours / 72);
  const jitter = 0.75 + 0.5 * seededUnit(seed, novel.id);
  return (2 + interaction + freshness) * jitter;
}

/** Weighted variation, no duplicates, input untouched. */
export function varyNovelOrder(
  novels: Novel[],
  seed: string,
  now: number = Date.now(),
): Novel[] {
  if (!seed || novels.length < 2) return [...novels];
  const seen = new Set<string>();
  return novels
    .filter((novel) => {
      if (seen.has(novel.id)) return false;
      seen.add(novel.id);
      return true;
    })
    .map((novel) => ({ novel, score: novelFeedScore(novel, seed, now) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.novel);
}

/** Fresh seed per page load/refresh. */
export function newFeedSeed(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
