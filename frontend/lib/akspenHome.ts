// Konfigurasi Beranda AKSPEN yang masih hidup (Rizieq,
// 2026-12-25: "materi di halaman materi aja, gausah pake
// welcome nya juga"). Kartu sambutan dan section Materi
// Terbaru sudah dihapus dari Beranda; materi hanya tampil di
// halaman Materi. Field lama di backend (hero_*, materi
// pilihan, section "materi") boleh tertinggal di database,
// tapi tidak boleh dirender di Beranda publik dan tidak boleh
// ditawarkan lagi di UI admin — normalize di bawah membuangnya
// setiap config dibaca maupun disimpan, jadi config lama yang
// masih terisi pun tidak bisa memunculkannya lagi.

import type { AkspenHomeConfig, AkspenHomeSection } from "./akspen";

/** Section Beranda yang masih relevan, urutan bawaan. */
export const AKSPEN_HOME_SECTION_IDS = [
  "pengumuman",
  "event",
  "novel",
] as const;

export const AKSPEN_HOME_DEFAULT_SECTIONS: AkspenHomeSection[] = [
  { id: "pengumuman", title: "Pengumuman", visible: true, sort: 10 },
  { id: "event", title: "Event Berjalan", visible: true, sort: 20 },
  { id: "novel", title: "Novel Pilihan Member", visible: true, sort: 30 },
];

/**
 * Section yang boleh tampil/diatur: hanya pengumuman, event,
 * dan novel pilihan. Section mati (mis. "materi" dari config
 * lama) dan duplikat dibuang; section hidup yang belum ada di
 * config dilengkapi dengan bawaan supaya admin tetap bisa
 * mengatur tampil/urutan ketiganya.
 */
export function liveAkspenHomeSections(
  sections: readonly AkspenHomeSection[] | undefined,
): AkspenHomeSection[] {
  const live = new Set<string>(AKSPEN_HOME_SECTION_IDS);
  const seen = new Set<string>();
  const kept: AkspenHomeSection[] = [];
  for (const section of sections ?? []) {
    if (!live.has(section.id) || seen.has(section.id)) continue;
    seen.add(section.id);
    kept.push(section);
  }
  let nextSort =
    kept.reduce((max, section) => Math.max(max, section.sort), 0) + 10;
  for (const fallback of AKSPEN_HOME_DEFAULT_SECTIONS) {
    if (seen.has(fallback.id)) continue;
    kept.push({ ...fallback, sort: nextSort });
    nextSort += 10;
  }
  return kept.sort((a, b) => a.sort - b.sort);
}

/**
 * Bersihkan config Beranda dari field mati (sambutan hero,
 * materi hero/pilihan, section materi) sebelum dirender,
 * ditampilkan di admin, atau disimpan kembali. Pengumuman,
 * event yang ditonjolkan, novel pilihan member, dan
 * tampil/urutan section hidup dipertahankan apa adanya.
 */
export function normalizeAkspenHomeConfig(
  config: AkspenHomeConfig,
): AkspenHomeConfig {
  return {
    ...config,
    hero_title: "",
    hero_text: "",
    hero_novel_slug: "",
    hero_material_slug: "",
    featured_material_slugs: [],
    sections: liveAkspenHomeSections(config.sections),
  };
}
