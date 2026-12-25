// frontend/lib/studio.ts — Creator Studio API client.
//
// Typed client for the studio contract (all /api/v1, JWT via authFetch):
// derived roles, author novels/chapters, earnings breakdown,
// voice profile, and audiobook jobs/projects. Follows lib/api.ts +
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
import {
  EARNINGS_CATEGORIES,
  type EarningsCategory,
  type EarningsSeries,
} from "./earningsChart";

export type { ShareCard };
import {
  talentPackagesToApi,
  toCoverSketch,
  toTalentPackages,
  type ApiCoverSketch,
  type ApiTalentPackage,
  type CoverSketch,
  type TalentPackage,
} from "./roleWorkflows";

export type { CoverSketch, TalentPackage };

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
  earningsCoins: number;
  fanficLicenseEnabled: boolean;
  fanficAuthorSharePercent: number | null;
  fanficEligible: boolean;
  fanficOf: { slug: string; title: string; authorName: string } | null;
  fanficStatus: string;
  fanficAgreedSharePercent: number | null;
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
  unlockCostCoins: number;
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
  /** Author-set unlock price in coins (1-1000 when locked). */
  unlockCostCoins?: number;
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
  unlockCostCoins?: number;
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

export interface EarningsEntry {
  id: string;
  amount: number;
  kind: string;
  refType: string;
  refId: string;
  createdAt: string;
}

export interface EarningsBreakdown {
  balance: number;
  totalEarned: number;
  totalSpent: number;
  byRole: {
    writer: number;
    translator: number;
    editor: number;
    voiceOver: number;
    illustrator: number;
    gift: number;
    originalAuthor: number;
    other: number;
  };
  byKind: Record<string, number>;
  entries: EarningsEntry[];
}

export interface VoiceProfile {
  userId: string;
  languages: string[];
  sampleNote: string;
  bio: string;
  vocalRange: string;
  accent: string;
  equipment: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  hasSample: boolean;
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
  updatedAt: string | null;
}

export type AudiobookScheme = "direct" | "revenue_share";
export type AudiobookJobStatus = "open" | "filled" | "cancelled" | "completed";
export type AudiobookApplicationStatus = "pending" | "accepted" | "rejected" | "withdrawn";
export type AudiobookProjectStatus = "active" | "completed" | "cancelled" | "disputed";

export interface PersonRef {
  id: string;
  displayName: string;
}

export interface NovelRef {
  id: string;
  slug: string;
  title: string;
  language: string;
}

export interface AudiobookJob {
  id: string;
  writer: PersonRef;
  novel: NovelRef;
  scheme: AudiobookScheme;
  priceCoins: number | null;
  revenueSharePercent: number | null;
  chaptersCount: number;
  language: string;
  description: string;
  status: AudiobookJobStatus;
  applicationCount: number;
  pendingApplicationCount: number;
  createdAt: string;
}

export interface AudiobookApplication {
  id: string;
  jobId: string;
  applicant: PersonRef;
  message: string;
  status: AudiobookApplicationStatus;
  proposedPriceCoins: number | null;
  proposedRevenuePercent: number | null;
  createdAt: string;
}

export interface AudiobookProject {
  id: string;
  writer: PersonRef;
  voiceActor: PersonRef;
  novel: NovelRef;
  scheme: AudiobookScheme;
  priceCoins: number | null;
  revenueSharePercent: number | null;
  chaptersCount: number;
  deliveredChapters: number;
  language: string;
  status: AudiobookProjectStatus;
  escrowTotal: number;
  escrowReleased: number;
  escrowRefunded: number;
  platformFeePercent: number;
  revisionsIncluded: number;
  createdAt: string;
}

export interface CreateAudiobookJobInput {
  novelSlug: string;
  scheme: AudiobookScheme;
  priceCoins?: number;
  revenueSharePercent?: number;
  chaptersCount: number;
  language: string;
  description?: string;
  deadlineDays?: number;
  revisionsIncluded?: number;
}

// ---------------------------------------------------------------------------
// Raw API shapes (snake_case, per contract)
// ---------------------------------------------------------------------------

interface ApiPerson {
  id: string;
  display_name: string;
}

interface ApiNovelRef {
  id: string;
  slug: string;
  title: string;
  language: string;
}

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
  earnings_coins?: number | null;
  fanfic_license_enabled?: boolean | null;
  fanfic_author_share_percent?: number | null;
  fanfic_eligible?: boolean | null;
  fanfic_of?: { slug: string; title: string; author_name: string } | null;
  fanfic_status?: string | null;
  fanfic_agreed_author_share_percent?: number | null;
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
  unlock_cost_coins?: number | null;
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

interface ApiAudiobookJob {
  id: string;
  writer: ApiPerson;
  novel: ApiNovelRef;
  scheme: string;
  price_coins?: number | null;
  revenue_share_percent?: number | null;
  chapters_count: number;
  language: string;
  description?: string | null;
  status: string;
  application_count?: number | null;
  pending_application_count?: number | null;
  created_at: string;
}

interface ApiAudiobookApplication {
  id: string;
  job_id?: string;
  applicant?: ApiPerson;
  // Defensive: some shapes may name the applicant `voice_actor`/`user`.
  voice_actor?: ApiPerson;
  user?: ApiPerson;
  message?: string | null;
  status: string;
  proposed_price_coins?: number | null;
  proposed_revenue_percent?: number | null;
  created_at: string;
}

interface ApiAudiobookProject {
  id: string;
  writer: ApiPerson;
  voice_actor: ApiPerson;
  novel: ApiNovelRef;
  scheme: string;
  price_coins?: number | null;
  revenue_share_percent?: number | null;
  chapters_count: number;
  delivered_chapters?: number | null;
  language: string;
  status: string;
  escrow_total?: number;
  escrow_released?: number;
  escrow_refunded?: number;
  platform_fee_percent?: number;
  revisions_included?: number | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Mappers (defensive: unknown enum values fall back to a safe default)
// ---------------------------------------------------------------------------

function toPerson(api: ApiPerson | undefined): PersonRef {
  return { id: api?.id ?? "", displayName: api?.display_name ?? "Novelovia" };
}

function toNovelRef(api: ApiNovelRef): NovelRef {
  return { id: api.id, slug: api.slug, title: api.title, language: api.language };
}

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
    publishedChapters: api.published_chapters ?? api.total_chapters ?? 0,
    earningsCoins: api.earnings_coins ?? 0,
    fanficLicenseEnabled: Boolean(api.fanfic_license_enabled),
    fanficAuthorSharePercent: api.fanfic_author_share_percent ?? null,
    fanficEligible: Boolean(api.fanfic_eligible),
    fanficOf: api.fanfic_of
      ? { slug: api.fanfic_of.slug, title: api.fanfic_of.title, authorName: api.fanfic_of.author_name }
      : null,
    fanficStatus: api.fanfic_status ?? "none",
    fanficAgreedSharePercent: api.fanfic_agreed_author_share_percent ?? null,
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
    isLocked: Boolean(api.is_locked) || (api.unlock_cost_coins ?? 0) > 0,
    unlockCostCoins: api.unlock_cost_coins ?? 0,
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

function toAudiobookScheme(raw: string): AudiobookScheme {
  return raw === "revenue_share" ? "revenue_share" : "direct";
}

function toAudiobookJob(api: ApiAudiobookJob): AudiobookJob {
  const statuses: AudiobookJobStatus[] = ["open", "filled", "cancelled", "completed"];
  return {
    id: api.id,
    writer: toPerson(api.writer),
    novel: toNovelRef(api.novel),
    scheme: toAudiobookScheme(api.scheme),
    priceCoins: api.price_coins ?? null,
    revenueSharePercent: api.revenue_share_percent ?? null,
    chaptersCount: api.chapters_count ?? 0,
    language: api.language,
    description: api.description ?? "",
    status: statuses.includes(api.status as AudiobookJobStatus)
      ? (api.status as AudiobookJobStatus)
      : "open",
    applicationCount: api.application_count ?? 0,
    pendingApplicationCount: api.pending_application_count ?? 0,
    createdAt: api.created_at,
  };
}

function toAudiobookApplication(
  api: ApiAudiobookApplication,
  jobId: string,
): AudiobookApplication {
  const statuses: AudiobookApplicationStatus[] = [
    "pending",
    "accepted",
    "rejected",
    "withdrawn",
  ];
  return {
    id: api.id,
    jobId: api.job_id ?? jobId,
    applicant: toPerson(api.applicant ?? api.voice_actor ?? api.user),
    message: api.message ?? "",
    status: statuses.includes(api.status as AudiobookApplicationStatus)
      ? (api.status as AudiobookApplicationStatus)
      : "pending",
    proposedPriceCoins: api.proposed_price_coins ?? null,
    proposedRevenuePercent: api.proposed_revenue_percent ?? null,
    createdAt: api.created_at,
  };
}

function toAudiobookProject(api: ApiAudiobookProject): AudiobookProject {
  const statuses: AudiobookProjectStatus[] = ["active", "completed", "cancelled", "disputed"];
  return {
    id: api.id,
    writer: toPerson(api.writer),
    voiceActor: toPerson(api.voice_actor),
    novel: toNovelRef(api.novel),
    scheme: toAudiobookScheme(api.scheme),
    priceCoins: api.price_coins ?? null,
    revenueSharePercent: api.revenue_share_percent ?? null,
    chaptersCount: api.chapters_count ?? 0,
    deliveredChapters: api.delivered_chapters ?? 0,
    language: api.language,
    status: statuses.includes(api.status as AudiobookProjectStatus)
      ? (api.status as AudiobookProjectStatus)
      : "active",
    escrowTotal: api.escrow_total ?? 0,
    escrowReleased: api.escrow_released ?? 0,
    escrowRefunded: api.escrow_refunded ?? 0,
    platformFeePercent: api.platform_fee_percent ?? 30,
    revisionsIncluded: api.revisions_included ?? 0,
    createdAt: api.created_at,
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
      is_locked: input.isLocked,
      is_published: input.isPublished,
      // Price 0 = not priced yet; omit so the server default applies
      // instead of failing the autosave.
      ...(input.unlockCostCoins !== undefined && input.unlockCostCoins >= 1
        ? { unlock_cost_coins: input.unlockCostCoins }
        : {}),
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
  if (input.isLocked !== undefined) body.is_locked = input.isLocked;
  if (input.isPublished !== undefined) body.is_published = input.isPublished;
  // Omit price 0 ("not priced yet") so a free chapter's autosave
  // never fails price validation; a locked chapter keeps its price.
  if (input.unlockCostCoins !== undefined && input.unlockCostCoins >= 1) {
    body.unlock_cost_coins = input.unlockCostCoins;
  }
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
// Private document pages (outline / structure / notes, 2026-12-13)
//   GET/POST   /api/v1/author/novels/{slug}/documents      -> {documents}
//   GET/PATCH/DELETE /api/v1/author/novels/{slug}/documents/{id}
// Chapters remain the only publishable units; documents are private
// author pages edited on the same surface, never shown to readers.
// ---------------------------------------------------------------------------

export type DocumentKind = "outline" | "structure" | "notes";

export const DOCUMENT_KINDS: DocumentKind[] = ["outline", "structure", "notes"];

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

// ---------------------------------------------------------------------------
// Earnings breakdown
// ---------------------------------------------------------------------------

export async function fetchEarningsBreakdown(): Promise<EarningsBreakdown> {
  const data = await authFetch<{
    breakdown: {
      balance?: number | null;
      total_earned?: number | null;
      total_spent?: number | null;
      by_role?: {
        writer?: number | null;
        translator?: number | null;
        editor?: number | null;
        voice_over?: number | null;
        illustrator?: number | null;
        gift?: number | null;
        original_author?: number | null;
        other?: number | null;
      } | null;
      by_kind?: Record<string, number> | null;
      entries?: {
        id: string;
        amount: number;
        kind: string;
        ref_type: string;
        ref_id: string;
        created_at: string;
      }[];
    };
  }>("/api/v1/me/earnings/breakdown");
  const b = data?.breakdown ?? {};
  return {
    balance: b.balance ?? 0,
    totalEarned: b.total_earned ?? 0,
    totalSpent: b.total_spent ?? 0,
    byRole: {
      writer: b.by_role?.writer ?? 0,
      translator: b.by_role?.translator ?? 0,
      editor: b.by_role?.editor ?? 0,
      voiceOver: b.by_role?.voice_over ?? 0,
      illustrator: b.by_role?.illustrator ?? 0,
      gift: b.by_role?.gift ?? 0,
      originalAuthor: b.by_role?.original_author ?? 0,
      other: b.by_role?.other ?? 0,
    },
    byKind: b.by_kind ?? {},
    entries: (b.entries ?? []).map((e) => ({
      id: e.id,
      amount: e.amount,
      kind: e.kind,
      refType: e.ref_type,
      refId: e.ref_id,
      createdAt: e.created_at,
    })),
  };
}

export type EarningsRange = 7 | 14 | 30 | 90 | 365 | "all";
export type {
  EarningsCategory,
  EarningsSeries,
  EarningsSeriesPoint,
} from "./earningsChart";

function categoryRecord(
  raw: Partial<Record<EarningsCategory, number | null>> | null | undefined,
): Record<EarningsCategory, number> {
  const out = {} as Record<EarningsCategory, number>;
  for (const cat of EARNINGS_CATEGORIES) out[cat] = raw?.[cat] ?? 0;
  return out;
}

/** Creator-earnings buckets split by category for the universal
 *  Studio chart. Canonical earnings only (escrow release, revenue
 *  share, retainer, gift received) — free coins and purchases
 *  never enter the series. 365 = weekly buckets, all = monthly. */
export async function fetchEarningsSeries(
  range: EarningsRange,
): Promise<EarningsSeries> {
  const data = await authFetch<{
    series: {
      granularity?: string | null;
      timezone?: string | null;
      total?: number | null;
      today?: number | null;
      today_by_category?: Partial<
        Record<EarningsCategory, number | null>
      > | null;
      category_totals?: Partial<
        Record<EarningsCategory, number | null>
      > | null;
      points?:
        | {
            date: string;
            coins?: number | null;
            by_category?: Partial<
              Record<EarningsCategory, number | null>
            > | null;
          }[]
        | null;
    };
  }>(`/api/v1/me/earnings/series?days=${range}`);
  const s = data?.series ?? {};
  return {
    range,
    granularity:
      s.granularity === "week" || s.granularity === "month"
        ? s.granularity
        : "day",
    timezone: s.timezone ?? "Asia/Jakarta",
    total: s.total ?? 0,
    today: s.today ?? 0,
    todayByCategory: categoryRecord(s.today_by_category),
    categoryTotals: categoryRecord(s.category_totals),
    points: (s.points ?? []).map((p) => ({
      date: p.date,
      coins: p.coins ?? 0,
      byCategory: categoryRecord(p.by_category),
    })),
  };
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

export interface NovelEarningsSeriesPoint {
  date: string;
  coins: number;
}

export interface NovelEarningsSeries {
  slug: string;
  days: number;
  granularity: "hour" | "day";
  points: NovelEarningsSeriesPoint[];
  totalCoins: number;
  prevCoins: number;
}

/** Daily net income per novel from ledger rows tied to it
 *  (unlock revenue share + novel gifts), owner only. */
export async function fetchNovelEarningsSeries(
  slug: string,
  days: SeriesDays = 30,
): Promise<NovelEarningsSeries> {
  const data = await authFetch<{
    slug?: string;
    days?: number;
    granularity?: string;
    points?: { date: string; coins?: number | null }[] | null;
    total_coins?: number | null;
    prev_coins?: number | null;
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/earnings-series?days=${days}`,
  );
  return {
    slug: data.slug ?? slug,
    days: data.days ?? days,
    points: (data.points ?? []).map((p) => ({
      date: p.date,
      coins: p.coins ?? 0,
    })),
    granularity: data.granularity === "hour" ? "hour" : "day",
    totalCoins: data.total_coins ?? 0,
    prevCoins: data.prev_coins ?? 0,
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
  totalEarnings: number;
  likes: number;
  comments: number;
  rating: number;
}

/** Per-work totals for Analisis Pembaca/Pendapatan (own novels). */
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
          total_earnings?: number | null;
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
    totalEarnings: n.total_earnings ?? 0,
    likes: n.likes ?? 0,
    comments: n.comments ?? 0,
    rating: n.rating ?? 0,
  }));
}

// ---------------------------------------------------------------------------
// Voice profile
// ---------------------------------------------------------------------------

export async function fetchVoiceProfile(): Promise<VoiceProfile | null> {
  const data = await authFetch<{
    profile: {
      user_id: string;
      languages?: string[] | null;
      sample_note?: string | null;
      bio?: string | null;
      vocal_range?: string | null;
      accent?: string | null;
      equipment?: string | null;
      rate_note?: string | null;
      accepting_jobs?: boolean | null;
      turnaround_days?: number | null;
      has_sample?: boolean | null;
      packages?: ApiTalentPackage[] | null;
      available_from?: string | null;
      weekly_hours?: number | null;
      updated_at?: string | null;
    } | null;
  }>("/api/v1/me/voice-profile");
  if (!data.profile) return null;
  return {
    userId: data.profile.user_id,
    languages: data.profile.languages ?? [],
    sampleNote: data.profile.sample_note ?? "",
    bio: data.profile.bio ?? "",
    vocalRange: data.profile.vocal_range ?? "",
    accent: data.profile.accent ?? "",
    equipment: data.profile.equipment ?? "",
    rateNote: data.profile.rate_note ?? "",
    acceptingJobs: data.profile.accepting_jobs ?? true,
    turnaroundDays: data.profile.turnaround_days ?? null,
    hasSample: data.profile.has_sample ?? false,
    packages: toTalentPackages(data.profile.packages),
    availableFrom: data.profile.available_from ?? null,
    weeklyHours: data.profile.weekly_hours ?? null,
    updatedAt: data.profile.updated_at ?? null,
  };
}

/** Saving the profile also activates the voice_over capability. */
export async function saveVoiceProfile(input: {
  languages: string[];
  sampleNote: string;
  bio: string;
  vocalRange?: string;
  accent?: string;
  equipment?: string;
  rateNote?: string;
  acceptingJobs?: boolean;
  turnaroundDays?: number | null;
  packages?: TalentPackage[];
  availableFrom?: string | null;
  weeklyHours?: number | null;
}): Promise<VoiceProfile> {
  const data = await authFetch<{
    profile: {
      user_id: string;
      languages?: string[] | null;
      sample_note?: string | null;
      bio?: string | null;
      vocal_range?: string | null;
      accent?: string | null;
      equipment?: string | null;
      rate_note?: string | null;
      accepting_jobs?: boolean | null;
      turnaround_days?: number | null;
      has_sample?: boolean | null;
      packages?: ApiTalentPackage[] | null;
      available_from?: string | null;
      weekly_hours?: number | null;
      updated_at?: string | null;
    };
  }>("/api/v1/me/voice-profile", {
    method: "PUT",
    body: JSON.stringify({
      languages: input.languages,
      sample_note: input.sampleNote.trim(),
      bio: input.bio.trim(),
      vocal_range: (input.vocalRange ?? "").trim(),
      accent: (input.accent ?? "").trim(),
      equipment: (input.equipment ?? "").trim(),
      rate_note: (input.rateNote ?? "").trim(),
      accepting_jobs: input.acceptingJobs ?? true,
      turnaround_days: input.turnaroundDays ?? null,
      packages: talentPackagesToApi(input.packages ?? []),
      available_from: input.availableFrom || null,
      weekly_hours: input.weeklyHours ?? null,
    }),
  });
  return {
    userId: data.profile.user_id,
    languages: data.profile.languages ?? input.languages,
    sampleNote: data.profile.sample_note ?? input.sampleNote,
    bio: data.profile.bio ?? input.bio,
    vocalRange: data.profile.vocal_range ?? input.vocalRange ?? "",
    accent: data.profile.accent ?? input.accent ?? "",
    equipment: data.profile.equipment ?? input.equipment ?? "",
    rateNote: data.profile.rate_note ?? input.rateNote ?? "",
    acceptingJobs: data.profile.accepting_jobs ?? input.acceptingJobs ?? true,
    turnaroundDays:
      data.profile.turnaround_days ?? input.turnaroundDays ?? null,
    hasSample: data.profile.has_sample ?? false,
    packages: toTalentPackages(data.profile.packages),
    availableFrom: data.profile.available_from ?? input.availableFrom ?? null,
    weeklyHours: data.profile.weekly_hours ?? input.weeklyHours ?? null,
    updatedAt: data.profile.updated_at ?? null,
  };
}

// ---------------------------------------------------------------------------
// Audiobook jobs / applications / projects
// ---------------------------------------------------------------------------

export async function createAudiobookJob(
  input: CreateAudiobookJobInput,
): Promise<AudiobookJob> {
  const data = await authFetch<{ job: ApiAudiobookJob }>("/api/v1/audiobook/jobs", {
    method: "POST",
    body: JSON.stringify({
      novel_slug: input.novelSlug,
      scheme: input.scheme,
      ...(input.priceCoins !== undefined ? { price_coins: input.priceCoins } : {}),
      ...(input.revenueSharePercent !== undefined
        ? { revenue_share_percent: input.revenueSharePercent }
        : {}),
      chapters_count: input.chaptersCount,
      language: input.language,
      ...(input.description?.trim()
        ? { description: input.description.trim() }
        : {}),
      ...(input.deadlineDays ? { deadline_days: input.deadlineDays } : {}),
      ...(input.revisionsIncluded !== undefined
        ? { revisions_included: input.revisionsIncluded }
        : {}),
    }),
  });
  return toAudiobookJob(data.job);
}

export interface AudiobookJobsPage {
  jobs: AudiobookJob[];
  total: number;
}

/** Open jobs by default; `mine` returns the writer's own jobs.
 * Total disertakan supaya limit server tidak memotong diam-diam. */
export async function fetchAudiobookJobsPage(
  mine = false,
  filters?: { language?: string; scheme?: string },
  offset = 0,
): Promise<AudiobookJobsPage> {
  const params = new URLSearchParams();
  if (mine) params.set("mine", "1");
  if (filters?.language) params.set("language", filters.language);
  if (filters?.scheme) params.set("scheme", filters.scheme);
  params.set("limit", "100");
  params.set("offset", String(offset));
  const data = await authFetch<{ jobs: ApiAudiobookJob[]; total?: number }>(
    `/api/v1/audiobook/jobs?${params.toString()}`,
  );
  const jobs = (data.jobs ?? []).map(toAudiobookJob);
  return { jobs, total: data.total ?? jobs.length };
}

export async function fetchAudiobookJobs(
  mine = false,
  filters?: { language?: string; scheme?: string },
): Promise<AudiobookJob[]> {
  return (await fetchAudiobookJobsPage(mine, filters)).jobs;
}

export async function fetchAudiobookJob(
  jobId: string,
): Promise<{ job: AudiobookJob; applications: AudiobookApplication[] }> {
  const data = await authFetch<{
    job: ApiAudiobookJob;
    applications?: ApiAudiobookApplication[];
  }>(`/api/v1/audiobook/jobs/${encodeURIComponent(jobId)}`);
  return {
    job: toAudiobookJob(data.job),
    applications: (data.applications ?? []).map((a) =>
      toAudiobookApplication(a, jobId),
    ),
  };
}

export async function applyAudiobookJob(
  jobId: string,
  message: string,
  counter?: { priceCoins?: number; revenuePercent?: number },
): Promise<AudiobookApplication> {
  const data = await authFetch<{ application: ApiAudiobookApplication }>(
    `/api/v1/audiobook/jobs/${encodeURIComponent(jobId)}/apply`,
    {
      method: "POST",
      body: JSON.stringify({
        message: message.trim(),
        ...(counter?.priceCoins
          ? { proposed_price_coins: counter.priceCoins }
          : {}),
        ...(counter?.revenuePercent
          ? { proposed_revenue_percent: counter.revenuePercent }
          : {}),
      }),
    },
  );
  return toAudiobookApplication(data.application, jobId);
}

/** Writer accepts an application → audiobook project created. */
export async function acceptAudiobookApplication(
  jobId: string,
  applicationId: string,
): Promise<AudiobookProject> {
  const data = await authFetch<{ project: ApiAudiobookProject }>(
    `/api/v1/audiobook/jobs/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicationId)}/accept`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toAudiobookProject(data.project);
}

export async function fetchMyAudiobookProjects(): Promise<AudiobookProject[]> {
  const data = await authFetch<{ projects: ApiAudiobookProject[] }>(
    "/api/v1/me/audiobook-projects",
  );
  return (data.projects ?? []).map(toAudiobookProject);
}

export async function updateAudiobookProgress(
  projectId: string,
  deliveredChapters: number,
): Promise<AudiobookProject> {
  const data = await authFetch<{ project: ApiAudiobookProject }>(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/progress`,
    {
      method: "POST",
      body: JSON.stringify({ delivered_chapters: deliveredChapters }),
    },
  );
  return toAudiobookProject(data.project);
}

export interface AudioDelivery {
  id: string;
  chapterNumber: number;
  durationSeconds: number;
  status: "submitted" | "accepted" | "revision";
  revisionReason: string;
  revisionCount: number;
  releasedCoins: number;
  submittedAt: string;
}

export async function fetchAudioDeliveries(
  projectId: string,
): Promise<AudioDelivery[]> {
  const data = await authFetch<{
    deliveries: {
      id: string;
      chapter_number: number;
      duration_seconds: number;
      status: AudioDelivery["status"];
      revision_reason: string;
      revision_count?: number | null;
      released_coins: number;
      submitted_at: string;
    }[];
  }>(`/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/deliveries`);
  return (data.deliveries ?? []).map((d) => ({
    id: d.id,
    chapterNumber: d.chapter_number,
    durationSeconds: d.duration_seconds,
    status: d.status,
    revisionReason: d.revision_reason,
    revisionCount: d.revision_count ?? 0,
    releasedCoins: d.released_coins,
    submittedAt: d.submitted_at,
  }));
}

export async function uploadAudioDelivery(
  projectId: string,
  chapterNumber: number,
  file: File,
  durationSeconds: number,
): Promise<void> {
  const form = new FormData();
  form.append("audio", file);
  form.append("chapter_number", String(chapterNumber));
  form.append("duration_seconds", String(Math.round(durationSeconds)));
  await authFetch(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/deliveries`,
    { method: "POST", body: form },
  );
}

export async function reviewAudioDelivery(
  projectId: string,
  deliveryId: string,
  decision: "accept" | "revision",
  reason = "",
): Promise<void> {
  await authFetch(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/deliveries/${encodeURIComponent(deliveryId)}/review`,
    { method: "POST", body: JSON.stringify({ decision, reason }) },
  );
}

export async function cancelAudiobookProject(
  projectId: string,
): Promise<AudiobookProject> {
  const data = await authFetch<{ project: ApiAudiobookProject }>(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/cancel`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toAudiobookProject(data.project);
}

export async function completeAudiobookProject(
  projectId: string,
): Promise<AudiobookProject> {
  const data = await authFetch<{ project: ApiAudiobookProject }>(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/complete`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toAudiobookProject(data.project);
}

// ---------------------------------------------------------------------------
// Illustrator profile + cover jobs/bids/contracts (Maulana, 2026-12-13)
// Cover payment is direct coin escrow: held when the writer accepts a
// bid, released when the writer accepts the delivered cover. No revenue
// share for covers yet.
// ---------------------------------------------------------------------------

export interface IllustratorProfile {
  userId: string;
  portfolioUrls: string[];
  styles: string[];
  bio: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
  updatedAt: string | null;
}

export type CoverJobStatus = "open" | "filled" | "cancelled" | "completed";

export interface CoverNovelRef extends NovelRef {
  coverUrl: string | null;
}

export interface CoverJob {
  id: string;
  writer: PersonRef;
  novel: CoverNovelRef;
  brief: string;
  styleNotes: string;
  budgetCoins: number;
  status: CoverJobStatus;
  bidCount: number;
  pendingBidCount: number;
  createdAt: string;
}

export type CoverBidStatus = "pending" | "accepted" | "rejected" | "withdrawn";

export interface CoverBid {
  id: string;
  bidder: PersonRef;
  priceCoins: number;
  message: string;
  status: CoverBidStatus;
  createdAt: string;
}

/**
 * Contract status is kept as a raw string: the lifecycle (active →
 * delivered → completed / cancelled, possibly rejected for revision) is
 * still settling server-side, so the UI maps known values and degrades
 * gracefully for new ones instead of guessing.
 */
export interface CoverContract {
  id: string;
  jobId: string;
  writer: PersonRef;
  illustrator: PersonRef;
  novel: CoverNovelRef;
  priceCoins: number;
  escrow: { total: number; released: number; refunded: number; held: number };
  status: string;
  /** Final cover URL; null for the writer until acceptance. */
  deliveredCoverUrl: string | null;
  /** Watermarked preview endpoint (auth required) shown to the
   *  writer before acceptance; fetch via fetchCoverPreviewBlobUrl. */
  deliveredCoverPreviewUrl: string | null;
  coverPreviewWatermarked: boolean;
  sketch: CoverSketch | null;
  createdAt: string;
}

interface ApiIllustratorProfile {
  user_id: string;
  portfolio_urls?: string[] | null;
  styles?: string[] | null;
  bio?: string | null;
  rate_note?: string | null;
  accepting_jobs?: boolean | null;
  turnaround_days?: number | null;
  packages?: ApiTalentPackage[] | null;
  available_from?: string | null;
  weekly_hours?: number | null;
  updated_at?: string | null;
}

interface ApiCoverNovelRef extends ApiNovelRef {
  cover_url?: string | null;
}

interface ApiCoverJob {
  id: string;
  writer: ApiPerson;
  novel: ApiCoverNovelRef;
  brief?: string | null;
  style_notes?: string | null;
  budget_coins?: number | null;
  status: string;
  bid_count?: number | null;
  pending_bid_count?: number | null;
  created_at: string;
}

interface ApiCoverBid {
  id: string;
  bidder: ApiPerson;
  price_coins?: number | null;
  message?: string | null;
  status: string;
  created_at: string;
}

interface ApiCoverContract {
  id: string;
  job_id: string;
  writer: ApiPerson;
  illustrator: ApiPerson;
  novel: ApiCoverNovelRef;
  price_coins?: number | null;
  escrow?: {
    total?: number | null;
    released?: number | null;
    refunded?: number | null;
    held?: number | null;
  } | null;
  status: string;
  delivered_cover_url?: string | null;
  delivered_cover_preview_url?: string | null;
  cover_preview_watermarked?: boolean | null;
  sketch?: ApiCoverSketch | null;
  created_at: string;
}

function toIllustratorProfile(api: ApiIllustratorProfile): IllustratorProfile {
  return {
    userId: api.user_id,
    portfolioUrls: api.portfolio_urls ?? [],
    styles: api.styles ?? [],
    bio: api.bio ?? "",
    rateNote: api.rate_note ?? "",
    acceptingJobs: api.accepting_jobs ?? true,
    turnaroundDays: api.turnaround_days ?? null,
    packages: toTalentPackages(api.packages),
    availableFrom: api.available_from ?? null,
    weeklyHours: api.weekly_hours ?? null,
    updatedAt: api.updated_at ?? null,
  };
}

function toCoverNovelRef(api: ApiCoverNovelRef): CoverNovelRef {
  return { ...toNovelRef(api), coverUrl: resolveCoverUrl(api.cover_url) };
}

function toCoverJob(api: ApiCoverJob): CoverJob {
  const statuses: CoverJobStatus[] = ["open", "filled", "cancelled", "completed"];
  return {
    id: api.id,
    writer: toPerson(api.writer),
    novel: toCoverNovelRef(api.novel),
    brief: api.brief ?? "",
    styleNotes: api.style_notes ?? "",
    budgetCoins: api.budget_coins ?? 0,
    status: statuses.includes(api.status as CoverJobStatus)
      ? (api.status as CoverJobStatus)
      : "open",
    bidCount: api.bid_count ?? 0,
    pendingBidCount: api.pending_bid_count ?? 0,
    createdAt: api.created_at,
  };
}

function toCoverBid(api: ApiCoverBid): CoverBid {
  const statuses: CoverBidStatus[] = ["pending", "accepted", "rejected", "withdrawn"];
  return {
    id: api.id,
    bidder: toPerson(api.bidder),
    priceCoins: api.price_coins ?? 0,
    message: api.message ?? "",
    status: statuses.includes(api.status as CoverBidStatus)
      ? (api.status as CoverBidStatus)
      : "pending",
    createdAt: api.created_at,
  };
}

function toCoverContract(api: ApiCoverContract): CoverContract {
  return {
    id: api.id,
    jobId: api.job_id,
    writer: toPerson(api.writer),
    illustrator: toPerson(api.illustrator),
    novel: toCoverNovelRef(api.novel),
    priceCoins: api.price_coins ?? 0,
    escrow: {
      total: api.escrow?.total ?? 0,
      released: api.escrow?.released ?? 0,
      refunded: api.escrow?.refunded ?? 0,
      held: api.escrow?.held ?? 0,
    },
    status: api.status,
    deliveredCoverUrl: resolveCoverUrl(api.delivered_cover_url),
    deliveredCoverPreviewUrl: api.delivered_cover_preview_url ?? null,
    coverPreviewWatermarked: Boolean(api.cover_preview_watermarked),
    sketch: toCoverSketch(api.sketch),
    createdAt: api.created_at,
  };
}

/**
 * Fetch the watermarked delivered-cover preview with the session
 * attached and return a blob object URL for <img src>. The preview
 * endpoint requires the session, so a bare <img src> cannot carry it;
 * the final URL stays hidden from the writer until acceptance.
 * Caller owns the object URL and must revoke it.
 */
export async function fetchCoverPreviewBlobUrl(
  previewUrl: string,
): Promise<string> {
  const url = previewUrl.startsWith("/") ? `${API_URL}${previewUrl}` : previewUrl;
  const res = await fetchSessionResponse(url);
  if (!res.ok) {
    throw new ApiError(res.status, { error: "cover_preview_failed" });
  }
  return URL.createObjectURL(await res.blob());
}

export async function fetchIllustratorProfile(): Promise<IllustratorProfile | null> {
  const data = await authFetch<{ profile: ApiIllustratorProfile | null }>(
    "/api/v1/me/illustrator-profile",
  );
  return data.profile ? toIllustratorProfile(data.profile) : null;
}

/** Saving the profile also activates the illustrator capability. */
export async function saveIllustratorProfile(input: {
  portfolioUrls: string[];
  styles: string[];
  bio: string;
  rateNote?: string;
  acceptingJobs?: boolean;
  turnaroundDays?: number | null;
  packages?: TalentPackage[];
  availableFrom?: string | null;
  weeklyHours?: number | null;
}): Promise<IllustratorProfile> {
  const data = await authFetch<{ profile: ApiIllustratorProfile }>(
    "/api/v1/me/illustrator-profile",
    {
      method: "PUT",
      body: JSON.stringify({
        portfolio_urls: input.portfolioUrls,
        styles: input.styles,
        bio: input.bio.trim(),
        rate_note: (input.rateNote ?? "").trim(),
        accepting_jobs: input.acceptingJobs ?? true,
        turnaround_days: input.turnaroundDays ?? null,
        packages: talentPackagesToApi(input.packages ?? []),
        available_from: input.availableFrom || null,
        weekly_hours: input.weeklyHours ?? null,
      }),
    },
  );
  return toIllustratorProfile(data.profile);
}

export async function createCoverJob(input: {
  novelSlug: string;
  brief: string;
  styleNotes: string;
  budgetCoins: number;
  deadlineDays?: number;
  revisionsIncluded?: number;
}): Promise<CoverJob> {
  const data = await authFetch<{ job: ApiCoverJob }>("/api/v1/cover-jobs", {
    method: "POST",
    body: JSON.stringify({
      novel_slug: input.novelSlug,
      brief: input.brief.trim(),
      style_notes: input.styleNotes.trim(),
      budget_coins: input.budgetCoins,
      ...(input.deadlineDays ? { deadline_days: input.deadlineDays } : {}),
      ...(input.revisionsIncluded !== undefined
        ? { revisions_included: input.revisionsIncluded }
        : {}),
    }),
  });
  return toCoverJob(data.job);
}

/** Open jobs by default; `mine` returns the writer's own cover jobs. */
export async function fetchCoverJobs(
  mine = false,
  language?: string,
): Promise<CoverJob[]> {
  const params = new URLSearchParams();
  if (mine) params.set("mine", "1");
  if (language) params.set("language", language);
  const query = params.toString();
  const data = await authFetch<{ jobs: ApiCoverJob[] }>(
    `/api/v1/cover-jobs${query ? `?${query}` : ""}`,
  );
  return (data.jobs ?? []).map(toCoverJob);
}

export async function fetchCoverJob(
  jobId: string,
): Promise<{ job: CoverJob; bids: CoverBid[] }> {
  const data = await authFetch<{ job: ApiCoverJob; bids?: ApiCoverBid[] }>(
    `/api/v1/cover-jobs/${encodeURIComponent(jobId)}`,
  );
  return { job: toCoverJob(data.job), bids: (data.bids ?? []).map(toCoverBid) };
}

export async function bidCoverJob(
  jobId: string,
  input: { priceCoins: number; message: string },
): Promise<CoverBid> {
  const data = await authFetch<{ bid: ApiCoverBid }>(
    `/api/v1/cover-jobs/${encodeURIComponent(jobId)}/bids`,
    {
      method: "POST",
      body: JSON.stringify({
        price_coins: input.priceCoins,
        message: input.message.trim(),
      }),
    },
  );
  return toCoverBid(data.bid);
}

/** Writer accepts a bid → cover contract created, escrow held. */
export async function acceptCoverBid(
  jobId: string,
  bidId: string,
): Promise<CoverContract> {
  const data = await authFetch<{ contract: ApiCoverContract }>(
    `/api/v1/cover-jobs/${encodeURIComponent(jobId)}/bids/${encodeURIComponent(bidId)}/accept`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toCoverContract(data.contract);
}

export async function fetchMyCoverContracts(): Promise<CoverContract[]> {
  const data = await authFetch<{ contracts: ApiCoverContract[] }>(
    "/api/v1/me/cover-contracts",
  );
  return (data.contracts ?? []).map(toCoverContract);
}

export async function deliverCover(
  contractId: string,
  coverUrl: string,
): Promise<CoverContract> {
  const data = await authFetch<{ contract: ApiCoverContract }>(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/deliver`,
    { method: "POST", body: JSON.stringify({ cover_url: coverUrl.trim() }) },
  );
  return toCoverContract(data.contract);
}

export async function acceptCoverContract(contractId: string): Promise<CoverContract> {
  const data = await authFetch<{ contract: ApiCoverContract }>(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/accept`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toCoverContract(data.contract);
}

export async function rejectCoverContract(
  contractId: string,
  reason: string,
): Promise<CoverContract> {
  const data = await authFetch<{ contract: ApiCoverContract }>(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/reject`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
  return toCoverContract(data.contract);
}

export async function cancelCoverContract(contractId: string): Promise<CoverContract> {
  const data = await authFetch<{ contract: ApiCoverContract }>(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/cancel`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toCoverContract(data.contract);
}

// ---------------------------------------------------------------------------
// Fanfic licensing (Fase 3, 2026-12-13)
//   GET/PUT /api/v1/author/novels/{slug}/fanfic-license
//   POST    /api/v1/author/novels/{slug}/fanfic        (create fanfic)
//   GET     /api/v1/me/fanfic-offers                   (inbox, both sides)
//   POST    /api/v1/fanfic-offers/{id}/respond         (accept/reject/counter)
// The original author sets authorSharePercent at 20+ published
// chapters; a fanfic creator accepts it or counter-offers.
// ---------------------------------------------------------------------------

export interface FanficLicense {
  novelId: string;
  enabled: boolean;
  authorSharePercent: number;
  terms: string;
  publishedChapters: number;
  eligible: boolean;
  minChapters: number;
  updatedAt: string | null;
}

interface ApiFanficLicense {
  novel_id: string;
  enabled: boolean;
  author_share_percent: number;
  terms: string;
  published_chapters: number;
  eligible: boolean;
  min_chapters: number;
  updated_at?: string | null;
}

function toFanficLicense(api: ApiFanficLicense): FanficLicense {
  return {
    novelId: api.novel_id,
    enabled: Boolean(api.enabled),
    authorSharePercent: api.author_share_percent ?? 20,
    terms: api.terms ?? "",
    publishedChapters: api.published_chapters ?? 0,
    eligible: Boolean(api.eligible),
    minChapters: api.min_chapters ?? 20,
    updatedAt: api.updated_at ?? null,
  };
}

export async function fetchFanficLicense(slug: string): Promise<FanficLicense> {
  const data = await authFetch<{ license?: ApiFanficLicense | null }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/fanfic-license`,
  );
  // No license row yet = defaults, never a crash in novel settings.
  if (!data?.license) {
    return {
      novelId: "",
      enabled: false,
      authorSharePercent: 20,
      terms: "",
      publishedChapters: 0,
      eligible: false,
      minChapters: 20,
      updatedAt: null,
    };
  }
  return toFanficLicense(data.license);
}

export async function saveFanficLicense(
  slug: string,
  input: { enabled: boolean; authorSharePercent: number; terms: string },
): Promise<FanficLicense> {
  const data = await authFetch<{ license: ApiFanficLicense }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/fanfic-license`,
    {
      method: "PUT",
      body: JSON.stringify({
        enabled: input.enabled,
        author_share_percent: Math.min(
          80,
          Math.max(0, Math.round(input.authorSharePercent) || 0),
        ),
        terms: input.terms.trim(),
      }),
    },
  );
  return toFanficLicense(data.license);
}

export type FanficOfferStatus = "pending" | "countered" | "accepted" | "rejected";

export interface FanficOffer {
  id: string;
  originalNovelId: string;
  originalSlug: string;
  originalTitle: string;
  originalAuthorName: string;
  fanficNovelId: string;
  fanficSlug: string;
  fanficTitle: string;
  fanficAuthorName: string;
  proposedAuthorSharePercent: number;
  counterAuthorSharePercent: number | null;
  agreedAuthorSharePercent: number | null;
  listedAuthorSharePercent: number;
  message: string;
  status: FanficOfferStatus;
  direction: "incoming" | "outgoing";
  createdAt: string;
  updatedAt: string;
}

interface ApiFanficOffer {
  id: string;
  original_novel_id?: string;
  original_slug: string;
  original_title: string;
  original_author_name: string;
  fanfic_novel_id?: string;
  fanfic_slug: string;
  fanfic_title: string;
  fanfic_author_name: string;
  proposed_author_share_percent: number;
  counter_author_share_percent?: number | null;
  agreed_author_share_percent?: number | null;
  listed_author_share_percent: number;
  message: string;
  status: string;
  direction: string;
  created_at: string;
  updated_at: string;
}

function toFanficOffer(api: ApiFanficOffer): FanficOffer {
  const statuses: FanficOfferStatus[] = ["pending", "countered", "accepted", "rejected"];
  return {
    id: api.id,
    originalNovelId: api.original_novel_id ?? "",
    originalSlug: api.original_slug,
    originalTitle: api.original_title,
    originalAuthorName: api.original_author_name,
    fanficNovelId: api.fanfic_novel_id ?? "",
    fanficSlug: api.fanfic_slug,
    fanficTitle: api.fanfic_title,
    fanficAuthorName: api.fanfic_author_name,
    proposedAuthorSharePercent: api.proposed_author_share_percent,
    counterAuthorSharePercent: api.counter_author_share_percent ?? null,
    agreedAuthorSharePercent: api.agreed_author_share_percent ?? null,
    listedAuthorSharePercent: api.listed_author_share_percent,
    message: api.message ?? "",
    status: statuses.includes(api.status as FanficOfferStatus)
      ? (api.status as FanficOfferStatus)
      : "pending",
    direction: api.direction === "incoming" ? "incoming" : "outgoing",
    createdAt: api.created_at,
    updatedAt: api.updated_at,
  };
}

export interface CreateFanficInput {
  title: string;
  slug?: string;
  genre: string;
  language: string;
  country: string;
  synopsis: string;
  coverUrl?: string;
  tags: string[];
  mode: "accept" | "counter";
  proposedAuthorSharePercent?: number;
  message?: string;
}

export async function createFanfic(
  originalSlug: string,
  input: CreateFanficInput,
): Promise<{ slug: string; offerId: string; fanficStatus: string }> {
  const data = await authFetch<{
    novel: { slug: string };
    offer_id: string;
    fanfic_status: string;
  }>(`/api/v1/author/novels/${encodeURIComponent(originalSlug)}/fanfic`, {
    method: "POST",
    body: JSON.stringify({
      title: input.title.trim(),
      ...(input.slug?.trim() ? { slug: input.slug.trim() } : {}),
      genre: input.genre,
      language: input.language,
      country: input.country,
      synopsis: input.synopsis.trim(),
      ...(input.coverUrl ? { cover_url: input.coverUrl } : {}),
      tags: input.tags,
      mode: input.mode,
      ...(input.mode === "counter"
        ? { proposed_author_share_percent: input.proposedAuthorSharePercent }
        : {}),
      message: (input.message ?? "").trim(),
    }),
  });
  return {
    slug: data.novel.slug,
    offerId: data.offer_id,
    fanficStatus: data.fanfic_status,
  };
}

export async function fetchMyFanficOffers(): Promise<FanficOffer[]> {
  const data = await authFetch<{ offers: ApiFanficOffer[] }>(
    "/api/v1/me/fanfic-offers",
  );
  return (data.offers ?? []).map(toFanficOffer);
}

export async function respondFanficOffer(
  offerId: string,
  input: { action: "accept" | "reject" | "counter"; percent?: number; message?: string },
): Promise<FanficOffer> {
  const data = await authFetch<{ offer: ApiFanficOffer }>(
    `/api/v1/fanfic-offers/${encodeURIComponent(offerId)}/respond`,
    {
      method: "POST",
      body: JSON.stringify({
        action: input.action,
        ...(input.action === "counter" ? { percent: input.percent } : {}),
        message: (input.message ?? "").trim(),
      }),
    },
  );
  return toFanficOffer(data.offer);
}

export async function disputeCoverContract(
  contractId: string,
  reason: string,
): Promise<void> {
  await authFetch(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/dispute`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

export async function disputeAudiobookProject(
  projectId: string,
  reason: string,
): Promise<void> {
  await authFetch(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/dispute`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

export async function rateStudioDeal(
  refType: "cover_contract" | "audiobook_project",
  id: string,
  stars: number,
  comment = "",
): Promise<void> {
  await authFetch(`/api/v1/studio-deals/${refType}/${encodeURIComponent(id)}/rate`, {
    method: "POST",
    body: JSON.stringify({ stars, comment }),
  });
}

export async function uploadVoiceSample(file: File): Promise<string> {
  const form = new FormData();
  form.append("audio", file);
  const data = await authFetch<{ sample_url: string }>(
    "/api/v1/me/voice-sample",
    { method: "POST", body: form },
  );
  return data.sample_url;
}

export async function deleteVoiceSample(): Promise<void> {
  await authFetch("/api/v1/me/voice-sample", { method: "DELETE" });
}

export async function fetchAudiobookManuscript(
  projectId: string,
  chapterNumber: number,
): Promise<{ title: string; body: string; pronunciationNotes: string }> {
  const data = await authFetch<{
    chapter: { title: string; body: string; pronunciation_notes: string };
  }>(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/chapters/${chapterNumber}`,
  );
  return {
    title: data.chapter.title,
    body: data.chapter.body,
    pronunciationNotes: data.chapter.pronunciation_notes,
  };
}

export async function savePronunciationNotes(
  projectId: string,
  notes: string,
): Promise<void> {
  await authFetch(
    `/api/v1/audiobook/projects/${encodeURIComponent(projectId)}/pronunciation`,
    { method: "PUT", body: JSON.stringify({ notes }) },
  );
}

export interface TalentCard {
  userId: string;
  displayName: string;
  capability: string;
  headline: string;
  languages: string[];
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
  ratingAverage: number;
  ratingCount: number;
  sampleUrl: string | null;
}

export async function searchTalent(filters?: {
  capability?: string;
  language?: string;
  accepting?: boolean;
  q?: string;
  minRating?: number;
}): Promise<TalentCard[]> {
  const params = new URLSearchParams();
  if (filters?.capability) params.set("capability", filters.capability);
  if (filters?.language) params.set("language", filters.language);
  if (filters?.accepting) params.set("accepting", "1");
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  if (filters?.minRating) params.set("min_rating", String(filters.minRating));
  const query = params.toString();
  const data = await authFetch<{
    talent: {
      user_id: string;
      display_name: string;
      capability: string;
      headline: string;
      languages: string[];
      rate_note: string;
      accepting_jobs: boolean;
      turnaround_days?: number | null;
      packages?: ApiTalentPackage[] | null;
      available_from?: string | null;
      weekly_hours?: number | null;
      rating_average: number;
      rating_count: number;
      sample_url?: string;
    }[];
  }>(`/api/v1/talent${query ? `?${query}` : ""}`);
  return (data.talent ?? []).map((card) => ({
    userId: card.user_id,
    displayName: card.display_name,
    capability: card.capability,
    headline: card.headline,
    languages: card.languages ?? [],
    rateNote: card.rate_note,
    acceptingJobs: card.accepting_jobs,
    turnaroundDays: card.turnaround_days ?? null,
    packages: toTalentPackages(card.packages),
    availableFrom: card.available_from ?? null,
    weeklyHours: card.weekly_hours ?? null,
    ratingAverage: card.rating_average,
    ratingCount: card.rating_count,
    sampleUrl: card.sample_url ?? null,
  }));
}

export interface ScheduledChapter {
  novelSlug: string;
  novelTitle: string;
  coverUrl: string | null;
  chapterId: string;
  number: number;
  chapterLabel: string;
  title: string;
  isLocked: boolean;
  scheduledAt: string;
}

/** Jadwal Rilis: own future scheduled chapters, soonest first. */
export async function fetchScheduledChapters(
  limit = 50,
): Promise<ScheduledChapter[]> {
  const data = await authFetch<{
    chapters?:
      | {
          novel_slug: string;
          novel_title: string;
          cover_url?: string | null;
          chapter_id: string;
          number: number;
          chapter_label?: string | null;
          title: string;
          is_locked?: boolean | null;
          scheduled_at: string;
        }[]
      | null;
  }>(`/api/v1/author/scheduled-chapters?limit=${limit}`);
  return (data.chapters ?? []).map((c) => ({
    novelSlug: c.novel_slug,
    novelTitle: c.novel_title,
    coverUrl: c.cover_url ?? null,
    chapterId: c.chapter_id,
    number: c.number,
    chapterLabel: c.chapter_label?.trim() || "Bab",
    title: c.title,
    isLocked: Boolean(c.is_locked),
    scheduledAt: c.scheduled_at,
  }));
}
