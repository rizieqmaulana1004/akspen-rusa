// Novel member AKSPEN RUSA: tipe + normalisasi respons API
// /api/v1/akspen-novels (publish gratis sesama member, tanpa
// koin). Modul polos tanpa impor browser supaya bisa diuji
// node --test; klien fetch-nya di lib/akspenNovel.ts.
//
// Bentuk persis kontrak backend 000127 (/tmp/akspen-novel-api.md):
// kartu novel snake_case, publication_status hanya di konteks
// mine/pratinjau/publish/admin, liked_by_me/bookmarked_by_me/
// my_rating hanya bila login, rating_avg/my_rating null bila
// belum ada. Alias lama tetap diterima defensif, tapi yang
// dikirim frontend selalu bentuk kontrak di lib/akspenNovel.ts.

export interface AkspenNovelAuthor {
  id: string;
  displayName: string;
  username: string | null;
  penName: string;
  avatarUrl: string | null;
  /** Penonton login mengikuti penulis ini (following_by_me);
   *  false untuk tamu / field tidak dikirim backend. */
  followingByMe: boolean;
  /** Jumlah pengikut penulis (follower_count); null bila
   *  backend tidak mengirimnya di permukaan ini. */
  followerCount: number | null;
}

export type AkspenPublicationStatus =
  | "published"
  | "unpublished"
  | "taken_down";

export interface AkspenNovelTag {
  slug: string;
  label: string;
}

export type AkspenNovelStatus = "ongoing" | "completed" | "hiatus";

/** Satu aspek rubrik Penilaian Admin. */
export interface AkspenNovelAdminReviewRubricItem {
  aspect: string;
  score: number;
  max: number;
}

/** Penilaian Admin (admin_review): rubrik + catatan penilai.
 *  Detail novel hanya menampilkan yang published; panel admin
 *  melihat draf juga. */
export interface AkspenNovelAdminReview {
  rubric: AkspenNovelAdminReviewRubricItem[];
  total: number;
  maxTotal: number;
  strengths: string;
  problems: string;
  suggestions: string;
  reviewerName: string;
  published: boolean;
  updatedAt: string | null;
}

/** Rubrik bawaan popup Nilai di panel admin: 5 aspek × maks 20. */
export const AKSPEN_ADMIN_REVIEW_ASPECTS: readonly string[] = [
  "Alur & Konflik",
  "Tokoh",
  "Dialog",
  "Deskripsi & Suasana",
  "Bahasa & Ejaan",
];
export const AKSPEN_ADMIN_REVIEW_ASPECT_MAX = 20;

export interface AkspenNovel {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  genre: string;
  coverUrl: string | null;
  status: AkspenNovelStatus;
  /** Terbit ke katalog member (publication_status === published;
   *  katalog publik tanpa field itu berarti terbit). */
  isPublic: boolean;
  /** Hanya konteks mine/pratinjau/publish/admin; null di katalog. */
  publicationStatus: AkspenPublicationStatus | null;
  takedownAt: string | null;
  takedownReason: string | null;
  isAdult: boolean;
  language: string;
  author: AkspenNovelAuthor;
  tags: string[];
  tagItems: AkspenNovelTag[];
  chapterCount: number;
  readsCount: number;
  likesCount: number;
  bookmarksCount: number;
  commentsCount: number;
  ratingAvg: number;
  ratingCount: number;
  /** State penonton login; null/false untuk tamu. */
  liked: boolean;
  bookmarked: boolean;
  myRating: number | null;
  /** Milik penonton sendiri (tombol kelola, bukan like/rating). */
  mine: boolean;
  publishedAt: string | null;
  updatedAt: string | null;
  /** Waktu saya menyimpan novel ini; hanya di daftar bookmark. */
  bookmarkedAt: string | null;
  latestChapterNumber: number | null;
  latestChapterTitle: string | null;
  latestChapterPublishedAt: string | null;
  /** Penilaian Admin; null bila belum dinilai / tidak dikirim. */
  adminReview: AkspenNovelAdminReview | null;
}

export interface AkspenNovelChapterMeta {
  id: string;
  number: number;
  label: string;
  title: string;
  wordCount: number;
  /** Pratinjau penulis/staff: bab draf ikut tampil false. */
  published: boolean;
  commentsCount: number;
  publishedAt: string | null;
  /** Terjadwal: published=false + scheduledAt masa depan;
   *  null bila tidak terjadwal. */
  scheduledAt: string | null;
  updatedAt: string | null;
}

/** Status bab lapisan AKSPEN dari flag published/scheduledAt. */
export type AkspenChapterStatus = "published" | "scheduled" | "draft";

export function akspenChapterStatus(
  published: boolean,
  scheduledAt: string | null | undefined,
): AkspenChapterStatus {
  if (published) return "published";
  if (scheduledAt && !Number.isNaN(Date.parse(scheduledAt))) {
    return "scheduled";
  }
  return "draft";
}

/** Tanggal jadwal tampil selalu WIB (Asia/Jakarta), mis.
 *  "28 Des 2026, 19.00 WIB". String kosong bila tak valid. */
export function formatAkspenScheduleWib(
  iso: string | null | undefined,
  lang: string = "id",
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const text = date.toLocaleString(lang === "id" ? "id-ID" : "en-US", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return lang === "id" ? `${text} WIB` : `${text} (WIB)`;
}

export interface AkspenNovelChapter extends AkspenNovelChapterMeta {
  body: string;
  authorNote: string;
}

export interface AkspenNovelComment {
  id: string;
  parentId: string | null;
  body: string;
  createdAt: string;
  mine: boolean;
  chapterNumber: number | null;
  author: AkspenNovelAuthor & { role: string };
  replies: AkspenNovelComment[];
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

function str(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return "";
}

function num(...values: unknown[]): number {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

function bool(...values: unknown[]): boolean {
  for (const value of values) {
    if (typeof value === "boolean") return value;
    if (value === 1 || value === "true") return true;
    if (value === 0 || value === "false") return false;
  }
  return false;
}

function nullableNum(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Ambil daftar dari amplop respons apa pun yang masuk akal. */
export function novelListFrom(data: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  const root = rec(data);
  for (const key of [...keys, "novels", "items", "data", "results"]) {
    if (Array.isArray(root[key])) return root[key] as unknown[];
  }
  return [];
}

export function toAkspenNovelAuthor(raw: unknown): AkspenNovelAuthor {
  const a = rec(raw);
  return {
    id: str(a.id, a.author_id, a.user_id),
    displayName:
      str(a.display_name, a.displayName, a.pen_name, a.penName, a.name) ||
      "Member AKSPEN RUSA",
    username: str(a.username) || null,
    penName: str(a.pen_name, a.penName),
    avatarUrl: str(a.avatar_url, a.avatarUrl) || null,
    followingByMe: bool(
      a.following_by_me,
      a.followingByMe,
      a.is_following,
      a.isFollowing,
    ),
    followerCount: nullableNum(
      a.follower_count,
      a.followerCount,
      a.followers_count,
      a.followersCount,
    ),
  };
}

function toStatus(raw: unknown): AkspenNovelStatus {
  const value = str(raw).toLowerCase();
  if (value === "completed" || value === "tamat" || value === "selesai") {
    return "completed";
  }
  if (value === "hiatus") return "hiatus";
  return "ongoing";
}

export function novelStatusText(status: AkspenNovelStatus): string {
  if (status === "completed") return "Tamat";
  if (status === "hiatus") return "Hiatus";
  return "Berlanjut";
}

function toTagItems(raw: unknown): AkspenNovelTag[] {
  return list(raw)
    .map((tag) => {
      if (typeof tag === "string") {
        const label = tag.trim();
        return { slug: label, label };
      }
      const t = rec(tag);
      const label = str(t.label_id, t.label, t.name, t.slug);
      return { slug: str(t.slug) || label, label };
    })
    .filter((tag) => Boolean(tag.label));
}

function toPublicationStatus(
  raw: unknown,
): AkspenPublicationStatus | null {
  const value = str(raw).toLowerCase();
  if (
    value === "published" ||
    value === "unpublished" ||
    value === "taken_down"
  ) {
    return value;
  }
  return null;
}

/** Parse admin_review kontrak backend; null bila absen/null.
 *  total/maxTotal jatuh ke jumlah rubrik bila backend tidak
 *  mengirimnya. */
export function toAkspenNovelAdminReview(
  raw: unknown,
): AkspenNovelAdminReview | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = rec(raw);
  const rubric = list(r.rubric)
    .map((item) => {
      const i = rec(item);
      return {
        aspect: str(i.aspect, i.label, i.name),
        score: num(i.score),
        max: num(i.max, i.max_score) || AKSPEN_ADMIN_REVIEW_ASPECT_MAX,
      };
    })
    .filter((item) => Boolean(item.aspect));
  const reviewer = rec(r.reviewer);
  return {
    rubric,
    total:
      nullableNum(r.total, r.total_score, r.score) ??
      rubric.reduce((sum, item) => sum + item.score, 0),
    maxTotal:
      nullableNum(r.max_total, r.maxTotal) ??
      rubric.reduce((sum, item) => sum + item.max, 0),
    strengths: str(r.strengths),
    problems: str(r.problems),
    suggestions: str(r.suggestions),
    reviewerName: str(
      r.reviewer_name,
      r.reviewerName,
      reviewer.display_name,
      reviewer.name,
    ),
    published: bool(r.published, r.is_published),
    updatedAt: str(r.updated_at, r.updatedAt) || null,
  };
}

export function toAkspenNovel(raw: unknown): AkspenNovel | null {
  const n = rec(raw);
  const slug = str(n.slug, n.id);
  const title = str(n.title);
  if (!slug || !title) return null;
  const authorRaw = n.author ?? {
    id: n.author_id,
    display_name: n.author_name ?? n.pen_name,
    username: n.author_username,
    avatar_url: n.author_avatar_url,
  };
  const author = toAkspenNovelAuthor(authorRaw);
  // following_by_me/follower_count boleh nempel di author
  // atau di kartu novelnya; yang di kartu menang bila ada.
  if (
    n.following_by_me !== undefined ||
    n.followingByMe !== undefined ||
    n.is_following !== undefined
  ) {
    author.followingByMe = bool(
      n.following_by_me,
      n.followingByMe,
      n.is_following,
    );
  }
  const novelFollowerCount = nullableNum(
    n.follower_count,
    n.followerCount,
    n.followers_count,
  );
  if (novelFollowerCount !== null) {
    author.followerCount = novelFollowerCount;
  }
  const ratingAvg = num(n.rating_avg, n.ratingAvg, n.rating_average, n.rating);
  const publicationStatus = toPublicationStatus(n.publication_status);
  const tagItems = toTagItems(n.tags);
  return {
    id: str(n.id, slug),
    slug,
    title,
    synopsis: str(n.synopsis, n.description, n.summary),
    genre: str(n.genre, n.genre_name, n.category),
    coverUrl: str(n.cover_url, n.coverUrl, n.cover) || null,
    status: toStatus(n.status),
    // Katalog hanya berisi yang terbit; field absen di daftar
    // publik berarti terbit, di daftar moderasi field-nya ada.
    isPublic:
      publicationStatus !== null
        ? publicationStatus === "published"
        : n.is_public === undefined && n.isPublic === undefined &&
            n.published === undefined && n.is_published === undefined
          ? true
          : bool(n.is_public, n.isPublic, n.published, n.is_published),
    publicationStatus,
    takedownAt: str(n.takedown_at, n.takedownAt) || null,
    takedownReason: str(n.takedown_reason, n.takedownReason) || null,
    isAdult: bool(n.is_adult, n.isAdult),
    language: str(n.language) || "id",
    author,
    tags: tagItems.map((tag) => tag.label),
    tagItems,
    chapterCount: num(
      n.chapter_count, n.chapterCount, n.total_chapters,
      n.published_chapters, n.chapters_count,
    ),
    readsCount: num(n.reads_count, n.readsCount, n.views_count, n.view_count),
    likesCount: num(n.likes_count, n.likesCount, n.like_count),
    bookmarksCount: num(
      n.bookmarks_count, n.bookmarksCount, n.bookmark_count,
    ),
    commentsCount: num(n.comments_count, n.commentsCount, n.comment_count),
    ratingAvg,
    ratingCount: num(n.rating_count, n.ratingCount, n.ratings_count),
    liked: bool(n.liked_by_me, n.liked, n.is_liked),
    bookmarked: bool(n.bookmarked_by_me, n.bookmarked, n.is_bookmarked),
    myRating: nullableNum(n.my_rating, n.myRating, n.user_rating),
    mine: bool(n.mine, n.is_mine, n.is_owner, n.owned_by_me),
    publishedAt: str(n.published_at, n.publishedAt) || null,
    updatedAt: str(n.updated_at, n.updatedAt, n.last_chapter_at) || null,
    bookmarkedAt: str(n.bookmarked_at, n.bookmarkedAt) || null,
    latestChapterNumber: nullableNum(
      n.latest_chapter_number, n.latestChapterNumber,
    ),
    latestChapterTitle:
      str(n.latest_chapter_title, n.latestChapterTitle) || null,
    latestChapterPublishedAt:
      str(n.latest_chapter_published_at, n.latestChapterPublishedAt) ||
      null,
    adminReview: toAkspenNovelAdminReview(n.admin_review ?? n.adminReview),
  };
}

export function toAkspenNovelList(data: unknown): AkspenNovel[] {
  return novelListFrom(data)
    .map(toAkspenNovel)
    .filter((n): n is AkspenNovel => n !== null);
}

export function toChapterMeta(raw: unknown): AkspenNovelChapterMeta | null {
  const c = rec(raw);
  const number = num(c.number, c.chapter_number, c.chapterNumber);
  if (!Number.isInteger(number) || number < 1) return null;
  return {
    id: str(c.id, String(number)),
    number,
    label: str(c.chapter_label, c.chapterLabel, c.label) || "Bab",
    title: str(c.title),
    wordCount: num(c.word_count, c.wordCount),
    published: c.published === undefined ? true : bool(c.published),
    commentsCount: num(c.comments_count, c.commentsCount),
    publishedAt: str(c.published_at, c.publishedAt) || null,
    scheduledAt: str(c.scheduled_at, c.scheduledAt) || null,
    updatedAt: str(c.updated_at, c.updatedAt) || null,
  };
}

export function toChapterList(data: unknown): AkspenNovelChapterMeta[] {
  const rows = novelListFrom(data, "chapters")
    .map(toChapterMeta)
    .filter((c): c is AkspenNovelChapterMeta => c !== null);
  return rows.sort((a, b) => a.number - b.number);
}

export function toChapter(raw: unknown): AkspenNovelChapter | null {
  const meta = toChapterMeta(raw);
  if (!meta) return null;
  const c = rec(raw);
  const paragraphs = list(c.paragraphs ?? c.chunks)
    .map((p) =>
      typeof p === "string" ? p : str(rec(p).text, rec(p).body),
    )
    .filter(Boolean);
  return {
    ...meta,
    body: str(c.body, c.content, c.text) || paragraphs.join("\n"),
    authorNote: str(c.author_note, c.authorNote),
  };
}

export function toNovelComment(raw: unknown): AkspenNovelComment | null {
  const c = rec(raw);
  const id = str(c.id);
  const body = str(c.body, c.text, c.content);
  if (!id || !body) return null;
  const author = toAkspenNovelAuthor(c.author ?? {
    id: c.author_id,
    display_name: c.author_name,
    username: c.author_username,
    avatar_url: c.author_avatar_url,
  });
  return {
    id,
    parentId: str(c.parent_id, c.parentId) || null,
    body,
    createdAt: str(c.created_at, c.createdAt),
    mine: bool(c.mine, c.is_mine),
    chapterNumber: nullableNum(c.chapter_number, c.chapterNumber),
    author: { ...author, role: str(rec(c.author).role, c.author_role) },
    replies: list(c.replies)
      .map(toNovelComment)
      .filter((r): r is AkspenNovelComment => r !== null),
  };
}

export function toNovelComments(data: unknown): {
  comments: AkspenNovelComment[];
  total: number;
} {
  const comments = novelListFrom(data, "comments")
    .map(toNovelComment)
    .filter((c): c is AkspenNovelComment => c !== null);
  const root = rec(data);
  const counted =
    comments.length +
    comments.reduce((sum, c) => sum + c.replies.length, 0);
  return { comments, total: num(root.total, root.total_count) || counted };
}

/** Genre tampil: slug backend (romance) -> label Indonesia. */
const GENRE_LABELS: Record<string, string> = {
  romance: "Romansa",
  mystery: "Misteri",
  historical: "Sejarah",
  contemporary: "Kontemporer",
  fantasy: "Fantasi",
  "science-fiction": "Fiksi Ilmiah",
  thriller: "Thriller",
  horror: "Horor",
  comedy: "Komedi",
  drama: "Drama",
  action: "Aksi",
  adventure: "Petualangan",
  slice: "Slice of Life",
  "slice-of-life": "Slice of Life",
};

export function novelGenreLabel(genre: string): string {
  const key = genre.trim().toLowerCase();
  if (!key) return "";
  return (
    GENRE_LABELS[key] ??
    genre
      .split(/[-_]/)
      .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
      .join(" ")
  );
}

/** Bahasa novel tampil: kode (id/en/…) -> label Indonesia. */
const LANGUAGE_LABELS: Record<string, string> = {
  id: "Bahasa Indonesia",
  en: "Bahasa Inggris",
  ms: "Bahasa Melayu",
  ja: "Bahasa Jepang",
  ko: "Bahasa Korea",
  zh: "Bahasa Mandarin",
  th: "Bahasa Thailand",
  vi: "Bahasa Vietnam",
  es: "Bahasa Spanyol",
  pt: "Bahasa Portugis",
  fr: "Bahasa Prancis",
  de: "Bahasa Jerman",
  ar: "Bahasa Arab",
  hi: "Bahasa Hindi",
};

export function novelLanguageLabel(language: string): string {
  const key = language.trim().toLowerCase();
  if (!key) return LANGUAGE_LABELS.id;
  return LANGUAGE_LABELS[key] ?? `Bahasa ${key.toUpperCase()}`;
}

export type AkspenNovelSort =
  | "terbaru"
  | "populer"
  | "suka"
  | "rating"
  | "judul";

/** Urut klien atas daftar yang sudah dimuat (katalog kecil). */
export function sortAkspenNovels(
  novels: AkspenNovel[],
  sort: AkspenNovelSort,
): AkspenNovel[] {
  const rows = [...novels];
  switch (sort) {
    case "populer":
      rows.sort(
        (a, b) =>
          b.readsCount - a.readsCount ||
          b.likesCount - a.likesCount ||
          a.title.localeCompare(b.title, "id"),
      );
      break;
    case "suka":
      rows.sort(
        (a, b) =>
          b.likesCount - a.likesCount ||
          a.title.localeCompare(b.title, "id"),
      );
      break;
    case "rating":
      rows.sort(
        (a, b) =>
          b.ratingAvg - a.ratingAvg ||
          b.ratingCount - a.ratingCount ||
          a.title.localeCompare(b.title, "id"),
      );
      break;
    case "judul":
      rows.sort((a, b) => a.title.localeCompare(b.title, "id"));
      break;
    default:
      rows.sort((a, b) =>
        (b.updatedAt ?? b.publishedAt ?? "").localeCompare(
          a.updatedAt ?? a.publishedAt ?? "",
        ),
      );
  }
  return rows;
}

/* ---------- profil penulis GET /akspen-novels/authors/{id} ---------- */

export interface AkspenAuthorProfile {
  author: AkspenNovelAuthor & {
    bio: string;
    bannerUrl: string | null;
    joinedAt: string | null;
  };
  stats: {
    novelsCount: number;
    readsCount: number;
    likesCount: number;
    ratingAvg: number | null;
    ratingCount: number;
    /** Pengikut penulis (follower_count); null bila absen. */
    followerCount: number | null;
  };
  novels: AkspenNovel[];
}

export function toAkspenAuthorProfile(
  data: unknown,
): AkspenAuthorProfile | null {
  const root = rec(data);
  const rawAuthor = rec(root.author);
  if (!str(rawAuthor.id, rawAuthor.username)) return null;
  const stats = rec(root.stats);
  const author = toAkspenNovelAuthor(rawAuthor);
  // following_by_me/follower_count profil boleh di root,
  // di author, atau di stats; urutan menang root > author > stats.
  if (
    root.following_by_me !== undefined ||
    root.followingByMe !== undefined ||
    root.is_following !== undefined
  ) {
    author.followingByMe = bool(
      root.following_by_me,
      root.followingByMe,
      root.is_following,
    );
  }
  const followerCount =
    nullableNum(root.follower_count, root.followerCount) ??
    author.followerCount ??
    nullableNum(stats.follower_count, stats.followers_count, stats.followers);
  author.followerCount = followerCount;
  return {
    author: {
      ...author,
      bio: str(rawAuthor.bio),
      bannerUrl: str(rawAuthor.banner_url, rawAuthor.bannerUrl) || null,
      joinedAt: str(rawAuthor.joined_at, rawAuthor.joinedAt) || null,
    },
    stats: {
      novelsCount: num(stats.novels_count, stats.novelsCount),
      readsCount: num(stats.reads_count, stats.readsCount),
      likesCount: num(stats.likes_count, stats.likesCount),
      ratingAvg: nullableNum(stats.rating_avg, stats.ratingAvg),
      ratingCount: num(stats.rating_count, stats.ratingCount),
      followerCount,
    },
    novels: toAkspenNovelList(root),
  };
}

/** Nilai sort katalog persis kontrak backend. */
export type AkspenNovelServerSort =
  | "latest"
  | "newest"
  | "popular"
  | "likes"
  | "rating"
  | "title";
