// frontend/lib/marketplace.ts — Fase 2 marketplace API client.
//
// Translator + editor marketplace: capabilities, jobs, bids, contracts
// (escrow + milestones), ratings, earnings. Follows lib/api.ts patterns:
// snake_case wire shapes mapped to camelCase, authenticated calls through
// authFetch() (refresh-on-401), errors as ApiError with {"error":"code"}.

import { ApiError, authFetch, authFetchBlob } from "./api";
import {
  talentPackagesToApi,
  toEditorChapterReview,
  toTalentPackages,
  type ApiEditorChapterReview,
  type ApiTalentPackage,
  type EditorChapterReview,
  type TalentPackage,
} from "./roleWorkflows";

export type { EditorChapterReview, TalentPackage };

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Capability = "translator" | "editor";
export type JobType = "translation" | "editor";
export type Scheme = "direct" | "revenue_share" | "bidding";
export type JobStatus = "open" | "filled" | "cancelled";
export type BidStatus = "pending" | "accepted" | "rejected" | "withdrawn";
export type ContractStatus =
  | "active"
  | "completed"
  | "cancelled"
  | "disputed"
  | "payment_failed";
export type MilestoneStatus = "delivered" | "accepted" | "rejected";

/** Languages offered in marketplace filters/forms (ISO 639-1 codes). */
export const MARKET_LANGUAGES = [
  "id",
  "en",
  "ms",
  "ja",
  "ko",
  "zh",
  "th",
  "vi",
  "es",
  "pt",
  "fr",
  "de",
  "ar",
  "hi",
] as const;

export interface Rating {
  average: number;
  count: number;
}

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

export interface CapabilityInfo {
  capability: Capability;
  bio: string;
}

export interface UserProfile {
  id: string;
  displayName: string;
  role: string;
  capabilities: CapabilityInfo[];
  rating: Rating;
}

/** Payment terms shared by jobs, bids, and contracts. Null = not applicable. */
export interface Terms {
  pricePer1000Words: number | null;
  revenueSharePercent: number | null;
  retainerCoinsPerMonth: number | null;
}

export interface Job extends Terms {
  id: string;
  writer: PersonRef;
  novel: NovelRef;
  type: JobType;
  scheme: Scheme;
  sourceLanguage: string;
  targetLanguage: string | null;
  chaptersCount: number;
  description: string;
  status: JobStatus;
  bidCount: number;
  /** ISO deadline when the API sends one; null = not provided. */
  deadlineAt: string | null;
  /** Deadline in days from contract start (deadline_days); null = none. */
  deadlineDays: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Bid extends Terms {
  id: string;
  jobId: string;
  bidder: PersonRef & { rating: Rating };
  message: string;
  status: BidStatus;
  createdAt: string;
}

export interface Milestone {
  id: string;
  chapterNumber: number;
  wordCount: number;
  amountCoins: number;
  status: MilestoneStatus;
  deliveredAt: string | null;
  acceptedAt: string | null;
  rejectReason: string;
  rejectCategory: string;
}

export interface Escrow {
  total: number;
  released: number;
  refunded: number;
  held: number;
}

export interface Contract extends Terms {
  id: string;
  jobId: string;
  type: JobType;
  scheme: Scheme;
  writer: PersonRef;
  worker: PersonRef;
  novel: NovelRef;
  translatedNovel: NovelRef | null;
  sourceLanguage: string;
  targetLanguage: string | null;
  chaptersCount: number;
  /** Contracted source chapter numbers (translation; may not start at 1). */
  chapterNumbers: number[];
  escrow: Escrow;
  platformFeePercent: number;
  status: ContractStatus;
  milestones: Milestone[];
  editorReviews: EditorChapterReview[];
  /** Retainer for the current WIB month already paid (server truth). */
  retainerCurrentPeriodPaid: boolean;
  retainerPeriodStart: string;
  myRating: { stars: number; comment: string } | null;
  /** ISO contract deadline (deadline_at); null = no deadline. */
  deadlineAt: string | null;
  createdAt: string;
  endedAt: string | null;
}

export interface EarningsEntry {
  id: string;
  amount: number;
  kind: string;
  refType: string;
  refId: string;
  createdAt: string;
}

export interface Earnings {
  totalEarned: number;
  totalSpent: number;
  entries: EarningsEntry[];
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

interface ApiTerms {
  price_per_1000_words: number | null;
  revenue_share_percent: number | null;
  retainer_coins_per_month: number | null;
}

interface ApiJob extends ApiTerms {
  id: string;
  writer: ApiPerson;
  novel: ApiNovelRef;
  type: string;
  scheme: string;
  source_language: string;
  target_language: string | null;
  chapters_count: number;
  description?: string | null;
  status: string;
  bid_count: number;
  deadline_days?: number | null;
  deadline_at?: string | null;
  ends_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface ApiBid extends ApiTerms {
  id: string;
  job_id: string;
  bidder: ApiPerson & { rating?: { average: number; count: number } };
  message?: string | null;
  status: string;
  created_at: string;
}

interface ApiMilestone {
  id: string;
  chapter_number: number;
  word_count: number;
  amount_coins: number;
  status: string;
  delivered_at?: string | null;
  accepted_at?: string | null;
  reject_reason?: string;
  reject_category?: string;
}

interface ApiContract extends ApiTerms {
  id: string;
  job_id: string;
  type: string;
  scheme: string;
  writer: ApiPerson;
  worker: ApiPerson;
  novel: ApiNovelRef;
  translated_novel: ApiNovelRef | null;
  source_language: string;
  target_language: string | null;
  chapters_count: number;
  chapter_numbers?: number[];
  escrow: { total: number; released: number; refunded: number; held: number };
  platform_fee_percent: number;
  status: string;
  milestones?: ApiMilestone[];
  editor_reviews?: ApiEditorChapterReview[] | null;
  retainer_current_period_paid?: boolean;
  retainer_period_start?: string;
  my_rating: { stars: number; comment?: string | null } | null;
  deadline_at?: string | null;
  created_at: string;
  ended_at?: string | null;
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

function toTerms(api: ApiTerms): Terms {
  return {
    pricePer1000Words: api.price_per_1000_words ?? null,
    revenueSharePercent: api.revenue_share_percent ?? null,
    retainerCoinsPerMonth: api.retainer_coins_per_month ?? null,
  };
}

function toJobType(raw: string): JobType {
  return raw === "editor" ? "editor" : "translation";
}

function toScheme(raw: string): Scheme {
  return raw === "revenue_share" || raw === "bidding" ? raw : "direct";
}

function toJob(api: ApiJob): Job {
  return {
    ...toTerms(api),
    id: api.id,
    writer: toPerson(api.writer),
    novel: toNovelRef(api.novel),
    type: toJobType(api.type),
    scheme: toScheme(api.scheme),
    sourceLanguage: api.source_language,
    targetLanguage: api.target_language ?? null,
    chaptersCount: api.chapters_count ?? 0,
    description: api.description ?? "",
    status:
      api.status === "filled" || api.status === "cancelled" ? api.status : "open",
    bidCount: api.bid_count ?? 0,
    deadlineAt: api.deadline_at ?? api.ends_at ?? null,
    deadlineDays: api.deadline_days ?? null,
    createdAt: api.created_at,
    updatedAt: api.updated_at,
  };
}

function toBid(api: ApiBid): Bid {
  return {
    ...toTerms(api),
    id: api.id,
    jobId: api.job_id,
    bidder: {
      ...toPerson(api.bidder),
      rating: {
        average: api.bidder?.rating?.average ?? 0,
        count: api.bidder?.rating?.count ?? 0,
      },
    },
    message: api.message ?? "",
    status:
      api.status === "accepted" ||
      api.status === "rejected" ||
      api.status === "withdrawn"
        ? api.status
        : "pending",
    createdAt: api.created_at,
  };
}

function toMilestone(api: ApiMilestone): Milestone {
  return {
    id: api.id,
    chapterNumber: api.chapter_number,
    wordCount: api.word_count ?? 0,
    amountCoins: api.amount_coins ?? 0,
    status:
      api.status === "accepted" || api.status === "rejected"
        ? api.status
        : "delivered",
    deliveredAt: api.delivered_at ?? null,
    acceptedAt: api.accepted_at ?? null,
    rejectReason: api.reject_reason ?? "",
    rejectCategory: api.reject_category ?? "",
  };
}

function toContract(api: ApiContract): Contract {
  const statuses: ContractStatus[] = [
    "active",
    "completed",
    "cancelled",
    "disputed",
    "payment_failed",
  ];
  return {
    ...toTerms(api),
    id: api.id,
    jobId: api.job_id,
    type: toJobType(api.type),
    scheme: toScheme(api.scheme),
    writer: toPerson(api.writer),
    worker: toPerson(api.worker),
    novel: toNovelRef(api.novel),
    translatedNovel: api.translated_novel ? toNovelRef(api.translated_novel) : null,
    sourceLanguage: api.source_language,
    targetLanguage: api.target_language ?? null,
    chaptersCount: api.chapters_count ?? 0,
    chapterNumbers: api.chapter_numbers ?? [],
    escrow: {
      total: api.escrow?.total ?? 0,
      released: api.escrow?.released ?? 0,
      refunded: api.escrow?.refunded ?? 0,
      held: api.escrow?.held ?? 0,
    },
    platformFeePercent: api.platform_fee_percent ?? 30,
    status: statuses.includes(api.status as ContractStatus)
      ? (api.status as ContractStatus)
      : "active",
    milestones: (api.milestones ?? []).map(toMilestone),
    editorReviews: (api.editor_reviews ?? []).map(toEditorChapterReview),
    retainerCurrentPeriodPaid: Boolean(api.retainer_current_period_paid),
    retainerPeriodStart: api.retainer_period_start ?? "",
    myRating: api.my_rating
      ? { stars: api.my_rating.stars, comment: api.my_rating.comment ?? "" }
      : null,
    deadlineAt: api.deadline_at ?? null,
    createdAt: api.created_at,
    endedAt: api.ended_at ?? null,
  };
}

/** Capability a job type requires from the bidder. */
export function capabilityForJob(type: JobType): Capability {
  return type === "editor" ? "editor" : "translator";
}

// ---------------------------------------------------------------------------
// Capabilities & profile
// ---------------------------------------------------------------------------

export async function registerCapability(
  capability: Capability,
  bio?: string,
): Promise<CapabilityInfo> {
  const data = await authFetch<{
    capability: { capability: string; bio?: string | null };
  }>("/api/v1/me/capabilities", {
    method: "POST",
    body: JSON.stringify({
      capability,
      ...(bio?.trim() ? { bio: bio.trim() } : {}),
    }),
  });
  return {
    capability: data.capability.capability === "editor" ? "editor" : "translator",
    bio: data.capability.bio ?? "",
  };
}

export async function fetchUserProfile(userId: string): Promise<UserProfile> {
  const data = await authFetch<{
    profile: {
      id: string;
      display_name: string;
      role: string;
      capabilities?: { capability: string; bio?: string | null }[];
      rating?: { average: number; count: number };
    };
  }>(`/api/v1/users/${encodeURIComponent(userId)}/profile`);
  const p = data.profile;
  return {
    id: p.id,
    displayName: p.display_name,
    role: p.role,
    capabilities: (p.capabilities ?? []).map((c) => ({
      capability: c.capability === "editor" ? ("editor" as const) : ("translator" as const),
      bio: c.bio ?? "",
    })),
    rating: { average: p.rating?.average ?? 0, count: p.rating?.count ?? 0 },
  };
}

// ---------------------------------------------------------------------------
// Jobs & bids
// ---------------------------------------------------------------------------

export interface CreateJobInput {
  novelSlug: string;
  type: JobType;
  scheme: Scheme;
  targetLanguage?: string;
  pricePer1000Words?: number;
  revenueSharePercent?: number;
  retainerCoinsPerMonth?: number;
  chaptersCount: number;
  description?: string;
  deadlineDays?: number;
  revisionsIncluded?: number;
  /** Rekrut langsung dari tab Talenta: talenta ini dinotifikasi undangan. */
  invitedTalentId?: string;
}

export async function createJob(input: CreateJobInput): Promise<Job> {
  const data = await authFetch<{ job: ApiJob }>("/api/v1/marketplace/jobs", {
    method: "POST",
    body: JSON.stringify({
      novel_slug: input.novelSlug,
      type: input.type,
      scheme: input.scheme,
      ...(input.targetLanguage ? { target_language: input.targetLanguage } : {}),
      ...(input.pricePer1000Words !== undefined
        ? { price_per_1000_words: input.pricePer1000Words }
        : {}),
      ...(input.revenueSharePercent !== undefined
        ? { revenue_share_percent: input.revenueSharePercent }
        : {}),
      ...(input.retainerCoinsPerMonth !== undefined
        ? { retainer_coins_per_month: input.retainerCoinsPerMonth }
        : {}),
      chapters_count: input.chaptersCount,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      ...(input.deadlineDays !== undefined ? { deadline_days: input.deadlineDays } : {}),
      ...(input.revisionsIncluded !== undefined
        ? { revisions_included: input.revisionsIncluded }
        : {}),
      ...(input.invitedTalentId
        ? { invited_talent_id: input.invitedTalentId }
        : {}),
    }),
  });
  return toJob(data.job);
}

export interface JobFilters {
  type?: JobType;
  scheme?: Scheme;
  sourceLanguage?: string;
  targetLanguage?: string;
  status?: JobStatus;
  /** Page size 1..100 (server default 100). */
  limit?: number;
  offset?: number;
}

export async function fetchJobs(filters: JobFilters = {}): Promise<Job[]> {
  const params = new URLSearchParams();
  if (filters.type) params.set("type", filters.type);
  if (filters.scheme) params.set("scheme", filters.scheme);
  if (filters.sourceLanguage) params.set("source_language", filters.sourceLanguage);
  if (filters.targetLanguage) params.set("target_language", filters.targetLanguage);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  params.set("status", filters.status ?? "open");
  const data = await authFetch<{ jobs: ApiJob[] }>(
    `/api/v1/marketplace/jobs?${params.toString()}`,
  );
  return (data.jobs ?? []).map(toJob);
}

export async function fetchJob(jobId: string): Promise<{ job: Job; bids: Bid[] }> {
  const data = await authFetch<{ job: ApiJob; bids?: ApiBid[] }>(
    `/api/v1/marketplace/jobs/${encodeURIComponent(jobId)}`,
  );
  return { job: toJob(data.job), bids: (data.bids ?? []).map(toBid) };
}

export interface PlaceBidInput {
  pricePer1000Words?: number;
  revenueSharePercent?: number;
  retainerCoinsPerMonth?: number;
  message?: string;
}

/** Throws ApiError {error:"capability_required"} when the bidder lacks the role. */
export async function placeBid(jobId: string, input: PlaceBidInput): Promise<Bid> {
  const data = await authFetch<{ bid: ApiBid }>(
    `/api/v1/marketplace/jobs/${encodeURIComponent(jobId)}/bids`,
    {
      method: "POST",
      body: JSON.stringify({
        ...(input.pricePer1000Words !== undefined
          ? { price_per_1000_words: input.pricePer1000Words }
          : {}),
        ...(input.revenueSharePercent !== undefined
          ? { revenue_share_percent: input.revenueSharePercent }
          : {}),
        ...(input.retainerCoinsPerMonth !== undefined
          ? { retainer_coins_per_month: input.retainerCoinsPerMonth }
          : {}),
        ...(input.message?.trim() ? { message: input.message.trim() } : {}),
      }),
    },
  );
  return toBid(data.bid);
}

/** Writer accepts a bid → contract created, escrow held. 409 insufficient_balance. */
export async function acceptBid(jobId: string, bidId: string): Promise<Contract> {
  const data = await authFetch<{ contract: ApiContract }>(
    `/api/v1/marketplace/jobs/${encodeURIComponent(jobId)}/bids/${encodeURIComponent(bidId)}/accept`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toContract(data.contract);
}

export async function cancelJob(jobId: string): Promise<Job> {
  const data = await authFetch<{ job: ApiJob }>(
    `/api/v1/marketplace/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toJob(data.job);
}

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

export async function fetchMyContracts(): Promise<Contract[]> {
  try {
    const data = await authFetch<{ contracts?: ApiContract[] | null }>(
      "/api/v1/me/contracts",
    );
    return (data.contracts ?? []).map(toContract);
  } catch (err) {
    // No contracts is an empty list, not "Data tidak ditemukan"
    // (older backend without the endpoint degrades the same way).
    if (err instanceof ApiError && err.status === 404) return [];
    throw err;
  }
}

export async function fetchContract(contractId: string): Promise<Contract> {
  const data = await authFetch<{ contract: ApiContract }>(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}`,
  );
  return toContract(data.contract);
}

function contractPath(contractId: string, suffix = ""): string {
  return `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}${suffix}`;
}

export async function deliverChapter(
  contractId: string,
  input: { chapterNumber: number; title: string; body: string },
): Promise<Milestone> {
  const data = await authFetch<{ milestone: ApiMilestone }>(
    contractPath(contractId, "/deliver"),
    {
      method: "POST",
      body: JSON.stringify({
        chapter_number: input.chapterNumber,
        title: input.title.trim(),
        body: input.body,
      }),
    },
  );
  return toMilestone(data.milestone);
}

export async function acceptMilestone(
  contractId: string,
  milestoneId: string,
): Promise<{ milestone: Milestone; contract: Contract }> {
  const data = await authFetch<{ milestone: ApiMilestone; contract: ApiContract }>(
    contractPath(contractId, `/milestones/${encodeURIComponent(milestoneId)}/accept`),
    { method: "POST", body: JSON.stringify({}) },
  );
  return { milestone: toMilestone(data.milestone), contract: toContract(data.contract) };
}

export type RejectCategory =
  | "accuracy"
  | "terminology"
  | "fluency"
  | "format"
  | "other";

export async function rejectMilestone(
  contractId: string,
  milestoneId: string,
  reason: string,
  category: RejectCategory,
): Promise<Milestone> {
  const data = await authFetch<{ milestone: ApiMilestone }>(
    contractPath(contractId, `/milestones/${encodeURIComponent(milestoneId)}/reject`),
    { method: "POST", body: JSON.stringify({ reason, category }) },
  );
  return toMilestone(data.milestone);
}

export interface TranslationSource {
  chapterNumber: number;
  title: string;
  body: string;
  wordCount: number;
  language: string;
}

export async function fetchTranslationSource(
  contractId: string,
  chapterNumber: number,
): Promise<TranslationSource> {
  const data = await authFetch<{
    source: {
      chapter_number: number;
      title: string;
      body: string;
      word_count: number;
      language: string;
    };
  }>(contractPath(contractId, `/chapters/${chapterNumber}/source`));
  return {
    chapterNumber: data.source.chapter_number,
    title: data.source.title,
    body: data.source.body,
    wordCount: data.source.word_count,
    language: data.source.language,
  };
}

/**
 * Delivered translation text for the writer's milestone preview.
 * The writer owns the translated novel, so the studio chapter
 * endpoint returns the quarantined draft body (quarantine blocks
 * publishing, not the owner's read). Word count is recomputed from
 * the body — the milestone's wordCount is the SOURCE chapter's.
 */
export async function fetchMilestonePreview(
  translatedSlug: string,
  chapterNumber: number,
): Promise<{ title: string; body: string; wordCount: number }> {
  const data = await authFetch<{
    chapter: { title?: string; body?: string | null; word_count?: number };
  }>(
    `/api/v1/author/novels/${encodeURIComponent(translatedSlug)}/chapters/${chapterNumber}`,
  );
  const body = data.chapter.body ?? "";
  return {
    title: data.chapter.title ?? "",
    body,
    wordCount: body.trim() ? body.trim().split(/\s+/).length : 0,
  };
}

export async function fetchTranslationDraft(
  contractId: string,
  chapterNumber: number,
): Promise<{ title: string; body: string }> {
  const data = await authFetch<{ draft: { title: string; body: string } }>(
    contractPath(contractId, `/drafts/${chapterNumber}`),
  );
  return data.draft;
}

export async function saveTranslationDraft(
  contractId: string,
  chapterNumber: number,
  title: string,
  body: string,
): Promise<void> {
  await authFetch(contractPath(contractId, `/drafts/${chapterNumber}`), {
    method: "PUT",
    body: JSON.stringify({ title, body }),
  });
}

async function contractAction(
  contractId: string,
  action: "complete" | "cancel" | "dispute",
): Promise<Contract> {
  const data = await authFetch<{ contract: ApiContract }>(
    contractPath(contractId, `/${action}`),
    { method: "POST", body: JSON.stringify({}) },
  );
  return toContract(data.contract);
}

export function completeContract(contractId: string): Promise<Contract> {
  return contractAction(contractId, "complete");
}

export function cancelContract(contractId: string): Promise<Contract> {
  return contractAction(contractId, "cancel");
}

export function disputeContract(contractId: string): Promise<Contract> {
  return contractAction(contractId, "dispute");
}

export async function chargeRetainer(
  contractId: string,
): Promise<{ charged: number; alreadyPaid: boolean; contract: Contract }> {
  const data = await authFetch<{
    charged: number;
    already_paid: boolean;
    contract: ApiContract;
  }>(contractPath(contractId, "/retainer/charge"), {
    method: "POST",
    body: JSON.stringify({}),
  });
  return {
    charged: data.charged ?? 0,
    alreadyPaid: Boolean(data.already_paid),
    contract: toContract(data.contract),
  };
}

/** Throws ApiError 409 {error:"already_rated"} on a second rating. */
export async function rateContract(
  contractId: string,
  stars: number,
  comment?: string,
): Promise<{ stars: number; comment: string }> {
  const data = await authFetch<{
    rating: { stars: number; comment?: string | null };
  }>(contractPath(contractId, "/ratings"), {
    method: "POST",
    body: JSON.stringify({
      stars,
      ...(comment?.trim() ? { comment: comment.trim() } : {}),
    }),
  });
  return { stars: data.rating.stars, comment: data.rating.comment ?? "" };
}

// ---------------------------------------------------------------------------
// Contract extras: official document, history, report, deadline extensions
// ---------------------------------------------------------------------------

export interface ContractHistoryEvent {
  at: string;
  kind: string;
  detail: string;
  amountCoins: number | null;
}

export interface ContractHistory {
  events: ContractHistoryEvent[];
  deadlineAt: string | null;
  /** Signed seconds to the deadline (negative = overdue); null = none. */
  deadlineRemainingSeconds: number | null;
  deadlineOverdue: boolean;
  status: string;
}

export async function fetchContractHistory(
  contractId: string,
): Promise<ContractHistory> {
  const data = await authFetch<{
    events?: {
      at: string;
      kind: string;
      detail?: string;
      amount_coins?: number | null;
    }[];
    deadline_at?: string | null;
    deadline_remaining_seconds?: number | null;
    deadline_overdue?: boolean;
    status?: string;
  }>(contractPath(contractId, "/history"));
  return {
    events: (data.events ?? []).map((e) => ({
      at: e.at,
      kind: e.kind,
      detail: e.detail ?? "",
      amountCoins: e.amount_coins ?? null,
    })),
    deadlineAt: data.deadline_at ?? null,
    deadlineRemainingSeconds: data.deadline_remaining_seconds ?? null,
    deadlineOverdue: Boolean(data.deadline_overdue),
    status: data.status ?? "",
  };
}

/**
 * Official contract document (HTML attachment). Fetched as a blob
 * with the Bearer token — the endpoint 401s on a plain link.
 */
export async function downloadContractDocument(
  contractId: string,
): Promise<{ blob: Blob; filename: string }> {
  const { blob, filename } = await authFetchBlob(
    contractPath(contractId, "/document"),
  );
  return {
    blob,
    filename: filename ?? `kontrak-novelovia-${contractId.slice(0, 8)}.html`,
  };
}

/** Report the contract to the Novelovia team. 409 report_already_open. */
export async function reportContract(
  contractId: string,
  reason: string,
): Promise<void> {
  await authFetch(contractPath(contractId, "/report"), {
    method: "POST",
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

export type DeadlineExtensionStatus = "pending" | "approved" | "rejected";

export interface DeadlineExtension {
  id: string;
  requestedBy: string;
  days: number;
  reason: string;
  status: DeadlineExtensionStatus;
  createdAt: string;
  decidedAt: string | null;
}

export async function fetchDeadlineExtensions(
  contractId: string,
): Promise<DeadlineExtension[]> {
  const data = await authFetch<{
    extensions?: {
      id: string;
      requested_by: string;
      days: number;
      reason?: string;
      status: string;
      created_at: string;
      decided_at?: string | null;
    }[];
  }>(contractPath(contractId, "/deadline-extensions"));
  return (data.extensions ?? []).map((e) => ({
    id: e.id,
    requestedBy: e.requested_by,
    days: e.days,
    reason: e.reason ?? "",
    status:
      e.status === "approved" || e.status === "rejected"
        ? e.status
        : "pending",
    createdAt: e.created_at,
    decidedAt: e.decided_at ?? null,
  }));
}

/** Ask the other party for more time. 409 extension_already_pending. */
export async function requestDeadlineExtension(
  contractId: string,
  days: number,
  reason: string,
): Promise<void> {
  await authFetch(contractPath(contractId, "/deadline-extension"), {
    method: "POST",
    body: JSON.stringify({ days, reason: reason.trim() }),
  });
}

/**
 * Approve/reject an extension — only the other party may decide
 * (403 forbidden for the requester, 409 extension_already_decided).
 */
export async function decideDeadlineExtension(
  contractId: string,
  extensionId: string,
  approve: boolean,
): Promise<void> {
  await authFetch(
    contractPath(
      contractId,
      `/deadline-extension/${encodeURIComponent(extensionId)}/${approve ? "approve" : "reject"}`,
    ),
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function fetchEarnings(): Promise<Earnings> {
  const data = await authFetch<{
    earnings: {
      total_earned: number;
      total_spent: number;
      entries?: {
        id: string;
        amount: number;
        kind: string;
        ref_type: string;
        ref_id: string;
        created_at: string;
      }[];
    };
  }>("/api/v1/me/earnings");
  const e = data.earnings;
  return {
    totalEarned: e?.total_earned ?? 0,
    totalSpent: e?.total_spent ?? 0,
    entries: (e?.entries ?? []).map((entry) => ({
      id: entry.id,
      amount: entry.amount,
      kind: entry.kind,
      refType: entry.ref_type,
      refId: entry.ref_id,
      createdAt: entry.created_at,
    })),
  };
}

export interface WorkerProfile {
  capability: "editor" | "translator";
  headline: string;
  specialties: string;
  languages: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  samples: { title: string; before: string; after: string }[];
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
}

interface ApiWorkerProfile {
  capability: "editor" | "translator";
  headline: string;
  specialties: string;
  languages: string;
  rate_note: string;
  accepting_jobs: boolean;
  turnaround_days: number | null;
  samples: { title: string; before: string; after: string }[];
  packages?: ApiTalentPackage[] | null;
  available_from?: string | null;
  weekly_hours?: number | null;
}

function toWorkerProfile(api: ApiWorkerProfile): WorkerProfile {
  return {
    capability: api.capability,
    headline: api.headline,
    specialties: api.specialties,
    languages: api.languages,
    rateNote: api.rate_note,
    acceptingJobs: api.accepting_jobs,
    turnaroundDays: api.turnaround_days,
    samples: api.samples ?? [],
    packages: toTalentPackages(api.packages),
    availableFrom: api.available_from ?? null,
    weeklyHours: api.weekly_hours ?? null,
  };
}

export async function fetchMyWorkerProfile(
  capability: "editor" | "translator",
): Promise<WorkerProfile | null> {
  const data = await authFetch<{ profile: ApiWorkerProfile | null }>(
    `/api/v1/me/worker-profile/${capability}`,
  );
  return data.profile ? toWorkerProfile(data.profile) : null;
}

export async function saveWorkerProfile(
  capability: "editor" | "translator",
  profile: Omit<WorkerProfile, "capability"> & { bio?: string },
): Promise<WorkerProfile> {
  const data = await authFetch<{ profile: ApiWorkerProfile }>(
    `/api/v1/me/worker-profile/${capability}`,
    {
      method: "PUT",
      body: JSON.stringify({
        headline: profile.headline,
        specialties: profile.specialties,
        languages: profile.languages,
        rate_note: profile.rateNote,
        accepting_jobs: profile.acceptingJobs,
        turnaround_days: profile.turnaroundDays,
        samples: profile.samples,
        packages: talentPackagesToApi(profile.packages ?? []),
        available_from: profile.availableFrom || null,
        weekly_hours: profile.weeklyHours ?? null,
        bio: profile.bio ?? "",
      }),
    },
  );
  return toWorkerProfile(data.profile);
}

export interface ContractMessage {
  id: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export async function fetchContractMessages(
  contractId: string,
): Promise<ContractMessage[]> {
  const data = await authFetch<{
    messages: {
      id: string;
      sender_id: string;
      sender_name: string;
      body: string;
      created_at: string;
    }[];
  }>(contractPath(contractId, "/messages"));
  return (data.messages ?? []).map((m) => ({
    id: m.id,
    senderId: m.sender_id,
    senderName: m.sender_name,
    body: m.body,
    createdAt: m.created_at,
  }));
}

export async function sendContractMessage(
  contractId: string,
  body: string,
): Promise<void> {
  await authFetch(contractPath(contractId, "/messages"), {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export interface TermbaseEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  note: string;
}

export async function fetchTermbase(slug: string): Promise<TermbaseEntry[]> {
  const data = await authFetch<{
    entries: {
      id: string;
      source_term: string;
      target_term: string;
      note: string;
    }[];
  }>(`/api/v1/author/novels/${encodeURIComponent(slug)}/termbase`);
  return (data.entries ?? []).map((e) => ({
    id: e.id,
    sourceTerm: e.source_term,
    targetTerm: e.target_term,
    note: e.note,
  }));
}

export async function saveTermbaseEntry(
  slug: string,
  sourceTerm: string,
  targetTerm: string,
  note = "",
): Promise<void> {
  await authFetch(`/api/v1/author/novels/${encodeURIComponent(slug)}/termbase`, {
    method: "PUT",
    body: JSON.stringify({
      source_term: sourceTerm,
      target_term: targetTerm,
      note,
    }),
  });
}

export async function deleteTermbaseEntry(
  slug: string,
  entryId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/termbase/${encodeURIComponent(entryId)}`,
    { method: "DELETE" },
  );
}

export interface ManuscriptFinding {
  chapterNumber: number;
  kind: string;
  excerpt: string;
}

export async function fetchManuscriptCheck(
  slug: string,
): Promise<{ chaptersChecked: number; findings: ManuscriptFinding[] }> {
  const data = await authFetch<{
    chapters_checked: number;
    findings: { chapter_number: number; kind: string; excerpt: string }[];
  }>(`/api/v1/author/novels/${encodeURIComponent(slug)}/manuscript-check`);
  return {
    chaptersChecked: data.chapters_checked,
    findings: (data.findings ?? []).map((finding) => ({
      chapterNumber: finding.chapter_number,
      kind: finding.kind,
      excerpt: finding.excerpt,
    })),
  };
}
