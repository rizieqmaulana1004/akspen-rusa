// frontend/lib/pwaLocal.ts — simpan lokal PWA: riwayat materi
// yang pernah dibuka di perangkat ini (judul + slug saja, TANPA
// isi materi — isi tidak pernah disimpan offline). Dipakai
// halaman /offline buat jalan pintas sesudah koneksi balik.
// Draft nulis, pending flashcard, dan favorit tools sudah punya
// penyimpanan lokal masing-masing (draftBackup, toolShell).

export const MATERI_HISTORY_KEY = "akspen-materi-history";
export const MATERI_HISTORY_MAX = 20;

export interface MateriHistoryEntry {
  slug: string;
  title: string;
  openedAt: number;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function parseMateriHistory(
  raw: string | null,
): MateriHistoryEntry[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: MateriHistoryEntry[] = [];
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const { slug, title, openedAt } = item as Record<string, unknown>;
      if (typeof slug !== "string" || !SLUG_PATTERN.test(slug)) continue;
      if (typeof title !== "string" || !title.trim()) continue;
      if (seen.has(slug)) continue;
      seen.add(slug);
      out.push({
        slug,
        title: title.trim().slice(0, 200),
        openedAt:
          typeof openedAt === "number" && Number.isFinite(openedAt)
            ? openedAt
            : 0,
      });
      if (out.length >= MATERI_HISTORY_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function pushMateriHistory(
  history: MateriHistoryEntry[],
  entry: MateriHistoryEntry,
): MateriHistoryEntry[] {
  if (!SLUG_PATTERN.test(entry.slug) || !entry.title.trim()) return history;
  return [
    { ...entry, title: entry.title.trim().slice(0, 200) },
    ...history.filter((item) => item.slug !== entry.slug),
  ].slice(0, MATERI_HISTORY_MAX);
}

export function loadMateriHistory(): MateriHistoryEntry[] {
  try {
    return parseMateriHistory(window.localStorage.getItem(MATERI_HISTORY_KEY));
  } catch {
    return [];
  }
}

/** Catat materi yang benar-benar tampil; gagal simpan = diam. */
export function recordMateriOpened(slug: string, title: string): void {
  try {
    const next = pushMateriHistory(loadMateriHistory(), {
      slug,
      title,
      openedAt: Date.now(),
    });
    window.localStorage.setItem(MATERI_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Penyimpanan diblokir/penuh: riwayat cuma kemudahan.
  }
}
