// Klien API novel member AKSPEN RUSA (publish gratis sesama
// member, tanpa koin), persis kontrak backend 000127
// (/tmp/akspen-novel-api.md). Base /api/v1:
//
//   GET    /akspen-novels?q&genre&status&tag&author_id&sort&limit&offset
//          katalog terbit (tamu boleh; limit maks 60)
//   GET    /akspen-novels/{slug}            detail + meta bab
//   GET    /akspen-novels/authors/{id}      profil penulis (uuid/username)
//   GET    /akspen-novels/{slug}/chapters/{number}
//          isi bab + prev_number/next_number (login member)
//   POST   /akspen-novels/{slug}/publish    (pemilik; body opsional
//          {chapter_numbers:[...]}, tanpa body = semua bab layak)
//   POST   /akspen-novels/{slug}/unpublish  (pemilik)
//   POST   /akspen-novels/{slug}/chapters/{number}/publish|unpublish
//   POST   /akspen-novels/{slug}/chapters/{number}/schedule
//          {scheduled_at: RFC3339 masa depan}
//   DELETE /akspen-novels/{slug}/chapters/{number}/schedule
//          Mutasi publish/jadwal membalas {novel,
//          publication_status, published_chapter_numbers,
//          scheduled_chapters:[{number,scheduled_at}]}.
//   GET    /akspen-novels/mine?limit&offset karya sendiri + status
//   POST   /akspen-novels/{slug}/like       suka; DELETE = lepas
//   POST   /akspen-novels/{slug}/bookmark   simpan; DELETE = lepas
//   PUT    /akspen-novels/{slug}/rating     {rating:1..5}
//   DELETE /akspen-novels/{slug}/rating     hapus rating saya
//   GET    /akspen-novels/bookmarks?limit&offset
//   GET    /akspen-novels/{slug}/chapters/{number}/comments
//   POST   .../comments  {body, parent_id?} (komentar per bab)
//   DELETE .../comments/{commentId} (pemilik / staff content_moderation)
//   GET    /admin/akspen-novels?status=all|published|unpublished|taken_down&q&limit&offset
//   POST   /admin/akspen-novels/{slug}/takedown  {reason?}
//   POST   /admin/akspen-novels/{slug}/restore   -> unpublished
//          (izin content_moderation)
//   GET    /admin/akspen-novels/{slug}/admin-review  penilaian
//          admin (404/null = belum dinilai)
//   PUT    /admin/akspen-novels/{slug}/admin-review
//          {rubric:[{aspect,score,max}],strengths,problems,
//           suggestions,published}
//   DELETE /admin/akspen-novels/{slug}/admin-review
//          Detail/katalog membawa admin_review di kartu novel.
//
// Error backend {"error":kode,"message":"pesan Indonesia"}:
// ApiError.message sudah pesan siap tampil itu.
// Baca katalog/detail/profil memakai fetch + cookie sesi (state
// penonton ikut bila login, tamu tetap bisa); isi bab/komentar/
// interaksi wajib login (401). Mutasi lewat authFetch (CSRF +
// refresh sekali), pola MateriComments.

import { API_URL, ApiError, authFetch, resolveCoverUrl } from "./api";
import {
  toAkspenAuthorProfile,
  toAkspenNovel,
  toAkspenNovelAdminReview,
  toAkspenNovelList,
  toChapter,
  toChapterList,
  toNovelComments,
  type AkspenAuthorProfile,
  type AkspenNovel,
  type AkspenNovelAdminReview,
  type AkspenNovelAdminReviewRubricItem,
  type AkspenNovelChapter,
  type AkspenNovelChapterMeta,
  type AkspenNovelComment,
  type AkspenNovelServerSort,
  type AkspenPublicationStatus,
} from "./akspenNovelCore";

export * from "./akspenNovelCore";

const BASE = "/api/v1/akspen-novels";
/** Limit katalog kontrak: default 24, maks 60. */
export const AKSPEN_NOVEL_PAGE_LIMIT = 60;

function withCover(novel: AkspenNovel): AkspenNovel {
  return {
    ...novel,
    coverUrl: resolveCoverUrl(novel.coverUrl),
    author: {
      ...novel.author,
      avatarUrl: resolveCoverUrl(novel.author.avatarUrl),
    },
  };
}

async function readJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    cache: "no-store",
    credentials: "include",
    headers: { Accept: "application/json" },
  });
  const data = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export interface AkspenNovelPage {
  novels: AkspenNovel[];
  total: number;
  limit: number;
  offset: number;
}

function toPage(data: unknown, fallbackOffset: number): AkspenNovelPage {
  const root = (data ?? {}) as Record<string, unknown>;
  const novels = toAkspenNovelList(data).map(withCover);
  const num = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return {
    novels,
    total: num(root.total, novels.length),
    limit: num(root.limit, AKSPEN_NOVEL_PAGE_LIMIT),
    offset: num(root.offset, fallbackOffset),
  };
}

export interface AkspenNovelCatalogParams {
  q?: string;
  genre?: string;
  status?: "ongoing" | "completed" | "hiatus" | "";
  tag?: string;
  authorId?: string;
  sort?: AkspenNovelServerSort;
  limit?: number;
  offset?: number;
}

/** Katalog terbit; hanya novel published ber-bab terbaca. */
export async function fetchAkspenNovelsPage(
  params: AkspenNovelCatalogParams = {},
): Promise<AkspenNovelPage> {
  const offset = params.offset ?? 0;
  const query = new URLSearchParams({
    limit: String(
      Math.min(params.limit ?? AKSPEN_NOVEL_PAGE_LIMIT, 60),
    ),
    offset: String(offset),
  });
  if (params.q?.trim()) query.set("q", params.q.trim());
  if (params.genre) query.set("genre", params.genre);
  if (params.status) query.set("status", params.status);
  if (params.tag) query.set("tag", params.tag);
  if (params.authorId) query.set("author_id", params.authorId);
  if (params.sort) query.set("sort", params.sort);
  const data = await readJson<unknown>(`${BASE}?${query.toString()}`);
  return toPage(data, offset);
}

/** Bookmark saya, terbaru dibookmark dulu (login member). */
export async function fetchAkspenNovelBookmarksPage(
  params: { limit?: number; offset?: number } = {},
): Promise<AkspenNovelPage> {
  const offset = params.offset ?? 0;
  const query = new URLSearchParams({
    limit: String(
      Math.min(params.limit ?? AKSPEN_NOVEL_PAGE_LIMIT, 60),
    ),
    offset: String(offset),
  });
  const data = await authFetch<unknown>(
    `${BASE}/bookmarks?${query.toString()}`,
  );
  return toPage(data, offset);
}

/** Semua karya Studio saya + publication_status (toggle Studio). */
export async function fetchMyAkspenNovels(): Promise<AkspenNovel[]> {
  const rows: AkspenNovel[] = [];
  let offset = 0;
  // Halaman 60-an sampai total habis; cap aman 10 halaman.
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({
      limit: String(AKSPEN_NOVEL_PAGE_LIMIT),
      offset: String(offset),
    });
    const data = await authFetch<unknown>(
      `${BASE}/mine?${query.toString()}`,
    );
    const result = toPage(data, offset);
    rows.push(...result.novels);
    offset += result.novels.length;
    if (result.novels.length === 0 || offset >= result.total) break;
  }
  return rows;
}

export interface AkspenNovelDetail {
  novel: AkspenNovel;
  chapters: AkspenNovelChapterMeta[];
}

export async function fetchAkspenNovelDetail(
  slug: string,
): Promise<AkspenNovelDetail> {
  const data = await readJson<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}`,
  );
  const novel = toAkspenNovel(data.novel ?? data);
  if (!novel) throw new ApiError(404, { error: "novel_not_found" });
  const chapters = toChapterList(data.chapters ?? []);
  return {
    novel: withCover({
      ...novel,
      chapterCount: novel.chapterCount || chapters.length,
    }),
    chapters,
  };
}

/** Profil penulis: {id} UUID atau username. */
export async function fetchAkspenAuthorProfile(
  idOrUsername: string,
): Promise<AkspenAuthorProfile> {
  const data = await readJson<unknown>(
    `${BASE}/authors/${encodeURIComponent(idOrUsername)}`,
  );
  const profile = toAkspenAuthorProfile(data);
  if (!profile) throw new ApiError(404, { error: "author_not_found" });
  return {
    ...profile,
    author: {
      ...profile.author,
      avatarUrl: resolveCoverUrl(profile.author.avatarUrl),
      bannerUrl: resolveCoverUrl(profile.author.bannerUrl),
    },
    novels: profile.novels.map(withCover),
  };
}

export interface AkspenNovelChapterRead {
  novel: AkspenNovel | null;
  chapter: AkspenNovelChapter;
  prevNumber: number | null;
  nextNumber: number | null;
}

/** Baca bab (login member; tamu 401, bab draf 404). */
export async function fetchAkspenNovelChapter(
  slug: string,
  number: number,
): Promise<AkspenNovelChapterRead> {
  const data = await readJson<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/chapters/${number}`,
  );
  const chapter = toChapter(data.chapter ?? data);
  if (!chapter) throw new ApiError(404, { error: "chapter_not_found" });
  const novel = toAkspenNovel(data.novel);
  const numOrNull = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value >= 1
      ? value
      : null;
  return {
    novel: novel ? withCover(novel) : null,
    chapter,
    prevNumber: numOrNull(data.prev_number),
    nextNumber: numOrNull(data.next_number),
  };
}

export interface AkspenScheduledChapter {
  number: number;
  scheduledAt: string;
}

export interface AkspenPublishResult {
  novel: AkspenNovel | null;
  publicationStatus: AkspenPublicationStatus | null;
  publishedChapterNumbers: number[];
  scheduledChapters: AkspenScheduledChapter[];
}

function toPublishResult(
  data: Record<string, unknown> | null,
): AkspenPublishResult {
  const novel = toAkspenNovel(data?.novel ?? data);
  const status =
    typeof data?.publication_status === "string"
      ? (data.publication_status as AkspenPublicationStatus)
      : (novel?.publicationStatus ?? null);
  const numbers = Array.isArray(data?.published_chapter_numbers)
    ? data.published_chapter_numbers.filter(
        (n): n is number => typeof n === "number",
      )
    : [];
  const scheduledChapters: AkspenScheduledChapter[] = Array.isArray(
    data?.scheduled_chapters,
  )
    ? data.scheduled_chapters.flatMap((row) => {
        if (!row || typeof row !== "object") return [];
        const r = row as Record<string, unknown>;
        const number = typeof r.number === "number" ? r.number : NaN;
        const scheduledAt =
          typeof r.scheduled_at === "string"
            ? r.scheduled_at
            : typeof r.scheduledAt === "string"
              ? r.scheduledAt
              : "";
        return Number.isInteger(number) && number >= 1 && scheduledAt
          ? [{ number, scheduledAt }]
          : [];
      })
    : [];
  return {
    novel: novel ? withCover(novel) : null,
    publicationStatus: status,
    publishedChapterNumbers: numbers,
    scheduledChapters,
  };
}

/** Publish/unpublish karya Studio Sastra ke katalog member.
 *  Publish tanpa chapterNumbers = semua bab layak. */
export async function setAkspenNovelPublished(
  slug: string,
  published: boolean,
  chapterNumbers?: number[],
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/${published ? "publish" : "unpublish"}`,
    {
      method: "POST",
      ...(published && chapterNumbers
        ? { body: JSON.stringify({ chapter_numbers: chapterNumbers }) }
        : {}),
    },
  );
  return toPublishResult(data);
}

/** Terbitkan/tarik satu bab; novel ikut published/unpublished
 *  mengikuti bab terbit terakhir (kontrak backend). */
export async function setAkspenNovelChapterPublished(
  slug: string,
  number: number,
  published: boolean,
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/chapters/${number}/${
      published ? "publish" : "unpublish"
    }`,
    { method: "POST" },
  );
  return toPublishResult(data);
}

/** Jadwalkan satu bab terbit pada waktu masa depan (RFC3339). */
export async function scheduleAkspenNovelChapter(
  slug: string,
  number: number,
  scheduledAtIso: string,
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/chapters/${number}/schedule`,
    {
      method: "POST",
      body: JSON.stringify({ scheduled_at: scheduledAtIso }),
    },
  );
  return toPublishResult(data);
}

/** Batalkan jadwal satu bab; bab kembali draf. */
export async function cancelAkspenNovelChapterSchedule(
  slug: string,
  number: number,
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/chapters/${number}/schedule`,
    { method: "DELETE" },
  );
  return toPublishResult(data);
}

export interface NovelToggleResult {
  active: boolean;
  count: number | null;
}

/** Suka: POST menambah, DELETE melepas (bukan toggle POST). */
export async function setAkspenNovelLike(
  slug: string,
  nextActive: boolean,
): Promise<NovelToggleResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/like`,
    { method: nextActive ? "POST" : "DELETE" },
  );
  return {
    active:
      typeof data?.liked_by_me === "boolean"
        ? data.liked_by_me
        : nextActive,
    count:
      typeof data?.likes_count === "number" ? data.likes_count : null,
  };
}

/** Bookmark: POST menambah, DELETE melepas. */
export async function setAkspenNovelBookmark(
  slug: string,
  nextActive: boolean,
): Promise<NovelToggleResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/bookmark`,
    { method: nextActive ? "POST" : "DELETE" },
  );
  return {
    active:
      typeof data?.bookmarked === "boolean"
        ? data.bookmarked
        : nextActive,
    count: null,
  };
}

export interface NovelRatingResult {
  myRating: number | null;
  ratingAvg: number | null;
  ratingCount: number | null;
}

function toRatingResult(
  data: Record<string, unknown> | null,
  fallbackMyRating: number | null,
): NovelRatingResult {
  const numOrNull = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : null;
  return {
    myRating:
      data && "my_rating" in data
        ? numOrNull(data.my_rating)
        : fallbackMyRating,
    ratingAvg: numOrNull(data?.rating_avg),
    ratingCount: numOrNull(data?.rating_count),
  };
}

export async function rateAkspenNovel(
  slug: string,
  rating: number,
): Promise<NovelRatingResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/rating`,
    { method: "PUT", body: JSON.stringify({ rating }) },
  );
  return toRatingResult(data, rating);
}

export async function deleteAkspenNovelRating(
  slug: string,
): Promise<NovelRatingResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${BASE}/${encodeURIComponent(slug)}/rating`,
    { method: "DELETE" },
  );
  return toRatingResult(data, null);
}

/* ---------- komentar per bab (login member) ---------- */

function commentsPath(slug: string, chapterNumber: number): string {
  return `${BASE}/${encodeURIComponent(slug)}/chapters/${chapterNumber}/comments`;
}

export async function fetchAkspenNovelComments(
  slug: string,
  chapterNumber: number,
): Promise<{ comments: AkspenNovelComment[]; total: number }> {
  const data = await readJson<unknown>(commentsPath(slug, chapterNumber));
  const result = toNovelComments(data);
  const withAvatar = (comment: AkspenNovelComment): AkspenNovelComment => ({
    ...comment,
    author: {
      ...comment.author,
      avatarUrl: resolveCoverUrl(comment.author.avatarUrl),
    },
    replies: comment.replies.map(withAvatar),
  });
  return { total: result.total, comments: result.comments.map(withAvatar) };
}

export async function postAkspenNovelComment(
  slug: string,
  chapterNumber: number,
  body: string,
  parentId: string | null,
): Promise<void> {
  await authFetch(commentsPath(slug, chapterNumber), {
    method: "POST",
    body: JSON.stringify({
      body,
      ...(parentId ? { parent_id: parentId } : {}),
    }),
  });
}

export async function deleteAkspenNovelComment(
  slug: string,
  chapterNumber: number,
  commentId: string,
): Promise<void> {
  await authFetch(
    `${commentsPath(slug, chapterNumber)}/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
}

/* ---------- moderasi admin (izin content_moderation) ---------- */

export type AkspenAdminNovelStatus =
  | "all"
  | "published"
  | "unpublished"
  | "taken_down";

/** Daftar moderasi: hanya karya yang pernah punya baris
 *  publikasi, kartu + publication_status/takedown_*. */
export async function adminListAkspenNovels(
  status: AkspenAdminNovelStatus = "all",
  q = "",
): Promise<AkspenNovel[]> {
  const rows: AkspenNovel[] = [];
  let offset = 0;
  for (let page = 0; page < 10; page += 1) {
    const query = new URLSearchParams({
      status,
      limit: String(AKSPEN_NOVEL_PAGE_LIMIT),
      offset: String(offset),
    });
    if (q.trim()) query.set("q", q.trim());
    const data = await authFetch<unknown>(
      `/api/v1/admin/akspen-novels?${query.toString()}`,
    );
    const result = toPage(data, offset);
    rows.push(...result.novels);
    offset += result.novels.length;
    if (result.novels.length === 0 || offset >= result.total) break;
  }
  return rows;
}

/** Turunkan novel (lengket sampai restore); alasan opsional
 *  maks 1000, tercatat audit + notifikasi penulis. */
export async function adminTakedownAkspenNovel(
  slug: string,
  reason: string,
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `/api/v1/admin/akspen-novels/${encodeURIComponent(slug)}/takedown`,
    {
      method: "POST",
      body: JSON.stringify(
        reason.trim() ? { reason: reason.trim() } : {},
      ),
    },
  );
  return toPublishResult(data);
}

/** Pulihkan dari takedown -> unpublished (penulis terbitkan
 *  lagi sendiri), bukan langsung published. */
export async function adminRestoreAkspenNovel(
  slug: string,
): Promise<AkspenPublishResult> {
  const data = await authFetch<Record<string, unknown>>(
    `/api/v1/admin/akspen-novels/${encodeURIComponent(slug)}/restore`,
    { method: "POST" },
  );
  return toPublishResult(data);
}

/* ---------- Penilaian Admin (izin content_moderation) ---------- */

function adminReviewPath(slug: string): string {
  return `/api/v1/admin/akspen-novels/${encodeURIComponent(slug)}/admin-review`;
}

function unwrapAdminReview(
  data: Record<string, unknown> | null,
): AkspenNovelAdminReview | null {
  if (!data) return null;
  return toAkspenNovelAdminReview(
    data.admin_review ?? data.review ?? data,
  );
}

/** Penilaian tersimpan buat popup Nilai; belum dinilai
 *  (404 / admin_review null) = null, bukan error. */
export async function adminGetAkspenNovelReview(
  slug: string,
): Promise<AkspenNovelAdminReview | null> {
  try {
    const data = await authFetch<Record<string, unknown>>(
      adminReviewPath(slug),
    );
    return unwrapAdminReview(data);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export interface AkspenAdminReviewInput {
  rubric: AkspenNovelAdminReviewRubricItem[];
  strengths: string;
  problems: string;
  suggestions: string;
  /** false = Simpan Draf, true = Terbitkan penilaian. */
  published: boolean;
}

/** Simpan penilaian (draf atau terbit); balas penilaian
 *  tersimpan apa adanya dari backend. */
export async function adminSaveAkspenNovelReview(
  slug: string,
  input: AkspenAdminReviewInput,
): Promise<AkspenNovelAdminReview | null> {
  const data = await authFetch<Record<string, unknown>>(
    adminReviewPath(slug),
    {
      method: "PUT",
      body: JSON.stringify({
        rubric: input.rubric,
        strengths: input.strengths,
        problems: input.problems,
        suggestions: input.suggestions,
        published: input.published,
      }),
    },
  );
  return unwrapAdminReview(data);
}

/** Hapus penilaian admin novel ini. */
export async function adminDeleteAkspenNovelReview(
  slug: string,
): Promise<void> {
  await authFetch(adminReviewPath(slug), { method: "DELETE" });
}
