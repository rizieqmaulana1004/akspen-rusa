// frontend/lib/studio.ts — Creator Studio API client.
//
// Typed client for the studio contract (all /api/v1, JWT via authFetch):
// derived roles, author novels/chapters,
// Follows lib/api.ts +
// lib/marketplace.ts patterns: snake_case wire shapes mapped to camelCase,
// defensive enum fallbacks, errors as ApiError with {"error":"code"}.
// No mock fallback here — studio shows honest error/empty states.

import {
  API_URL,
  ApiError,
  authFetch,
  fetchSessionResponse,
  resolveCoverUrl,
  toChapterConflictError,
  toRole,
  type User,
} from "./api";
import type { NovelTag } from "./tags";
import { normalizeShareCard, type ShareCard } from "./shareCard";

export type { ShareCard };

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** All self-activatable capabilities (translator/editor/voice_over/illustrator/partner). */
export type StudioCapability =
  | "translator"
  | "editor"
  | "voice_over"
  | "illustrator"
  | "partner";

export const STUDIO_CAPABILITIES: StudioCapability[] = [
  "translator",
  "editor",
  "voice_over",
  "illustrator",
  "partner",
];

export interface MyCapability {
  capability: StudioCapability;
  bio: string;
  createdAt: string | null;
}

export type NovelStatus = "ongoing" | "completed" | "hiatus";

/** Canonical genre slugs accepted by the backend (novels.genre CHECK). */
export const STUDIO_GENRES = [
  "romance",
  "mystery",
  "historical",
  "contemporary",
  "fantasy",
  "science-fiction",
  "thriller",
  "horror",
  "comedy",
  "drama",
] as const;

export type StudioGenre = (typeof STUDIO_GENRES)[number];

export interface StudioNovel {
  id: string;
  slug: string;
  title: string;
  genre: string;
  language: string;
  country: string;
  synopsis: string;
  coverUrl: string | null;
  status: NovelStatus;
  isPublic: boolean;
  readsCount: number;
  ratingAvg: number;
  likesCount: number;
  ratingPercent: number | null;
  likeRating: number | null;
  totalChapters: number;
  latestChapterNumber: number | null;
  latestChapterTitle: string | null;
  latestChapterLabel: string | null;
  tags: NovelTag[];
  draftChapters: number;
  publishedChapters: number;
  scheduledChapters: number;
  /** Lapisan AKSPEN: published/unpublished/taken_down/"" . */
  publicationStatus: string;
  /** Kartu Bagikan custom penulis (backend `share_card`). */
  shareCard: ShareCard;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNovelInput {
  title: string;
  slug?: string;
  genre: string;
  language: string;
  country: string;
  synopsis: string;
  coverUrl?: string;
  status: NovelStatus;
  tags: string[];
}

export type PatchNovelInput = Partial<
  Pick<
    CreateNovelInput,
    "title" | "genre" | "language" | "country" | "synopsis" | "status" | "tags"
  >
> & { isPublic?: boolean };

export interface StudioChapterMeta {
  id: string;
  number: number;
  /** Author-chosen label ("Bab", "Episode", "Prolog", …); default "Bab". */
  chapterLabel: string;
  /** Title part only — display assembles "{label} {number} - {title}". */
  title: string;
  isLocked: boolean;
  isPublished: boolean;
  publishedAt: string | null;
  wordCount: number;
  /** Writing-editor fields (2026-12-13); absent on older API responses. */
  authorNote: string;
  wordTarget: number;
  scheduledAt: string | null;
  /** Server updated_at; send back as baseUpdatedAt on save ("" if absent). */
  updatedAt: string;
  /** Display order (drag reorder); lists sort by this, then number. */
  sortOrder: number;
  /** Live chapter with unpublished changes (draf perubahan, 000082). */
  hasPendingEdit: boolean;
  /** "owner" or "editor_guest" (contracted editor, suggestion-only). */
  access: "owner" | "editor_guest" | "";
}

export interface StudioChapter extends StudioChapterMeta {
  body: string;
}

export interface CreateChapterInput {
  number: number;
  chapterLabel?: string;
  title: string;
  body: string;
  isLocked: boolean;
  isPublished: boolean;
  /** ISO timestamp to schedule the publish, or null/omitted = now. */
  scheduledAt?: string | null;
}

export interface PatchChapterInput {
  /** Renumber (409 on conflict with another chapter's number). */
  number?: number;
  chapterLabel?: string;
  title?: string;
  body?: string;
  isLocked?: boolean;
  isPublished?: boolean;
  authorNote?: string;
  wordTarget?: number;
  /** ISO timestamp, or null to clear the schedule. */
  scheduledAt?: string | null;
  /**
   * Optimistic concurrency: the chapter updated_at this edit started
   * from. Sent as base_updated_at; a stale base throws
   * ChapterConflictError (409) instead of overwriting the newer edit.
   */
  baseUpdatedAt?: string;
}

// ---------------------------------------------------------------------------
// Raw API shapes (snake_case, per contract)
// ---------------------------------------------------------------------------

interface ApiStudioNovel {
  id: string;
  slug: string;
  title: string;
  genre: string;
  language: string;
  country?: string | null;
  synopsis?: string | null;
  cover_url?: string | null;
  status?: string | null;
  is_public?: boolean | null;
  reads_count?: number | null;
  rating_avg?: number | null;
  likes_count?: number | null;
  rating_percent?: number | null;
  like_rating?: number | null;
  total_chapters?: number | null;
  latest_chapter_number?: number | null;
  latest_chapter_title?: string | null;
  latest_chapter_label?: string | null;
  tags?: { slug: string; facet: string; label_id: string; label_en: string }[] | null;
  draft_chapters?: number | null;
  published_chapters?: number | null;
  scheduled_chapters?: number | null;
  publication_status?: string | null;
  share_card?: {
    headline?: string | null;
    quote?: string | null;
    theme?: string | null;
    layout?: string | null;
  } | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface ApiChapterMeta {
  id: string;
  number: number;
  chapter_label?: string | null;
  title: string;
  is_locked: boolean;
  is_published: boolean;
  published_at?: string | null;
  word_count?: number | null;
  author_note?: string | null;
  word_target?: number | null;
  scheduled_at?: string | null;
  updated_at?: string | null;
  sort_order?: number | null;
  has_pending_edit?: boolean | null;
  access?: string | null;
}

// ---------------------------------------------------------------------------
// Mappers (defensive: unknown enum values fall back to a safe default)
// ---------------------------------------------------------------------------

function toCapability(raw: string): StudioCapability | null {
  return (STUDIO_CAPABILITIES as string[]).includes(raw)
    ? (raw as StudioCapability)
    : null;
}

export function hasCapability(
  capabilities: MyCapability[],
  capability: StudioCapability,
): boolean {
  return capabilities.some((c) => c.capability === capability);
}

function toNovelStatus(raw: string | null | undefined): NovelStatus {
  return raw === "completed" || raw === "hiatus" ? raw : "ongoing";
}

function toStudioNovel(api: ApiStudioNovel): StudioNovel {
  return {
    id: api.id,
    slug: api.slug,
    title: api.title,
    genre: api.genre,
    language: api.language,
    country: api.country ?? "ID",
    synopsis: api.synopsis ?? "",
    coverUrl: resolveCoverUrl(api.cover_url),
    status: toNovelStatus(api.status),
    isPublic: api.is_public ?? true,
    readsCount: api.reads_count ?? 0,
    ratingAvg: api.rating_avg ?? 0,
    likesCount: api.likes_count ?? 0,
    ratingPercent: api.rating_percent ?? null,
    likeRating:
      api.like_rating ??
      (api.rating_percent != null ? api.rating_percent / 20 : null),
    totalChapters: api.total_chapters ?? 0,
    latestChapterNumber: api.latest_chapter_number ?? null,
    latestChapterTitle: api.latest_chapter_title ?? null,
    latestChapterLabel: api.latest_chapter_label ?? null,
    tags: (api.tags ?? []).map((t) => ({
      slug: t.slug,
      facet: t.facet,
      labelId: t.label_id,
      labelEn: t.label_en,
    })),
    draftChapters: api.draft_chapters ?? 0,
    publishedChapters: api.published_chapters ?? 0,
    scheduledChapters: api.scheduled_chapters ?? 0,
    publicationStatus: api.publication_status ?? "",
    shareCard: normalizeShareCard(api.share_card),
    createdAt: api.created_at ?? "",
    updatedAt: api.updated_at ?? "",
  };
}

function toChapterMeta(api: ApiChapterMeta): StudioChapterMeta {
  return {
    id: api.id,
    number: api.number,
    chapterLabel: api.chapter_label?.trim() || "Bab",
    title: api.title,
    // Fail-closed: priced = locked, so a legacy priced-but-unlocked
    // chapter shows as locked in Studio and autosave repairs the flag
    // instead of silently keeping it free.
    isLocked: false,
    isPublished: Boolean(api.is_published),
    publishedAt: api.published_at ?? null,
    wordCount: api.word_count ?? 0,
    authorNote: api.author_note ?? "",
    wordTarget: api.word_target ?? 0,
    scheduledAt: api.scheduled_at ?? null,
    updatedAt: api.updated_at ?? "",
    sortOrder: api.sort_order ?? api.number,
    hasPendingEdit: Boolean(api.has_pending_edit),
    access:
      api.access === "editor_guest" || api.access === "owner"
        ? api.access
        : "",
  };
}

// ---------------------------------------------------------------------------
// Derived roles (automatic from activity; no activation)
// ---------------------------------------------------------------------------

export async function fetchMyCapabilities(): Promise<MyCapability[]> {
  const data = await authFetch<{
    capabilities: {
      capability: string;
      bio?: string | null;
      created_at?: string | null;
    }[];
  }>("/api/v1/me/capabilities");
  return (data.capabilities ?? []).flatMap((c) => {
    const capability = toCapability(c.capability);
    return capability
      ? [{ capability, bio: c.bio ?? "", createdAt: c.created_at ?? null }]
      : [];
  });
}



// ---------------------------------------------------------------------------
// Author novels & chapters
// ---------------------------------------------------------------------------

export async function fetchMyNovels(): Promise<StudioNovel[]> {
  const data = await authFetch<{ novels?: ApiStudioNovel[] | null }>(
    "/api/v1/author/novels",
  );
  // No novels yet is a normal empty list (illustrator detection
  // relies on this never throwing for a pure illustrator).
  return (data.novels ?? []).filter((n) => n?.slug).map(toStudioNovel);
}

export async function createNovel(input: CreateNovelInput): Promise<StudioNovel> {
  const data = await authFetch<{ novel: ApiStudioNovel }>("/api/v1/author/novels", {
    method: "POST",
    body: JSON.stringify({
      title: input.title.trim(),
      ...(input.slug?.trim() ? { slug: input.slug.trim() } : {}),
      genre: input.genre,
      language: input.language,
      country: input.country,
      synopsis: input.synopsis.trim(),
      ...(input.coverUrl?.trim() ? { cover_url: input.coverUrl.trim() } : {}),
      status: input.status,
      tags: input.tags,
    }),
  });
  return toStudioNovel(data.novel);
}

export async function patchNovel(
  slug: string,
  input: PatchNovelInput,
): Promise<StudioNovel> {
  const body: Record<string, unknown> = {};
  if (input.title !== undefined) body.title = input.title.trim();
  if (input.genre !== undefined) body.genre = input.genre;
  if (input.language !== undefined) body.language = input.language;
  if (input.country !== undefined) body.country = input.country;
  if (input.synopsis !== undefined) body.synopsis = input.synopsis.trim();
  if (input.status !== undefined) body.status = input.status;
  if (input.tags !== undefined) body.tags = input.tags;
  if (input.isPublic !== undefined) body.is_public = input.isPublic;
  const data = await authFetch<{ novel: ApiStudioNovel }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
  return toStudioNovel(data.novel);
}

function coverFormData(file: File): FormData {
  const form = new FormData();
  form.append("cover", file);
  return form;
}

/** Upload-then-attach (create flow): returns the stored cover path. */
export async function uploadCover(file: File): Promise<string> {
  const data = await authFetch<{ cover_url: string }>("/api/v1/author/cover-upload", {
    method: "POST",
    body: coverFormData(file),
  });
  return data.cover_url;
}

/** Upload + set as the novel's cover (manager). Returns display URL. */
export async function uploadNovelCover(slug: string, file: File): Promise<string> {
  const data = await authFetch<{ cover_url: string }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/cover`,
    { method: "POST", body: coverFormData(file) },
  );
  return resolveCoverUrl(data.cover_url) ?? data.cover_url;
}

export async function removeNovelCover(slug: string): Promise<void> {
  await authFetch(`/api/v1/author/novels/${encodeURIComponent(slug)}/cover`, {
    method: "DELETE",
  });
}

function chaptersPath(slug: string, number?: number): string {
  const base = `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters`;
  return number === undefined ? base : `${base}/${number}`;
}

/** Chapter list incl. drafts (owner or contracted editor). */
export async function fetchStudioChapters(slug: string): Promise<StudioChapterMeta[]> {
  const data = await authFetch<{ chapters: ApiChapterMeta[] }>(chaptersPath(slug));
  return (data.chapters ?? [])
    .map(toChapterMeta)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
}

export async function fetchStudioChapter(
  slug: string,
  number: number,
): Promise<StudioChapter> {
  const data = await authFetch<{ chapter: ApiChapterMeta & { body?: string | null } }>(
    chaptersPath(slug, number),
  );
  return { ...toChapterMeta(data.chapter), body: data.chapter.body ?? "" };
}

/** Read-only novel detail for the guest editor room sidebar. */
export interface GuestNovelDetail {
  id: string;
  slug: string;
  title: string;
  authorName: string;
  genre: string;
  language: string;
  country: string;
  tags: NovelTag[];
  synopsis: string;
  coverUrl: string | null;
  status: NovelStatus;
  isPublic: boolean;
  isAdult: boolean;
  totalChapters: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Detail Novel for a contracted editor (or owner): the public detail
 * route 404s a private novel and 403s an 18+ one, so the guest room
 * reads this studio-scoped, descriptive-only payload instead.
 */
export async function fetchGuestNovelDetail(
  slug: string,
): Promise<GuestNovelDetail> {
  const data = await authFetch<{
    novel: {
      id: string;
      slug: string;
      title: string;
      author_name?: string | null;
      genre: string;
      language: string;
      country: string;
      tags?: { slug: string; facet: string; label_id: string; label_en: string }[] | null;
      synopsis?: string | null;
      cover_url?: string | null;
      status: string;
      is_public?: boolean | null;
      is_adult?: boolean | null;
      total_chapters?: number | null;
      created_at?: string | null;
      updated_at?: string | null;
    };
  }>(`/api/v1/author/novels/${encodeURIComponent(slug)}/guest-detail`);
  const n = data.novel;
  return {
    id: n.id,
    slug: n.slug,
    title: n.title,
    authorName: n.author_name ?? "",
    genre: n.genre,
    language: n.language,
    country: n.country,
    tags: (n.tags ?? []).map((t) => ({
      slug: t.slug,
      facet: t.facet,
      labelId: t.label_id,
      labelEn: t.label_en,
    })),
    synopsis: n.synopsis ?? "",
    coverUrl: resolveCoverUrl(n.cover_url),
    status: toNovelStatus(n.status),
    isPublic: Boolean(n.is_public),
    isAdult: Boolean(n.is_adult),
    totalChapters: n.total_chapters ?? 0,
    createdAt: n.created_at ?? "",
    updatedAt: n.updated_at ?? "",
  };
}

export async function createChapter(
  slug: string,
  input: CreateChapterInput,
): Promise<StudioChapterMeta> {
  const data = await authFetch<{ chapter: ApiChapterMeta }>(chaptersPath(slug), {
    method: "POST",
    body: JSON.stringify({
      // Number < 1 = let the server assign max+1 (new-chapter
      // autosave must not 409 on a stale chapter list).
      ...(input.number >= 1 ? { number: input.number } : {}),
      ...(input.chapterLabel?.trim()
        ? { chapter_label: input.chapterLabel.trim() }
        : {}),
      // Empty title/body are valid for a draft; the backend only
      // requires them when publishing (title_required/body_required).
      title: (input.title ?? "").trim(),
      body: input.body ?? "",
      is_locked: false,
      is_published: input.isPublished,
      // Price 0 = not priced yet; omit so the server default applies
      // instead of failing the autosave.
      ...(input.scheduledAt ? { scheduled_at: input.scheduledAt } : {}),
    }),
  });
  return toChapterMeta(data.chapter);
}

/**
 * Lock/publish/price fields are owner-only server-side (editors: title/body).
 * Throws ChapterConflictError on a stale baseUpdatedAt (409).
 */
export async function patchChapter(
  slug: string,
  number: number,
  input: PatchChapterInput,
): Promise<StudioChapterMeta> {
  const body: Record<string, unknown> = {};
  if (input.number !== undefined) body.number = input.number;
  if (input.chapterLabel !== undefined) {
    body.chapter_label = input.chapterLabel.trim() || "Bab";
  }
  if (input.title !== undefined) body.title = input.title.trim();
  if (input.body !== undefined) body.body = input.body;
  body.is_locked = false;
  if (input.isPublished !== undefined) body.is_published = input.isPublished;
  if (input.authorNote !== undefined) body.author_note = input.authorNote;
  if (input.wordTarget !== undefined) body.word_target = input.wordTarget;
  if (input.scheduledAt !== undefined) body.scheduled_at = input.scheduledAt;
  if (input.baseUpdatedAt) body.base_updated_at = input.baseUpdatedAt;
  try {
    const data = await authFetch<{ chapter: ApiChapterMeta }>(
      chaptersPath(slug, number),
      { method: "PATCH", body: JSON.stringify(body) },
    );
    return toChapterMeta(data.chapter);
  } catch (err) {
    // Surface a stale-base 409 distinctly (ChapterConflictError) so the
    // editor can offer a choice instead of clobbering the newer edit.
    throw toChapterConflictError(err, Boolean(input.baseUpdatedAt)) ?? err;
  }
}

/**
 * Terbitkan Perubahan (000082): publish the pending draft of a live
 * chapter. Server validates title/body + 700-word floor; readers
 * keep the old live version until this succeeds.
 */
export async function publishPendingEdit(
  slug: string,
  number: number,
): Promise<StudioChapterMeta> {
  const data = await authFetch<{ chapter: ApiChapterMeta }>(
    `${chaptersPath(slug, number)}/pending-edit/publish`,
    { method: "POST" },
  );
  return toChapterMeta(data.chapter);
}

/** Buang Perubahan (000082): discard the pending draft of a live chapter. */
export async function discardPendingEdit(
  slug: string,
  number: number,
): Promise<StudioChapterMeta> {
  const data = await authFetch<{ chapter: ApiChapterMeta }>(
    `${chaptersPath(slug, number)}/pending-edit`,
    { method: "DELETE" },
  );
  return toChapterMeta(data.chapter);
}

/** Throws ApiError 409 {error:"chapter_has_unlocks"} when readers paid for it. */
export async function deleteChapter(slug: string, number: number): Promise<void> {
  await authFetch<void>(chaptersPath(slug, number), { method: "DELETE" });
}

/** Hapus karya sendiri (soft-delete server): hilang dari Studio,
 *  katalog, dan halaman baca member. */
export async function deleteNovel(slug: string): Promise<void> {
  await authFetch<void>(`/api/v1/author/novels/${encodeURIComponent(slug)}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Tokoh & Kata (characters + frequent words/terms, 2026-12-13)
//   GET/POST   /api/v1/author/novels/{slug}/bible        -> {entries} / 201 {entry}
//   PATCH/DELETE /api/v1/author/novels/{slug}/bible/{id}
// Chapter bodies reference entries with [[bible:ID|Name]] tokens.
// ---------------------------------------------------------------------------

export type BibleKind = "character" | "term";

export const BIBLE_KINDS: BibleKind[] = ["character", "term"];

export interface BibleEntry {
  id: string;
  novelId: string;
  kind: BibleKind;
  name: string;
  summary: string;
  details: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BibleEntryInput {
  kind: BibleKind;
  name: string;
  summary: string;
  details: string;
}

interface ApiBibleEntry {
  id: string;
  novel_id: string;
  kind: string;
  name: string;
  summary?: string | null;
  details?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function toBibleEntry(api: ApiBibleEntry): BibleEntry {
  return {
    id: api.id,
    novelId: api.novel_id,
    // Legacy kinds (setting/lore/item/faction) read back as "term":
    // @ is only for characters and frequent words now, no data loss.
    kind: api.kind === "character" ? "character" : "term",
    name: api.name,
    summary: api.summary ?? "",
    details: api.details ?? "",
    createdBy: api.created_by ?? "",
    createdAt: api.created_at ?? "",
    updatedAt: api.updated_at ?? "",
  };
}

function biblePath(slug: string, id?: string): string {
  const base = `/api/v1/author/novels/${encodeURIComponent(slug)}/bible`;
  return id === undefined ? base : `${base}/${encodeURIComponent(id)}`;
}

export async function fetchBible(slug: string): Promise<BibleEntry[]> {
  const data = await authFetch<{ entries: ApiBibleEntry[] }>(biblePath(slug));
  return (data.entries ?? []).map(toBibleEntry);
}

export async function createBibleEntry(
  slug: string,
  input: BibleEntryInput,
): Promise<BibleEntry> {
  const data = await authFetch<{ entry: ApiBibleEntry }>(biblePath(slug), {
    method: "POST",
    body: JSON.stringify({
      kind: input.kind,
      name: input.name.trim(),
      summary: input.summary.trim(),
      details: input.details.trim(),
    }),
  });
  return toBibleEntry(data.entry);
}

export async function patchBibleEntry(
  slug: string,
  id: string,
  input: Partial<BibleEntryInput>,
): Promise<BibleEntry> {
  const body: Record<string, unknown> = {};
  if (input.kind !== undefined) body.kind = input.kind;
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.summary !== undefined) body.summary = input.summary.trim();
  if (input.details !== undefined) body.details = input.details.trim();
  const data = await authFetch<{ entry: ApiBibleEntry }>(biblePath(slug, id), {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  return toBibleEntry(data.entry);
}

export async function deleteBibleEntry(slug: string, id: string): Promise<void> {
  await authFetch<void>(biblePath(slug, id), { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Halaman Tokoh per karya (Rizieq, 2026-12-29; API final)
//   GET/POST        /api/v1/author/novels/{slug}/characters?q=
//   GET/PATCH/DELETE /api/v1/author/novels/{slug}/characters/{id}
// Entri tokoh yang sama dengan Tokoh & Kata kind "character"
// (token mention [[bible:id|nama]] tetap), hanya jalurnya
// khusus tokoh. Amplop respons diterima toleran
// ({characters}/{entries}/array, {character}/{entry}/objek).
// ---------------------------------------------------------------------------

function charactersPath(slug: string, id?: string): string {
  const base = `/api/v1/author/novels/${encodeURIComponent(slug)}/characters`;
  return id === undefined ? base : `${base}/${encodeURIComponent(id)}`;
}

function toCharacterEntry(raw: unknown): BibleEntry {
  const entry = toBibleEntry((raw ?? {}) as ApiBibleEntry);
  return { ...entry, kind: "character" };
}

function characterListFrom(data: unknown): BibleEntry[] {
  if (Array.isArray(data)) return data.map(toCharacterEntry);
  const root = (data ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(root.characters)
    ? root.characters
    : Array.isArray(root.entries)
      ? root.entries
      : Array.isArray(root.items)
        ? root.items
        : [];
  return rows.map(toCharacterEntry).filter((entry) => entry.id);
}

function characterFrom(data: unknown): BibleEntry {
  const root = (data ?? {}) as Record<string, unknown>;
  return toCharacterEntry(root.character ?? root.entry ?? root);
}

export async function fetchCharacters(
  slug: string,
  q = "",
): Promise<BibleEntry[]> {
  const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  const data = await authFetch<unknown>(`${charactersPath(slug)}${query}`);
  return characterListFrom(data);
}

export async function createCharacter(
  slug: string,
  input: { name: string; summary: string; details: string },
): Promise<BibleEntry> {
  const data = await authFetch<unknown>(charactersPath(slug), {
    method: "POST",
    body: JSON.stringify({
      kind: "character",
      name: input.name.trim(),
      summary: input.summary.trim(),
      details: input.details.trim(),
    }),
  });
  return characterFrom(data);
}

export async function patchCharacter(
  slug: string,
  id: string,
  input: { name: string; summary: string; details: string },
): Promise<BibleEntry> {
  const data = await authFetch<unknown>(charactersPath(slug, id), {
    method: "PATCH",
    body: JSON.stringify({
      name: input.name.trim(),
      summary: input.summary.trim(),
      details: input.details.trim(),
    }),
  });
  return characterFrom(data);
}

export async function deleteCharacter(
  slug: string,
  id: string,
): Promise<void> {
  await authFetch<void>(charactersPath(slug, id), { method: "DELETE" });
}

// ---------------------------------------------------------------------------
// Private document pages (outline / structure / notes /
// worldbuilding, 2026-12-13 + 2026-12-29)
//   GET/POST   /api/v1/author/novels/{slug}/documents      -> {documents}
//   GET/PATCH/DELETE /api/v1/author/novels/{slug}/documents/{id}
// Chapters remain the only publishable units; documents are private
// author pages edited on the same surface, never shown to readers.
// ---------------------------------------------------------------------------

export type DocumentKind =
  | "outline"
  | "structure"
  | "notes"
  | "worldbuilding";

export const DOCUMENT_KINDS: DocumentKind[] = [
  "outline",
  "structure",
  "worldbuilding",
  "notes",
];

export interface NovelDocument {
  id: string;
  novelId: string;
  kind: DocumentKind;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

interface ApiNovelDocument {
  id: string;
  novel_id: string;
  kind: string;
  title?: string | null;
  body?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function toNovelDocument(api: ApiNovelDocument): NovelDocument {
  return {
    id: api.id,
    novelId: api.novel_id,
    kind: (DOCUMENT_KINDS as string[]).includes(api.kind)
      ? (api.kind as DocumentKind)
      : "notes",
    title: api.title ?? "",
    body: api.body ?? "",
    createdAt: api.created_at ?? "",
    updatedAt: api.updated_at ?? "",
  };
}

function documentsPath(slug: string, id?: string): string {
  const base = `/api/v1/author/novels/${encodeURIComponent(slug)}/documents`;
  return id === undefined ? base : `${base}/${encodeURIComponent(id)}`;
}

/** Sidebar list (metadata only; bodies come from fetchDocument). */
export async function fetchDocuments(slug: string): Promise<NovelDocument[]> {
  const data = await authFetch<{ documents: ApiNovelDocument[] }>(
    documentsPath(slug),
  );
  return (data.documents ?? []).map(toNovelDocument);
}

export async function fetchDocument(
  slug: string,
  id: string,
): Promise<NovelDocument> {
  const data = await authFetch<{ document: ApiNovelDocument }>(
    documentsPath(slug, id),
  );
  return toNovelDocument(data.document);
}

export async function createDocument(
  slug: string,
  input: { kind: DocumentKind; title?: string; body?: string },
): Promise<NovelDocument> {
  const data = await authFetch<{ document: ApiNovelDocument }>(
    documentsPath(slug),
    {
      method: "POST",
      body: JSON.stringify({
        kind: input.kind,
        title:
          (input.title ?? "").trim() ||
          (input.kind === "structure"
            ? "Struktur Konflik"
            : input.kind === "outline"
              ? "Outline"
              : input.kind === "worldbuilding"
                ? "Worldbuilding"
                : "Catatan"),
        body: input.body ?? "",
      }),
    },
  );
  return toNovelDocument(data.document);
}

export async function patchDocument(
  slug: string,
  id: string,
  input: { kind?: DocumentKind; title?: string; body?: string },
): Promise<NovelDocument> {
  const body: Record<string, unknown> = {};
  if (input.kind !== undefined) body.kind = input.kind;
  if (input.title !== undefined) body.title = input.title.trim();
  if (input.body !== undefined) body.body = input.body;
  const data = await authFetch<{ document: ApiNovelDocument }>(
    documentsPath(slug, id),
    { method: "PATCH", body: JSON.stringify(body) },
  );
  return toNovelDocument(data.document);
}

export async function deleteDocument(slug: string, id: string): Promise<void> {
  await authFetch<void>(documentsPath(slug, id), { method: "DELETE" });
}

export interface ReaderSeriesPoint {
  date: string;
  readers: number;
  sessions: number;
}

/** Statistik ranges (Maulana): 1 hari (per jam), 3/7 hari,
 *  1 bulan (per hari). */
export type SeriesDays = 1 | 3 | 7 | 30;

export interface ReaderSeries {
  slug: string;
  days: number;
  granularity: "hour" | "day";
  points: ReaderSeriesPoint[];
  totalReaders: number;
  totalSessions: number;
  prevReaders: number;
  prevSessions: number;
}

/** Daily distinct readers per novel from real reading sessions
 *  (owner only). Days without sessions come back as 0. */
export async function fetchReaderSeries(
  slug: string,
  days: SeriesDays = 30,
): Promise<ReaderSeries> {
  const data = await authFetch<{
    slug?: string;
    days?: number;
    granularity?: string;
    points?: { date: string; readers?: number | null; sessions?: number | null }[] | null;
    total_readers?: number | null;
    total_sessions?: number | null;
    prev_readers?: number | null;
    prev_sessions?: number | null;
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/reader-series?days=${days}`,
  );
  return {
    slug: data.slug ?? slug,
    days: data.days ?? days,
    granularity: data.granularity === "hour" ? "hour" : "day",
    points: (data.points ?? []).map((p) => ({
      date: p.date,
      readers: p.readers ?? 0,
      sessions: p.sessions ?? 0,
    })),
    totalReaders: data.total_readers ?? 0,
    totalSessions: data.total_sessions ?? 0,
    prevReaders: data.prev_readers ?? 0,
    prevSessions: data.prev_sessions ?? 0,
  };
}

export interface NovelAnalysis {
  slug: string;
  title: string;
  coverUrl: string | null;
  chapters: number;
  paidChapters: number;
  totalUnlocks: number;
  totalReaders: number;
  likes: number;
  comments: number;
  rating: number;
}

/** Per-work reader totals for Analisis Pembaca (own novels). */
export async function fetchNovelAnalysis(): Promise<NovelAnalysis[]> {
  const data = await authFetch<{
    novels?:
      | {
          slug: string;
          title: string;
          cover_url?: string | null;
          chapters?: number | null;
          paid_chapters?: number | null;
          total_unlocks?: number | null;
          total_readers?: number | null;
          likes?: number | null;
          comments?: number | null;
          rating?: number | null;
        }[]
      | null;
  }>(`/api/v1/author/novels/analysis`);
  return (data.novels ?? []).map((n) => ({
    slug: n.slug,
    title: n.title,
    coverUrl: n.cover_url ?? null,
    chapters: n.chapters ?? 0,
    paidChapters: n.paid_chapters ?? 0,
    totalUnlocks: n.total_unlocks ?? 0,
    totalReaders: n.total_readers ?? 0,
    likes: n.likes ?? 0,
    comments: n.comments ?? 0,
    rating: n.rating ?? 0,
  }));
}

// ---------------------------------------------------------------------------
// Jadwal Rilis: upcoming scheduled chapters across own novels
// ---------------------------------------------------------------------------

export interface ScheduledChapter {
  novelSlug: string;
  novelTitle: string;
  coverUrl: string | null;
  chapterId: string;
  number: number;
  chapterLabel: string;
  title: string;
  scheduledAt: string;
}

export async function fetchScheduledChapters(
  limit = 50,
): Promise<ScheduledChapter[]> {
  const data = await authFetch<{
    chapters?: {
      novel_slug: string;
      novel_title: string;
      cover_url?: string | null;
      chapter_id: string;
      number: number;
      chapter_label?: string | null;
      title: string;
      scheduled_at: string;
    }[];
  }>(`/api/v1/author/scheduled-chapters?limit=${limit}`);
  return (data.chapters ?? []).map((c) => ({
    novelSlug: c.novel_slug,
    novelTitle: c.novel_title,
    coverUrl: resolveCoverUrl(c.cover_url),
    chapterId: c.chapter_id,
    number: c.number,
    chapterLabel: c.chapter_label?.trim() || "Bab",
    title: c.title,
    scheduledAt: c.scheduled_at,
  }));
}
