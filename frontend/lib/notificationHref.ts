// Deep link notifikasi AKSPEN RUSA. Baris lama warisan
// Novelovia (bab novel, Komunitas, Pesan/Fanshub, kontrak,
// marketplace, studio pekerja, koin) tidak boleh mendaratkan
// member di route mati/redirect: semuanya dialihkan ke
// permukaan AKSPEN yang hidup. Saran suntingan di tulisan
// pribadi tetap masuk Studio Sastra. Href non-internal
// (skema/host lain) tidak pernah diikuti dari notifikasi.

const DEAD_PREFIX =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:novel|jelajahi|library|komunitas|acara|chat|coins|marketplace|contracts|jobs|editor|translator|illustrator|voice|adaptasi|lists)(?:\/|\?|#|$)/;
const DEAD_STUDIO =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?studio\/(?:editor|translator|illustrator|voice)(?:\/|\?|#|$)/;

// Bab baru penulis yang diikuti (Rizieq, 2026-12-29): satu-
// satunya kind yang boleh mendarat di /novel/... AKSPEN yang
// hidup. Kind final backend "akspen_chapter_new" membawa
// href /novel/{slug}/chapter/{number} + payload actor_name,
// novel_title, chapter_number, chapter_title (tanpa
// novel_slug), jadi href-nya di-whitelist hanya bila persis
// pola bab novel itu; payload novel_slug bila ada tetap
// diutamakan. Kind warisan chapter_new tetap mati.
const NEW_CHAPTER_KINDS = new Set([
  "akspen_chapter_new",
  "author_new_chapter",
  "followed_author_new_chapter",
  "akspen_novel_new_chapter",
]);
const NOVEL_CHAPTER_HREF = /^\/novel\/[^/?#]+\/chapter\/\d+\/?$/;

export function notificationHref(notification: {
  kind: string;
  href: string;
  payload: {
    novel_slug?: string;
    novel_id?: string;
    chapter_number?: number;
    materi_slug?: string;
    // Nama payload backend AKSPEN (material_comment/praktik).
    material_slug?: string;
  };
}): string {
  const { kind, href, payload } = notification;
  if (NEW_CHAPTER_KINDS.has(kind)) {
    if (payload.novel_slug) {
      return typeof payload.chapter_number === "number" &&
        payload.chapter_number >= 1
        ? `/novel/${encodeURIComponent(payload.novel_slug)}/chapter/${payload.chapter_number}`
        : `/novel/${encodeURIComponent(payload.novel_slug)}`;
    }
    if (href && NOVEL_CHAPTER_HREF.test(href)) return href;
    return "/";
  }
  // Kiriman praktik baru menunggu penilaian staff: langsung ke
  // antrean praktik panel admin, bukan Beranda panel.
  if (kind === "practice_submitted") {
    return "/admin#antrean-praktik";
  }
  const materiSlug = payload.material_slug ?? payload.materi_slug;
  if (
    materiSlug &&
    (kind === "material_comment" ||
      kind === "material_comment_reply" ||
      kind === "practice_reviewed" ||
      payload.materi_slug)
  ) {
    return `/materi/${encodeURIComponent(materiSlug)}`;
  }
  if (
    kind === "suggestion_new" &&
    payload.novel_slug &&
    typeof payload.chapter_number === "number" &&
    payload.chapter_number >= 1
  ) {
    return `/studio/write/${encodeURIComponent(payload.novel_slug)}/${payload.chapter_number}`;
  }
  if (
    !href ||
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.includes("tab=fanshub") ||
    href.includes("view=comments") ||
    DEAD_PREFIX.test(href) ||
    DEAD_STUDIO.test(href)
  ) {
    return kind.startsWith("comment") || kind.startsWith("material_comment")
      ? "/materi"
      : kind === "practice_reviewed"
        ? "/praktik"
        : "/";
  }
  return href;
}
