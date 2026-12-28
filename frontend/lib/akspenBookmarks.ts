// Bookmark gabungan card profil (Rizieq, 2026-12-28: bookmark
// di card profil, novel + materi). Logika murni penggabungan
// dua daftar backend jadi satu daftar urut terbaru disimpan;
// fetch-nya milik pemanggil (AppShell, hanya saat card dibuka).

export type AkspenBookmarkKind = "novel" | "materi";

export interface AkspenBookmarkItem {
  kind: AkspenBookmarkKind;
  slug: string;
  title: string;
  /** Baris kecil di bawah judul: penulis novel / tipe·tema materi. */
  subtitle: string;
  coverUrl: string | null;
  href: string;
  /** ISO waktu disimpan; kosong = tidak diketahui (paling bawah). */
  bookmarkedAt: string;
}

interface NovelBookmarkSource {
  slug: string;
  title: string;
  coverUrl: string | null;
  author: { displayName: string; penName?: string | null };
  bookmarkedAt: string | null;
}

interface MaterialBookmarkSource {
  slug: string;
  title: string;
  theme: string;
  type_name: string | null;
  image_url: string;
  bookmarked_at: string;
}

export function novelBookmarkItem(
  novel: NovelBookmarkSource,
): AkspenBookmarkItem {
  return {
    kind: "novel",
    slug: novel.slug,
    title: novel.title,
    subtitle: novel.author.penName?.trim() || novel.author.displayName,
    coverUrl: novel.coverUrl,
    href: `/novel/${novel.slug}`,
    bookmarkedAt: novel.bookmarkedAt ?? "",
  };
}

export function materialBookmarkItem(
  material: MaterialBookmarkSource,
  resolveImage: (url: string) => string,
): AkspenBookmarkItem {
  const subtitle = [material.type_name?.trim(), material.theme.trim()]
    .filter(Boolean)
    .filter((v, i, all) => all.indexOf(v) === i)
    .join(" · ");
  return {
    kind: "materi",
    slug: material.slug,
    title: material.title,
    subtitle: subtitle || "Materi",
    coverUrl: material.image_url
      ? resolveImage(material.image_url)
      : null,
    href: `/materi/${material.slug}`,
    bookmarkedAt: material.bookmarked_at,
  };
}

/**
 * Gabung bookmark novel + materi: terbaru disimpan dulu.
 * Waktu kosong/rusak jatuh ke bawah (bukan mengacak urutan
 * daftar asalnya: sort stabil menjaga urutan backend).
 */
export function mergeAkspenBookmarks(
  items: AkspenBookmarkItem[],
): AkspenBookmarkItem[] {
  const at = (item: AkspenBookmarkItem) => {
    const t = Date.parse(item.bookmarkedAt);
    return Number.isNaN(t) ? -Infinity : t;
  };
  return [...items].sort((a, b) => at(b) - at(a));
}
