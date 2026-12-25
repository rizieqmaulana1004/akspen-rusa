// Konfigurasi Beranda AKSPEN yang masih hidup (pivot belajar
// 2026-12-25: novel dihapus total dari UI publik). Beranda
// belajar (hero, materi terbaru, jalur badge, Tanya AI,
// praktik) dirender BerandaBelajar; dari config admin hanya
// pengumuman yang masih tampil. Event dihapus total
// (Rizieq, 2026-12-26). Field lama di backend
// (hero_*, materi/novel pilihan, section "materi"/"novel")
// boleh tertinggal di database, tapi tidak boleh dirender di
// Beranda publik dan tidak boleh ditawarkan lagi di UI admin —
// normalize di bawah membuangnya setiap config dibaca maupun
// disimpan, jadi config lama yang masih terisi pun tidak bisa
// memunculkannya lagi.

import type { AkspenHomeConfig, AkspenHomeSection } from "./akspen";

/** Section Beranda yang masih relevan, urutan bawaan. */
export const AKSPEN_HOME_SECTION_IDS = ["pengumuman"] as const;

export const AKSPEN_HOME_DEFAULT_SECTIONS: AkspenHomeSection[] = [
  { id: "pengumuman", title: "Pengumuman", visible: true, sort: 10 },
];

/**
 * Section yang boleh tampil/diatur: hanya pengumuman. Section mati (mis. "materi"/"novel" dari config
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
 * materi/novel hero/pilihan, section materi/novel) sebelum
 * dirender, ditampilkan di admin, atau disimpan kembali.
 * Pengumuman dan tampil/urutan section hidup dipertahankan;
 * field event lama dikosongkan supaya tidak bisa muncul lagi.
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
    featured_novel_slugs: [],
    event_title: "",
    event_text: "",
    event_visible: false,
    sections: liveAkspenHomeSections(config.sections),
  };
}
