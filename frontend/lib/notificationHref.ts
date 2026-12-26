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
